import type {
  AccountingAccount,
  AppState,
  CashFlowEntry,
  InventoryMovement,
  JournalEntry,
  JournalLine,
  JournalOriginType,
  Payable,
  PayablePayment,
  Purchase,
  Receivable,
  ReceivablePayment,
  Sale,
} from '../types/domain';
import { generateId, generateNextDocNumber, round2 } from '../utils/formatters';

export const DEFAULT_ACCOUNTING_ACCOUNTS: AccountingAccount[] = [
  { id: 'ACC-1101', codigo: '1101', nombre: 'Caja y Bancos', tipo: 'Activo', naturaleza: 'Deudora', sistema: true, activo: true },
  { id: 'ACC-1102', codigo: '1102', nombre: 'Cuentas por Cobrar (Clientes)', tipo: 'Activo', naturaleza: 'Deudora', sistema: true, activo: true },
  { id: 'ACC-1103', codigo: '1103', nombre: 'Inventario de Mercadería', tipo: 'Activo', naturaleza: 'Deudora', sistema: true, activo: true },
  { id: 'ACC-1201', codigo: '1201', nombre: 'Mobiliario y Equipo', tipo: 'Activo', naturaleza: 'Deudora', sistema: true, activo: true },
  { id: 'ACC-2101', codigo: '2101', nombre: 'Cuentas por Pagar (Proveedores)', tipo: 'Pasivo', naturaleza: 'Acreedora', sistema: true, activo: true },
  { id: 'ACC-2201', codigo: '2201', nombre: 'Préstamos por Pagar', tipo: 'Pasivo', naturaleza: 'Acreedora', sistema: true, activo: true },
  { id: 'ACC-3101', codigo: '3101', nombre: 'Capital y Aportes', tipo: 'Patrimonio', naturaleza: 'Acreedora', sistema: true, activo: true },
  { id: 'ACC-3201', codigo: '3201', nombre: 'Resultados Acumulados', tipo: 'Patrimonio', naturaleza: 'Acreedora', sistema: true, activo: true },
  { id: 'ACC-4101', codigo: '4101', nombre: 'Ingresos por Ventas', tipo: 'Ingreso', naturaleza: 'Acreedora', sistema: true, activo: true },
  { id: 'ACC-4102', codigo: '4102', nombre: 'Ingresos por Delivery / Envío', tipo: 'Ingreso', naturaleza: 'Acreedora', sistema: true, activo: true },
  { id: 'ACC-4201', codigo: '4201', nombre: 'Otros Ingresos', tipo: 'Ingreso', naturaleza: 'Acreedora', sistema: true, activo: true },
  { id: 'ACC-4202', codigo: '4202', nombre: 'Ganancia Cambiaria', tipo: 'Ingreso', naturaleza: 'Acreedora', sistema: true, activo: true },
  { id: 'ACC-5101', codigo: '5101', nombre: 'Costo de Ventas (CPP)', tipo: 'Costo', naturaleza: 'Deudora', sistema: true, activo: true },
  { id: 'ACC-6101', codigo: '6101', nombre: 'Gastos Operativos', tipo: 'Gasto', naturaleza: 'Deudora', sistema: true, activo: true },
  { id: 'ACC-6102', codigo: '6102', nombre: 'Mermas y Ajustes de Inventario', tipo: 'Gasto', naturaleza: 'Deudora', sistema: true, activo: true },
  { id: 'ACC-6201', codigo: '6201', nombre: 'Pérdida Cambiaria', tipo: 'Gasto', naturaleza: 'Deudora', sistema: true, activo: true },
];

export function ensureAccountingAccounts(state: Pick<AppState, 'accountingAccounts'>): AccountingAccount[] {
  const existing = state.accountingAccounts || [];
  const byId = new Map(existing.map((a) => [a.id, a]));
  const byCode = new Map(existing.map((a) => [a.codigo, a]));
  const merged = [...existing];
  for (const def of DEFAULT_ACCOUNTING_ACCOUNTS) {
    if (!byId.has(def.id) && !byCode.has(def.codigo)) {
      merged.push(def);
    }
  }
  return merged.sort((a, b) => a.codigo.localeCompare(b.codigo));
}

function resolveAccount(accounts: AccountingAccount[], codigo: string): AccountingAccount {
  return (
    accounts.find((a) => a.codigo === codigo) ||
    DEFAULT_ACCOUNTING_ACCOUNTS.find((a) => a.codigo === codigo) ||
    DEFAULT_ACCOUNTING_ACCOUNTS[0]
  );
}

function makeLine(
  accounts: AccountingAccount[],
  codigo: string,
  debeNIO: number,
  haberNIO: number,
  nota?: string
): JournalLine {
  const acc = resolveAccount(accounts, codigo);
  return {
    id: generateId('JLN'),
    cuentaContableId: acc.id,
    cuentaCodigo: acc.codigo,
    cuentaNombre: acc.nombre,
    debeNIO: round2(debeNIO),
    haberNIO: round2(haberNIO),
    ...(nota ? { nota } : {}),
  };
}

function finalizeEntry(params: {
  numero: string;
  fecha: string;
  descripcion: string;
  origenTipo: JournalOriginType;
  origenId?: string;
  tasaCambio: number;
  lineas: JournalLine[];
  usuario: string;
}): JournalEntry | null {
  const cleanLines = params.lineas.filter((l) => l.debeNIO > 0 || l.haberNIO > 0);
  if (cleanLines.length < 2) return null;
  const totalDebeNIO = round2(cleanLines.reduce((acc, l) => acc + l.debeNIO, 0));
  const totalHaberNIO = round2(cleanLines.reduce((acc, l) => acc + l.haberNIO, 0));
  // Guard against minor 0.01 rounding drift by adjusting last credit/debit line if diff <= 0.05
  const diff = round2(totalDebeNIO - totalHaberNIO);
  if (diff !== 0 && Math.abs(diff) <= 0.05) {
    const lastCredit = [...cleanLines].reverse().find((l) => l.haberNIO > 0);
    if (lastCredit && lastCredit.haberNIO + diff > 0) {
      lastCredit.haberNIO = round2(lastCredit.haberNIO + diff);
    }
  }
  const finalDebe = round2(cleanLines.reduce((acc, l) => acc + l.debeNIO, 0));
  const finalHaber = round2(cleanLines.reduce((acc, l) => acc + l.haberNIO, 0));

  return {
    id: generateId('AST'),
    numero: params.numero,
    fecha: params.fecha,
    descripcion: params.descripcion,
    origenTipo: params.origenTipo,
    ...(params.origenId ? { origenId: params.origenId } : {}),
    tasaCambio: params.tasaCambio > 0 ? params.tasaCambio : 36.62,
    totalDebeNIO: finalDebe,
    totalHaberNIO: finalHaber,
    lineas: cleanLines,
    usuario: params.usuario,
  };
}

export function buildSaleJournalEntry(
  accounts: AccountingAccount[],
  sale: Sale,
  numero: string
): JournalEntry | null {
  const total = round2(sale.totalNIO);
  const delivery = round2(sale.deliveryNIO || 0);
  const ventasNetas = round2(Math.max(0, total - delivery));
  const costo = round2(sale.costoTotalNIO || 0);
  const lineas: JournalLine[] = [];

  if (total > 0) {
    if (sale.metodoPago === 'Crédito') {
      lineas.push(makeLine(accounts, '1102', total, 0, `CxC ${sale.cliente}`));
    } else {
      lineas.push(makeLine(accounts, '1101', total, 0, `${sale.metodoPago} · ${sale.cliente}`));
    }
    if (ventasNetas > 0) {
      lineas.push(makeLine(accounts, '4101', 0, ventasNetas, `Venta ${sale.numero}`));
    }
    if (delivery > 0) {
      lineas.push(makeLine(accounts, '4102', 0, delivery, `Delivery ${sale.numero}`));
    }
  }

  if (costo > 0) {
    lineas.push(makeLine(accounts, '5101', costo, 0, `Costo venta ${sale.numero}`));
    lineas.push(makeLine(accounts, '1103', 0, costo, `Salida inventario ${sale.numero}`));
  }

  return finalizeEntry({
    numero,
    fecha: sale.fecha,
    descripcion: `Venta ${sale.numero} · ${sale.cliente} (${sale.metodoPago})`,
    origenTipo: 'Venta',
    origenId: sale.id,
    tasaCambio: sale.tasaCambio,
    lineas,
    usuario: sale.usuario,
  });
}

export function buildPurchaseJournalEntry(
  accounts: AccountingAccount[],
  purchase: Purchase,
  numero: string
): JournalEntry | null {
  const total = round2(purchase.totalNIO);
  if (total <= 0) return null;
  const lineas: JournalLine[] = [
    makeLine(accounts, '1103', total, 0, `Entrada compra ${purchase.numero}`),
    purchase.metodoPago === 'Crédito'
      ? makeLine(accounts, '2101', 0, total, `CxP ${purchase.proveedor}`)
      : makeLine(accounts, '1101', 0, total, `${purchase.metodoPago} · ${purchase.proveedor}`),
  ];

  return finalizeEntry({
    numero,
    fecha: purchase.fecha,
    descripcion: `Compra ${purchase.numero} · ${purchase.proveedor} (${purchase.metodoPago})`,
    origenTipo: 'Compra',
    origenId: purchase.id,
    tasaCambio: purchase.tasaCambio,
    lineas,
    usuario: purchase.usuario,
  });
}

export function buildReceivablePaymentJournalEntry(
  accounts: AccountingAccount[],
  payment: ReceivablePayment,
  receivable: Receivable | undefined,
  cashFlowEntry: CashFlowEntry | undefined,
  numero: string
): JournalEntry | null {
  const monto = round2(payment.montoNIO);
  if (monto <= 0) return null;
  const difCamb = round2(cashFlowEntry?.diferencialCambiarioNIO || 0);
  const lineas: JournalLine[] = [
    makeLine(accounts, '1101', monto, 0, `Cobro CxC ${receivable?.ventaNumero || payment.cxcId}`),
  ];

  if (difCamb > 0 && monto > difCamb) {
    lineas.push(makeLine(accounts, '1102', 0, round2(monto - difCamb), receivable?.cliente));
    lineas.push(makeLine(accounts, '4202', 0, difCamb, 'Diferencial cambiario'));
  } else if (difCamb < 0) {
    const absDif = Math.abs(difCamb);
    lineas.push(makeLine(accounts, '6201', absDif, 0, 'Diferencial cambiario'));
    lineas.push(makeLine(accounts, '1102', 0, round2(monto + absDif), receivable?.cliente));
  } else {
    lineas.push(makeLine(accounts, '1102', 0, monto, receivable?.cliente));
  }

  return finalizeEntry({
    numero,
    fecha: payment.fecha,
    descripcion: `Abono CxC ${receivable?.ventaNumero || payment.cxcId} · ${receivable?.cliente || ''}`.trim(),
    origenTipo: 'Pago_CxC',
    origenId: payment.id,
    tasaCambio: payment.tasaCambio,
    lineas,
    usuario: payment.usuario,
  });
}

export function buildPayablePaymentJournalEntry(
  accounts: AccountingAccount[],
  payment: PayablePayment,
  payable: Payable | undefined,
  cashFlowEntry: CashFlowEntry | undefined,
  numero: string
): JournalEntry | null {
  const monto = round2(payment.montoNIO);
  if (monto <= 0) return null;
  const difCamb = round2(cashFlowEntry?.diferencialCambiarioNIO || 0);
  const lineas: JournalLine[] = [];

  if (difCamb < 0 && monto > Math.abs(difCamb)) {
    const absDif = Math.abs(difCamb);
    lineas.push(makeLine(accounts, '2101', round2(monto - absDif), 0, payable?.proveedor));
    lineas.push(makeLine(accounts, '6201', absDif, 0, 'Diferencial cambiario'));
  } else if (difCamb > 0) {
    lineas.push(makeLine(accounts, '2101', round2(monto + difCamb), 0, payable?.proveedor));
    lineas.push(makeLine(accounts, '4202', 0, difCamb, 'Diferencial cambiario'));
  } else {
    lineas.push(makeLine(accounts, '2101', monto, 0, payable?.proveedor));
  }

  lineas.push(makeLine(accounts, '1101', 0, monto, `Pago CxP ${payable?.compraNumero || payment.cxpId}`));

  return finalizeEntry({
    numero,
    fecha: payment.fecha,
    descripcion: `Abono CxP ${payable?.compraNumero || payment.cxpId} · ${payable?.proveedor || ''}`.trim(),
    origenTipo: 'Pago_CxP',
    origenId: payment.id,
    tasaCambio: payment.tasaCambio,
    lineas,
    usuario: payment.usuario,
  });
}

export function buildManualCashFlowJournalEntry(
  accounts: AccountingAccount[],
  entry: CashFlowEntry,
  numero: string
): JournalEntry | null {
  const monto = round2(entry.montoNIO);
  if (monto <= 0) return null;
  const lineas: JournalLine[] = [];

  if (entry.tipo === 'TRANSFERENCIA') {
    lineas.push(makeLine(accounts, '1101', monto, 0, `Entrada transferencia (${entry.cuentaDestinoId || ''})`));
    lineas.push(makeLine(accounts, '1101', 0, monto, `Salida transferencia (${entry.cuentaOrigenId || ''})`));
  } else if (entry.tipo === 'INGRESO') {
    const lowerRubro = entry.rubro.toLowerCase();
    const creditCode =
      lowerRubro.includes('aporte') || lowerRubro.includes('capital') ? '3101' : '4201';
    lineas.push(makeLine(accounts, '1101', monto, 0, entry.rubro));
    lineas.push(makeLine(accounts, creditCode, 0, monto, entry.rubro));
  } else {
    lineas.push(makeLine(accounts, '6101', monto, 0, entry.rubro));
    lineas.push(makeLine(accounts, '1101', 0, monto, entry.rubro));
  }

  return finalizeEntry({
    numero,
    fecha: entry.fecha,
    descripcion: `${entry.rubro} · ${entry.descripcion}`,
    origenTipo: 'CashFlow',
    origenId: entry.id,
    tasaCambio: entry.tasaCambio,
    lineas,
    usuario: entry.usuario,
  });
}

export function buildInventoryAdjustmentJournalEntry(
  accounts: AccountingAccount[],
  movement: InventoryMovement,
  tasaCambio: number,
  numero: string
): JournalEntry | null {
  if (movement.referenciaTipo !== 'Ajuste') return null;
  const monto = round2(Math.abs(movement.cantidad) * movement.costoUnitarioNIO);
  if (monto <= 0) return null;

  const lineas: JournalLine[] =
    movement.cantidad > 0
      ? [
          makeLine(accounts, '1103', monto, 0, movement.productoNombre),
          makeLine(accounts, '6102', 0, monto, movement.notas || 'Ajuste positivo'),
        ]
      : [
          makeLine(accounts, '6102', monto, 0, movement.notas || 'Ajuste negativo'),
          makeLine(accounts, '1103', 0, monto, movement.productoNombre),
        ];

  return finalizeEntry({
    numero,
    fecha: movement.fecha,
    descripcion: `Ajuste inventario · ${movement.productoNombre} (${movement.cantidad > 0 ? '+' : ''}${movement.cantidad})`,
    origenTipo: 'Ajuste_Inventario',
    origenId: movement.id,
    tasaCambio,
    lineas,
    usuario: movement.usuario,
  });
}

export function buildManualReceivableJournalEntry(
  accounts: AccountingAccount[],
  rec: Receivable,
  numero: string
): JournalEntry | null {
  const monto = round2(rec.montoOriginalNIO);
  if (monto <= 0) return null;
  const contraAcc =
    accounts.find((a) => a.id === rec.cuentaContrapartidaId) ||
    resolveAccount(accounts, '3101');
  const descConcept = rec.concepto || rec.ventaNumero || 'Saldo Inicial CxC';

  const lineas: JournalLine[] = [
    makeLine(accounts, '1102', monto, 0, `${rec.cliente} · ${descConcept}`),
    {
      id: generateId('JLN'),
      cuentaContableId: contraAcc.id,
      cuentaCodigo: contraAcc.codigo,
      cuentaNombre: contraAcc.nombre,
      debeNIO: 0,
      haberNIO: monto,
      nota: rec.esSaldoInicial ? 'Saldo inicial CxC' : descConcept,
    },
  ];

  return finalizeEntry({
    numero,
    fecha: rec.fechaEmision,
    descripcion: `${rec.esSaldoInicial ? 'Saldo Inicial CxC' : 'CxC Manual'} ${rec.id} · ${rec.cliente}`,
    origenTipo: 'CxC_Manual',
    origenId: rec.id,
    tasaCambio: rec.tasaCambio,
    lineas,
    usuario: 'Sistema',
  });
}

export function buildManualPayableJournalEntry(
  accounts: AccountingAccount[],
  pay: Payable,
  numero: string
): JournalEntry | null {
  const monto = round2(pay.montoOriginalNIO);
  if (monto <= 0) return null;
  const contraAcc =
    accounts.find((a) => a.id === pay.cuentaContrapartidaId) ||
    resolveAccount(accounts, '3101');
  const descConcept = pay.concepto || pay.compraNumero || 'Saldo Inicial CxP';

  const lineas: JournalLine[] = [
    {
      id: generateId('JLN'),
      cuentaContableId: contraAcc.id,
      cuentaCodigo: contraAcc.codigo,
      cuentaNombre: contraAcc.nombre,
      debeNIO: monto,
      haberNIO: 0,
      nota: pay.esSaldoInicial ? 'Saldo inicial CxP' : descConcept,
    },
    makeLine(accounts, '2101', 0, monto, `${pay.proveedor} · ${descConcept}`),
  ];

  return finalizeEntry({
    numero,
    fecha: pay.fechaEmision,
    descripcion: `${pay.esSaldoInicial ? 'Saldo Inicial CxP' : 'CxP Manual'} ${pay.id} · ${pay.proveedor}`,
    origenTipo: 'CxP_Manual',
    origenId: pay.id,
    tasaCambio: pay.tasaCambio,
    lineas,
    usuario: 'Sistema',
  });
}

export function upsertJournalForOrigin(
  state: AppState,
  entry: JournalEntry | null
): JournalEntry[] {
  const current = state.journalEntries || [];
  if (!entry) return current;
  if (entry.origenId) {
    const existingIdx = current.findIndex(
      (j) => j.origenTipo === entry.origenTipo && j.origenId === entry.origenId
    );
    if (existingIdx >= 0) {
      const preservedNum = current[existingIdx].numero;
      const updated = [...current];
      updated[existingIdx] = { ...entry, id: current[existingIdx].id, numero: preservedNum };
      return updated;
    }
  }
  return [entry, ...current];
}

export function removeJournalForOrigin(
  state: AppState,
  origenTipo: JournalOriginType,
  origenId: string
): JournalEntry[] {
  const current = state.journalEntries || [];
  return current.filter((j) => !(j.origenTipo === origenTipo && j.origenId === origenId));
}

export function nextJournalNumber(state: AppState): string {
  const nums = (state.journalEntries || []).map((j) => j.numero);
  return generateNextDocNumber('AST', nums);
}

export function rebuildAllJournalEntries(state: AppState): JournalEntry[] {
  const accounts = ensureAccountingAccounts(state);
  const manualEntries = (state.journalEntries || []).filter((j) => j.origenTipo === 'Manual');
  const rawEntries: JournalEntry[] = [...manualEntries];

  let seq = 1;
  const nextNum = () => `AST-${String(seq++).padStart(4, '0')}`;

  for (const s of state.sales) {
    const e = buildSaleJournalEntry(accounts, s, nextNum());
    if (e) rawEntries.push(e);
  }
  for (const p of state.purchases) {
    const e = buildPurchaseJournalEntry(accounts, p, nextNum());
    if (e) rawEntries.push(e);
  }
  for (const r of state.receivables) {
    if (r.origen === 'Manual' || !r.ventaId) {
      const e = buildManualReceivableJournalEntry(accounts, r, nextNum());
      if (e) rawEntries.push(e);
    }
  }
  for (const p of state.payables) {
    if (p.origen === 'Manual' || !p.compraId) {
      const e = buildManualPayableJournalEntry(accounts, p, nextNum());
      if (e) rawEntries.push(e);
    }
  }
  for (const rp of state.receivablePayments) {
    const rec = state.receivables.find((r) => r.id === rp.cxcId);
    const cf = state.cashFlow.find((c) => c.referenciaTipo === 'Pago_CxC' && c.referenciaId === rp.id);
    const e = buildReceivablePaymentJournalEntry(accounts, rp, rec, cf, nextNum());
    if (e) rawEntries.push(e);
  }
  for (const pp of state.payablePayments) {
    const pay = state.payables.find((p) => p.id === pp.cxpId);
    const cf = state.cashFlow.find((c) => c.referenciaTipo === 'Pago_CxP' && c.referenciaId === pp.id);
    const e = buildPayablePaymentJournalEntry(accounts, pp, pay, cf, nextNum());
    if (e) rawEntries.push(e);
  }
  for (const cf of state.cashFlow) {
    if (!cf.referenciaTipo || cf.referenciaTipo === 'Manual' || cf.referenciaTipo === 'Transferencia') {
      const e = buildManualCashFlowJournalEntry(accounts, cf, nextNum());
      if (e) rawEntries.push(e);
    }
  }
  for (const mv of state.movements) {
    if (mv.referenciaTipo === 'Ajuste') {
      const e = buildInventoryAdjustmentJournalEntry(accounts, mv, state.config.tasaCambio, nextNum());
      if (e) rawEntries.push(e);
    }
  }

  // Sort chronologically ascending to assign clean sequential AST numbers, then return newest-first
  rawEntries.sort((a, b) => a.fecha.localeCompare(b.fecha));
  const numbered = rawEntries.map((entry, idx) => ({
    ...entry,
    numero: entry.origenTipo === 'Manual' ? entry.numero : `AST-${String(idx + 1).padStart(4, '0')}`,
  }));
  return numbered.reverse();
}

export interface TrialBalanceRow {
  account: AccountingAccount;
  debeMov: number;
  haberMov: number;
  saldoDeudor: number;
  saldoAcreedor: number;
  saldoNeto: number; // positive according to account nature
}

export function computeTrialBalance(
  accounts: AccountingAccount[],
  entries: JournalEntry[],
  monthFilter?: string
): {
  rows: TrialBalanceRow[];
  totalDebe: number;
  totalHaber: number;
  totalSaldoDeudor: number;
  totalSaldoAcreedor: number;
} {
  const filtered = monthFilter
    ? entries.filter((e) => e.fecha.startsWith(monthFilter))
    : entries;

  const map = new Map<string, { debe: number; haber: number }>();
  for (const acc of accounts) {
    map.set(acc.id, { debe: 0, haber: 0 });
  }

  for (const entry of filtered) {
    for (const line of entry.lineas) {
      const curr = map.get(line.cuentaContableId) || { debe: 0, haber: 0 };
      curr.debe = round2(curr.debe + line.debeNIO);
      curr.haber = round2(curr.haber + line.haberNIO);
      map.set(line.cuentaContableId, curr);
    }
  }

  const rows: TrialBalanceRow[] = [];
  let totalDebe = 0;
  let totalHaber = 0;
  let totalSaldoDeudor = 0;
  let totalSaldoAcreedor = 0;

  for (const acc of accounts) {
    const mov = map.get(acc.id) || { debe: 0, haber: 0 };
    const diff = round2(mov.debe - mov.haber);
    const saldoDeudor = diff > 0 ? diff : 0;
    const saldoAcreedor = diff < 0 ? Math.abs(diff) : 0;
    const saldoNeto =
      acc.naturaleza === 'Deudora'
        ? round2(mov.debe - mov.haber)
        : round2(mov.haber - mov.debe);

    totalDebe = round2(totalDebe + mov.debe);
    totalHaber = round2(totalHaber + mov.haber);
    totalSaldoDeudor = round2(totalSaldoDeudor + saldoDeudor);
    totalSaldoAcreedor = round2(totalSaldoAcreedor + saldoAcreedor);

    rows.push({
      account: acc,
      debeMov: mov.debe,
      haberMov: mov.haber,
      saldoDeudor,
      saldoAcreedor,
      saldoNeto,
    });
  }

  return { rows, totalDebe, totalHaber, totalSaldoDeudor, totalSaldoAcreedor };
}

export function computeIncomeStatement(
  accounts: AccountingAccount[],
  entries: JournalEntry[],
  monthFilter?: string
) {
  const { rows } = computeTrialBalance(accounts, entries, monthFilter);
  const byCode = (code: string) => rows.find((r) => r.account.codigo === code)?.saldoNeto || 0;

  const ventas = byCode('4101');
  const delivery = byCode('4102');
  const otrosIngresos = byCode('4201');
  const gananciaCambiaria = byCode('4202');
  const customIngresos = round2(
    rows
      .filter(
        (r) =>
          r.account.tipo === 'Ingreso' &&
          !['4101', '4102', '4201', '4202'].includes(r.account.codigo)
      )
      .reduce((acc, r) => acc + r.saldoNeto, 0)
  );
  const totalIngresos = round2(
    ventas + delivery + otrosIngresos + gananciaCambiaria + customIngresos
  );

  const costoVentas = round2(
    rows
      .filter((r) => r.account.tipo === 'Costo')
      .reduce((acc, r) => acc + r.saldoNeto, 0)
  );
  const utilidadBruta = round2(totalIngresos - costoVentas);

  const gastosOperativos = byCode('6101');
  const mermasAjustes = byCode('6102');
  const perdidaCambiaria = byCode('6201');
  const customGastos = round2(
    rows
      .filter(
        (r) =>
          r.account.tipo === 'Gasto' &&
          !['6101', '6102', '6201'].includes(r.account.codigo)
      )
      .reduce((acc, r) => acc + r.saldoNeto, 0)
  );
  const totalGastos = round2(
    gastosOperativos + mermasAjustes + perdidaCambiaria + customGastos
  );
  const utilidadNeta = round2(utilidadBruta - totalGastos);

  return {
    ventas,
    delivery,
    otrosIngresos,
    gananciaCambiaria,
    customIngresos,
    totalIngresos,
    costoVentas,
    utilidadBruta,
    gastosOperativos,
    mermasAjustes,
    perdidaCambiaria,
    customGastos,
    totalGastos,
    utilidadNeta,
  };
}

export function computeBalanceSheet(
  accounts: AccountingAccount[],
  entries: JournalEntry[],
  upToMonth?: string
) {
  const filteredEntries = upToMonth
    ? entries.filter((e) => e.fecha.slice(0, 7) <= upToMonth)
    : entries;

  const { rows } = computeTrialBalance(accounts, filteredEntries);
  const activos = rows.filter((r) => r.account.tipo === 'Activo' && (r.debeMov !== 0 || r.haberMov !== 0));
  const pasivos = rows.filter((r) => r.account.tipo === 'Pasivo' && (r.debeMov !== 0 || r.haberMov !== 0));
  const patrimonio = rows.filter((r) => r.account.tipo === 'Patrimonio' && (r.debeMov !== 0 || r.haberMov !== 0));

  const { utilidadNeta: utilidadEjercicio } = computeIncomeStatement(accounts, filteredEntries);
  const totalActivos = round2(activos.reduce((acc, r) => acc + r.saldoNeto, 0));
  const totalPasivos = round2(pasivos.reduce((acc, r) => acc + r.saldoNeto, 0));
  const totalPatrimonioBase = round2(patrimonio.reduce((acc, r) => acc + r.saldoNeto, 0));
  const totalPatrimonio = round2(totalPatrimonioBase + utilidadEjercicio);
  const totalPasivosYPatrimonio = round2(totalPasivos + totalPatrimonio);

  return {
    activos,
    pasivos,
    patrimonio,
    utilidadEjercicio,
    totalActivos,
    totalPasivos,
    totalPatrimonio,
    totalPasivosYPatrimonio,
  };
}
