import {
  isCreditCardAccountType,
  type AccountFund,
  type AccountingAccount,
  type AppState,
  type BusinessLine,
  type CashFlowEntry,
  type Category,
  type InventoryMovement,
  type JournalEntry,
  type JournalLine,
  type JournalOriginType,
  type Payable,
  type PayablePayment,
  type Purchase,
  type Receivable,
  type ReceivablePayment,
  type Sale,
} from '../types/domain';
import { generateId, generateNextDocNumber, round2 } from '../utils/formatters';

export const DEFAULT_ACCOUNTING_ACCOUNTS: AccountingAccount[] = [
  { id: 'ACC-1101', codigo: '1101', nombre: 'Caja y Bancos', tipo: 'Activo', naturaleza: 'Deudora', sistema: true, activo: true },
  { id: 'ACC-1102', codigo: '1102', nombre: 'Cuentas por Cobrar (Clientes)', tipo: 'Activo', naturaleza: 'Deudora', sistema: true, activo: true },
  { id: 'ACC-1103', codigo: '1103', nombre: 'Inventario de Mercadería (General)', tipo: 'Activo', naturaleza: 'Deudora', sistema: true, activo: true },
  { id: 'ACC-1104', codigo: '1104', nombre: 'Inventario Artículos Amazon', tipo: 'Activo', naturaleza: 'Deudora', sistema: false, activo: true },
  { id: 'ACC-1105', codigo: '1105', nombre: 'Inventario de Ropa', tipo: 'Activo', naturaleza: 'Deudora', sistema: false, activo: true },
  { id: 'ACC-1201', codigo: '1201', nombre: 'Mobiliario y Equipo', tipo: 'Activo', naturaleza: 'Deudora', sistema: true, activo: true },
  { id: 'ACC-2101', codigo: '2101', nombre: 'Cuentas por Pagar (Proveedores)', tipo: 'Pasivo', naturaleza: 'Acreedora', sistema: true, activo: true },
  { id: 'ACC-2102', codigo: '2102', nombre: 'Tarjetas de Crédito por Pagar', tipo: 'Pasivo', naturaleza: 'Acreedora', sistema: true, activo: true },
  { id: 'ACC-2201', codigo: '2201', nombre: 'Préstamos por Pagar', tipo: 'Pasivo', naturaleza: 'Acreedora', sistema: true, activo: true },
  { id: 'ACC-3101', codigo: '3101', nombre: 'Capital y Aportes', tipo: 'Patrimonio', naturaleza: 'Acreedora', sistema: true, activo: true },
  { id: 'ACC-3201', codigo: '3201', nombre: 'Resultados Acumulados', tipo: 'Patrimonio', naturaleza: 'Acreedora', sistema: true, activo: true },
  { id: 'ACC-4101', codigo: '4101', nombre: 'Ingresos por Ventas', tipo: 'Ingreso', naturaleza: 'Acreedora', sistema: true, activo: true },
  { id: 'ACC-4102', codigo: '4102', nombre: 'Ingresos por Delivery / Envío', tipo: 'Ingreso', naturaleza: 'Acreedora', sistema: true, activo: true },
  { id: 'ACC-4201', codigo: '4201', nombre: 'Otros Ingresos', tipo: 'Ingreso', naturaleza: 'Acreedora', sistema: true, activo: true },
  { id: 'ACC-4202', codigo: '4202', nombre: 'Ganancia Cambiaria', tipo: 'Ingreso', naturaleza: 'Acreedora', sistema: true, activo: true },
  { id: 'ACC-5101', codigo: '5101', nombre: 'Costo de Ventas', tipo: 'Costo', naturaleza: 'Deudora', sistema: true, activo: true },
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

export function ensureBusinessLines(
  state: Pick<AppState, 'businessLines' | 'categories'>
): BusinessLine[] {
  if (state.businessLines && state.businessLines.length > 0) {
    return state.businessLines;
  }
  const rootCats = state.categories.filter((c) => !c.categoriaPadreId);
  const source = rootCats.length > 0 ? rootCats : state.categories;
  return source.map((c) => ({
    id: c.id,
    nombre: c.nombre,
    color: c.color || '#1E3A8A',
    cuentaInventarioId: c.cuentaInventarioId || 'ACC-1103',
    activo: c.estado !== 'Inactiva',
    creadoEn: c.creadoEn,
  }));
}

export function resolveCategoryBusinessLineId(cat: Category | undefined): string | undefined {
  if (!cat) return undefined;
  return cat.lineaNegocioId || cat.categoriaPadreId || cat.id;
}

export function getBusinessLineNamesForCategoryIds(
  state: Pick<AppState, 'businessLines' | 'categories'>,
  categoryIds: Array<string | undefined>
): string[] {
  const lines = ensureBusinessLines(state);
  const lineMap = new Map(lines.map((b) => [b.id, b.nombre]));
  const catMap = new Map(state.categories.map((c) => [c.id, c]));
  const result: string[] = [];
  const seen = new Set<string>();
  for (const rawId of categoryIds) {
    if (!rawId) continue;
    const cat = catMap.get(rawId);
    const resolvedId = cat ? resolveCategoryBusinessLineId(cat) || rawId : rawId;
    const name = lineMap.get(resolvedId) || cat?.nombre;
    if (name && !seen.has(name)) {
      seen.add(name);
      result.push(name);
    }
  }
  return result;
}

export function getBusinessLineLabelForCashFlow(
  state: Pick<AppState, 'businessLines' | 'categories' | 'sales' | 'purchases'>,
  entry: CashFlowEntry
): string {
  if (entry.distribucionLineas && entry.distribucionLineas.length > 0) {
    const names = getBusinessLineNamesForCategoryIds(
      state,
      entry.distribucionLineas.map((s) => s.categoriaId)
    );
    return names.length > 0 ? `Prorrateo: ${names.join(', ')}` : 'Prorrateado';
  }
  if (entry.categoriaId) {
    const names = getBusinessLineNamesForCategoryIds(state, [entry.categoriaId]);
    return names[0] || 'General';
  }
  if (entry.referenciaTipo === 'Venta' && entry.referenciaId) {
    const sale = state.sales.find((s) => s.id === entry.referenciaId);
    if (sale) {
      const names = getBusinessLineNamesForCategoryIds(
        state,
        sale.lineas.map((l) => l.categoriaId)
      );
      if (names.length > 0) return names.join(', ');
    }
  }
  if (entry.referenciaTipo === 'Compra' && entry.referenciaId) {
    const purchase = state.purchases.find((p) => p.id === entry.referenciaId);
    if (purchase) {
      const names = getBusinessLineNamesForCategoryIds(
        state,
        purchase.lineas.map((l) => l.categoriaId)
      );
      if (names.length > 0) return names.join(', ');
    }
  }
  return 'General';
}

function resolveAccount(accounts: AccountingAccount[], codigo: string): AccountingAccount {
  return (
    accounts.find((a) => a.codigo === codigo) ||
    DEFAULT_ACCOUNTING_ACCOUNTS.find((a) => a.codigo === codigo) ||
    DEFAULT_ACCOUNTING_ACCOUNTS[0]
  );
}

function resolveFundAccountCode(fundAccounts: AccountFund[], fundId?: string): string {
  if (!fundId) return '1101';
  const fund = fundAccounts.find((f) => f.id === fundId);
  return isCreditCardAccountType(fund?.tipo) ? '2102' : '1101';
}

function resolveAccountByIdOrCode(
  accounts: AccountingAccount[],
  idOrCode: string | undefined,
  fallbackCode: string
): AccountingAccount {
  if (idOrCode) {
    const byId = accounts.find((a) => a.id === idOrCode);
    if (byId) return byId;
    const byCode = accounts.find((a) => a.codigo === idOrCode);
    if (byCode) return byCode;
  }
  return resolveAccount(accounts, fallbackCode);
}

function makeLine(
  accounts: AccountingAccount[],
  codigo: string,
  debeNIO: number,
  haberNIO: number,
  nota?: string,
  categoriaId?: string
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
    ...(categoriaId ? { categoriaId } : {}),
  };
}

function makeLineForAccount(
  acc: AccountingAccount,
  debeNIO: number,
  haberNIO: number,
  nota?: string,
  categoriaId?: string
): JournalLine {
  return {
    id: generateId('JLN'),
    cuentaContableId: acc.id,
    cuentaCodigo: acc.codigo,
    cuentaNombre: acc.nombre,
    debeNIO: round2(debeNIO),
    haberNIO: round2(haberNIO),
    ...(nota ? { nota } : {}),
    ...(categoriaId ? { categoriaId } : {}),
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
  numero: string,
  categories: Category[] = [],
  fundAccounts: AccountFund[] = [],
  businessLines: BusinessLine[] = []
): JournalEntry | null {
  const total = round2(sale.totalNIO);
  const delivery = round2(sale.deliveryNIO || 0);
  const ventasNetas = round2(Math.max(0, total - delivery));
  const costoTotal = round2(sale.costoTotalNIO || 0);
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const lineMap = new Map(businessLines.map((b) => [b.id, b]));
  const lineas: JournalLine[] = [];

  if (total > 0) {
    if (sale.metodoPago === 'Crédito') {
      lineas.push(makeLine(accounts, '1102', total, 0, `CxC ${sale.cliente}`));
    } else {
      const fundCode = resolveFundAccountCode(fundAccounts, sale.cuentaId);
      lineas.push(makeLine(accounts, fundCode, total, 0, `${sale.metodoPago} · ${sale.cliente}`));
    }

    if (ventasNetas > 0) {
      const rawSubtotalSum = sale.lineas.reduce((acc, l) => acc + l.subtotalNIO, 0);
      const revByAcc = new Map<string, { acc: AccountingAccount; categoriaId?: string; amount: number }>();
      if (sale.lineas.length > 0 && rawSubtotalSum > 0) {
        const revAcc = resolveAccount(accounts, '4101');
        for (const l of sale.lineas) {
          const cat = catMap.get(l.categoriaId);
          const lineId = resolveCategoryBusinessLineId(cat) || l.categoriaId;
          const key = `${revAcc.id}::${lineId || ''}`;
          const share = round2((l.subtotalNIO / rawSubtotalSum) * ventasNetas);
          const existing = revByAcc.get(key);
          if (existing) existing.amount = round2(existing.amount + share);
          else revByAcc.set(key, { acc: revAcc, categoriaId: lineId, amount: share });
        }
        // Fix rounding drift on revenue lines so sum === ventasNetas
        const sumRev = round2(Array.from(revByAcc.values()).reduce((a, b) => a + b.amount, 0));
        const revDiff = round2(ventasNetas - sumRev);
        const firstRev = Array.from(revByAcc.values())[0];
        if (firstRev && revDiff !== 0) {
          firstRev.amount = round2(firstRev.amount + revDiff);
        }
        for (const { acc, categoriaId, amount } of revByAcc.values()) {
          if (amount > 0) {
            lineas.push(makeLineForAccount(acc, 0, amount, `Venta ${sale.numero}`, categoriaId));
          }
        }
      } else {
        lineas.push(makeLine(accounts, '4101', 0, ventasNetas, `Venta ${sale.numero}`));
      }
    }

    if (delivery > 0) {
      lineas.push(makeLine(accounts, '4102', 0, delivery, `Delivery ${sale.numero}`));
    }
  }

  if (costoTotal > 0) {
    const rawCogsSum = sale.lineas.reduce(
      (acc, l) => acc + l.cantidad * l.costoUnitarioNIO,
      0
    );
    if (sale.lineas.length > 0 && rawCogsSum > 0) {
      const cogsByAcc = new Map<string, { acc: AccountingAccount; categoriaId?: string; amount: number }>();
      const invByAcc = new Map<string, { acc: AccountingAccount; categoriaId?: string; amount: number }>();
      const cogsAcc = resolveAccount(accounts, '5101');
      for (const l of sale.lineas) {
        const lineCogs = round2((l.cantidad * l.costoUnitarioNIO / rawCogsSum) * costoTotal);
        if (lineCogs <= 0) continue;
        const cat = catMap.get(l.categoriaId);
        const lineId = resolveCategoryBusinessLineId(cat) || l.categoriaId;
        const bLine = lineId ? lineMap.get(lineId) : undefined;
        const invAcc = resolveAccountByIdOrCode(
          accounts,
          bLine?.cuentaInventarioId || cat?.cuentaInventarioId,
          '1103'
        );
        const cogsKey = `${cogsAcc.id}::${lineId || ''}`;
        const invKey = `${invAcc.id}::${lineId || ''}`;
        const eCogs = cogsByAcc.get(cogsKey);
        if (eCogs) eCogs.amount = round2(eCogs.amount + lineCogs);
        else cogsByAcc.set(cogsKey, { acc: cogsAcc, categoriaId: lineId, amount: lineCogs });
        const eInv = invByAcc.get(invKey);
        if (eInv) eInv.amount = round2(eInv.amount + lineCogs);
        else invByAcc.set(invKey, { acc: invAcc, categoriaId: lineId, amount: lineCogs });
      }
      const sumCogs = round2(Array.from(cogsByAcc.values()).reduce((a, b) => a + b.amount, 0));
      const cogsDiff = round2(costoTotal - sumCogs);
      const firstCogs = Array.from(cogsByAcc.values())[0];
      const firstInv = Array.from(invByAcc.values())[0];
      if (firstCogs && firstInv && cogsDiff !== 0) {
        firstCogs.amount = round2(firstCogs.amount + cogsDiff);
        firstInv.amount = round2(firstInv.amount + cogsDiff);
      }
      for (const { acc, categoriaId, amount } of cogsByAcc.values()) {
        if (amount > 0) lineas.push(makeLineForAccount(acc, amount, 0, `Costo venta ${sale.numero}`, categoriaId));
      }
      for (const { acc, categoriaId, amount } of invByAcc.values()) {
        if (amount > 0) lineas.push(makeLineForAccount(acc, 0, amount, `Salida inventario ${sale.numero}`, categoriaId));
      }
    } else {
      lineas.push(makeLine(accounts, '5101', costoTotal, 0, `Costo venta ${sale.numero}`));
      lineas.push(makeLine(accounts, '1103', 0, costoTotal, `Salida inventario ${sale.numero}`));
    }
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
  numero: string,
  categories: Category[] = [],
  fundAccounts: AccountFund[] = [],
  businessLines: BusinessLine[] = []
): JournalEntry | null {
  const total = round2(purchase.totalNIO);
  if (total <= 0) return null;
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const lineMap = new Map(businessLines.map((b) => [b.id, b]));
  const lineas: JournalLine[] = [];

  const rawLinesSum = purchase.lineas.reduce((acc, l) => acc + l.subtotalNIO, 0);
  if (purchase.lineas.length > 0 && rawLinesSum > 0) {
    const invByAcc = new Map<string, { acc: AccountingAccount; categoriaId?: string; amount: number }>();
    for (const l of purchase.lineas) {
      const cat = catMap.get(l.categoriaId);
      const lineId = resolveCategoryBusinessLineId(cat) || l.categoriaId;
      const bLine = lineId ? lineMap.get(lineId) : undefined;
      const invAcc = resolveAccountByIdOrCode(
        accounts,
        bLine?.cuentaInventarioId || cat?.cuentaInventarioId,
        '1103'
      );
      const key = `${invAcc.id}::${lineId || ''}`;
      const share = round2((l.subtotalNIO / rawLinesSum) * total);
      const existing = invByAcc.get(key);
      if (existing) existing.amount = round2(existing.amount + share);
      else invByAcc.set(key, { acc: invAcc, categoriaId: lineId, amount: share });
    }
    const sumInv = round2(Array.from(invByAcc.values()).reduce((a, b) => a + b.amount, 0));
    const invDiff = round2(total - sumInv);
    const firstInv = Array.from(invByAcc.values())[0];
    if (firstInv && invDiff !== 0) {
      firstInv.amount = round2(firstInv.amount + invDiff);
    }
    for (const { acc, categoriaId, amount } of invByAcc.values()) {
      if (amount > 0) {
        lineas.push(makeLineForAccount(acc, amount, 0, `Entrada compra ${purchase.numero}`, categoriaId));
      }
    }
  } else {
    lineas.push(makeLine(accounts, '1103', total, 0, `Entrada compra ${purchase.numero}`));
  }

  const fundCode = resolveFundAccountCode(fundAccounts, purchase.cuentaId);
  lineas.push(
    purchase.metodoPago === 'Crédito'
      ? makeLine(accounts, '2101', 0, total, `CxP ${purchase.proveedor}`)
      : makeLine(accounts, fundCode, 0, total, `${purchase.metodoPago} · ${purchase.proveedor}`)
  );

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
  numero: string,
  fundAccounts: AccountFund[] = []
): JournalEntry | null {
  const monto = round2(payment.montoNIO);
  if (monto <= 0) return null;
  const difCamb = round2(cashFlowEntry?.diferencialCambiarioNIO || 0);
  const fundCode = resolveFundAccountCode(fundAccounts, payment.cuentaId);
  const lineas: JournalLine[] = [
    makeLine(accounts, fundCode, monto, 0, `Cobro CxC ${receivable?.ventaNumero || payment.cxcId}`),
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
  numero: string,
  fundAccounts: AccountFund[] = []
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

  const fundCode = resolveFundAccountCode(fundAccounts, payment.cuentaId);
  lineas.push(makeLine(accounts, fundCode, 0, monto, `Pago CxP ${payable?.compraNumero || payment.cxpId}`));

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
  numero: string,
  rubroAccountMap: Record<string, string> = {},
  fundAccounts: AccountFund[] = []
): JournalEntry | null {
  const monto = round2(entry.montoNIO);
  if (monto <= 0) return null;
  const lineas: JournalLine[] = [];
  const mappedAccId = rubroAccountMap[entry.rubro];

  if (entry.tipo === 'TRANSFERENCIA') {
    const diff = round2(entry.diferencialCambiarioNIO || 0);
    const entradaNIO = round2(monto + diff);
    const destCode = resolveFundAccountCode(fundAccounts, entry.cuentaDestinoId);
    const origCode = resolveFundAccountCode(fundAccounts, entry.cuentaOrigenId);
    lineas.push(makeLine(accounts, destCode, entradaNIO, 0, `Entrada transferencia (${entry.cuentaDestinoId || ''})`));
    lineas.push(makeLine(accounts, origCode, 0, monto, `Salida transferencia (${entry.cuentaOrigenId || ''})`));
    if (diff > 0) {
      lineas.push(makeLine(accounts, '4202', 0, diff, 'Diferencial cambiario transferencia'));
    } else if (diff < 0) {
      lineas.push(makeLine(accounts, '6201', Math.abs(diff), 0, 'Diferencial cambiario transferencia'));
    }
  } else if (entry.tipo === 'INGRESO') {
    const lowerRubro = entry.rubro.toLowerCase();
    const fallbackCode =
      lowerRubro.includes('aporte') || lowerRubro.includes('capital') ? '3101' : '4201';
    const creditAcc = resolveAccountByIdOrCode(accounts, mappedAccId, fallbackCode);
    const destCode = resolveFundAccountCode(fundAccounts, entry.cuentaDestinoId);
    lineas.push(makeLine(accounts, destCode, monto, 0, entry.rubro));
    const splits = (entry.distribucionLineas || []).filter(
      (s) => (s.categoriaId || s.rubro) && s.montoOriginal > 0
    );
    const splitSum = splits.reduce((acc, s) => acc + s.montoOriginal, 0);
    if (splits.length > 0 && splitSum > 0) {
      let allocated = 0;
      splits.forEach((s, idx) => {
        const isLast = idx === splits.length - 1;
        const share = isLast
          ? round2(monto - allocated)
          : round2((s.montoOriginal / splitSum) * monto);
        allocated = round2(allocated + share);
        if (share > 0) {
          const lineRubro = s.rubro?.trim() || entry.rubro;
          const lineLower = lineRubro.toLowerCase();
          const lineFallback =
            lineLower.includes('aporte') || lineLower.includes('capital') ? '3101' : '4201';
          const lineCreditAcc = resolveAccountByIdOrCode(
            accounts,
            rubroAccountMap[lineRubro],
            lineFallback
          );
          lineas.push(
            makeLineForAccount(lineCreditAcc, 0, share, lineRubro, s.categoriaId || undefined)
          );
        }
      });
    } else {
      lineas.push(makeLineForAccount(creditAcc, 0, monto, entry.rubro, entry.categoriaId));
    }
  } else {
    const debitAcc = resolveAccountByIdOrCode(accounts, mappedAccId, '6101');
    const origCode = resolveFundAccountCode(fundAccounts, entry.cuentaOrigenId);
    const splits = (entry.distribucionLineas || []).filter(
      (s) => (s.categoriaId || s.rubro) && s.montoOriginal > 0
    );
    const splitSum = splits.reduce((acc, s) => acc + s.montoOriginal, 0);
    if (splits.length > 0 && splitSum > 0) {
      let allocated = 0;
      splits.forEach((s, idx) => {
        const isLast = idx === splits.length - 1;
        const share = isLast
          ? round2(monto - allocated)
          : round2((s.montoOriginal / splitSum) * monto);
        allocated = round2(allocated + share);
        if (share > 0) {
          const lineRubro = s.rubro?.trim() || entry.rubro;
          const lineDebitAcc = resolveAccountByIdOrCode(
            accounts,
            rubroAccountMap[lineRubro],
            '6101'
          );
          lineas.push(
            makeLineForAccount(lineDebitAcc, share, 0, lineRubro, s.categoriaId || undefined)
          );
        }
      });
    } else {
      lineas.push(makeLineForAccount(debitAcc, monto, 0, entry.rubro, entry.categoriaId));
    }
    lineas.push(makeLine(accounts, origCode, 0, monto, entry.rubro));
  }

  return finalizeEntry({
    numero,
    fecha: entry.fecha,
    descripcion: `${entry.rubro} · ${entry.descripcion}${entry.proveedor ? ` (${entry.proveedor})` : ''}`,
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
  numero: string,
  categories: Category[] = [],
  businessLines: BusinessLine[] = []
): JournalEntry | null {
  if (movement.referenciaTipo !== 'Ajuste') return null;
  const monto = round2(Math.abs(movement.cantidad) * movement.costoUnitarioNIO);
  if (monto <= 0) return null;

  const cat = categories.find((c) => c.id === movement.categoriaId);
  const lineId = resolveCategoryBusinessLineId(cat) || movement.categoriaId;
  const bLine = lineId ? businessLines.find((b) => b.id === lineId) : undefined;
  const invAcc = resolveAccountByIdOrCode(
    accounts,
    bLine?.cuentaInventarioId || cat?.cuentaInventarioId,
    '1103'
  );

  const lineas: JournalLine[] =
    movement.cantidad > 0
      ? [
          makeLineForAccount(invAcc, monto, 0, movement.productoNombre, lineId),
          makeLine(accounts, '6102', 0, monto, movement.notas || 'Ajuste positivo', lineId),
        ]
      : [
          makeLine(accounts, '6102', monto, 0, movement.notas || 'Ajuste negativo', lineId),
          makeLineForAccount(invAcc, 0, monto, movement.productoNombre, lineId),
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

  const cats = state.categories || [];
  const businessLines = ensureBusinessLines(state);
  const rubroMap = state.config.rubroAccountMap || {};
  const fundAccounts = state.accounts || [];

  for (const s of state.sales) {
    const e = buildSaleJournalEntry(accounts, s, nextNum(), cats, fundAccounts, businessLines);
    if (e) rawEntries.push(e);
  }
  for (const p of state.purchases) {
    const e = buildPurchaseJournalEntry(accounts, p, nextNum(), cats, fundAccounts, businessLines);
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
    const e = buildReceivablePaymentJournalEntry(accounts, rp, rec, cf, nextNum(), fundAccounts);
    if (e) rawEntries.push(e);
  }
  for (const pp of state.payablePayments) {
    const pay = state.payables.find((p) => p.id === pp.cxpId);
    const cf = state.cashFlow.find((c) => c.referenciaTipo === 'Pago_CxP' && c.referenciaId === pp.id);
    const e = buildPayablePaymentJournalEntry(accounts, pp, pay, cf, nextNum(), fundAccounts);
    if (e) rawEntries.push(e);
  }
  for (const cf of state.cashFlow) {
    if (!cf.referenciaTipo || cf.referenciaTipo === 'Manual' || cf.referenciaTipo === 'Transferencia') {
      const e = buildManualCashFlowJournalEntry(accounts, cf, nextNum(), rubroMap, fundAccounts);
      if (e) rawEntries.push(e);
    }
  }
  for (const mv of state.movements) {
    if (mv.referenciaTipo === 'Ajuste') {
      const e = buildInventoryAdjustmentJournalEntry(
        accounts,
        mv,
        state.config.tasaCambio,
        nextNum(),
        cats,
        businessLines
      );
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

export function enrichEntriesWithBusinessLines(
  state: AppState,
  entries: JournalEntry[]
): JournalEntry[] {
  const accounts = ensureAccountingAccounts(state);
  const cats = state.categories || [];
  const businessLines = ensureBusinessLines(state);
  const rubroMap = state.config.rubroAccountMap || {};
  const fundAccounts = state.accounts || [];

  const saleMap = new Map(state.sales.map((s) => [s.id, s]));
  const purchaseMap = new Map(state.purchases.map((p) => [p.id, p]));
  const cashFlowMap = new Map(state.cashFlow.map((c) => [c.id, c]));
  const moveMap = new Map(state.movements.map((m) => [m.id, m]));

  return entries.map((entry) => {
    const needsTag =
      entry.origenId &&
      ['Venta', 'Compra', 'CashFlow', 'Ajuste_Inventario'].includes(entry.origenTipo) &&
      entry.lineas.some(
        (l) =>
          !l.categoriaId &&
          (['4101', '5101', '6101', '6102'].includes(l.cuentaCodigo) ||
            l.cuentaCodigo.startsWith('110')) &&
          l.cuentaCodigo !== '1101' &&
          l.cuentaCodigo !== '1102'
      );

    if (!needsTag || !entry.origenId) return entry;

    let rebuilt: JournalEntry | null = null;
    if (entry.origenTipo === 'Venta') {
      const s = saleMap.get(entry.origenId);
      if (s) rebuilt = buildSaleJournalEntry(accounts, s, entry.numero, cats, fundAccounts, businessLines);
    } else if (entry.origenTipo === 'Compra') {
      const p = purchaseMap.get(entry.origenId);
      if (p) rebuilt = buildPurchaseJournalEntry(accounts, p, entry.numero, cats, fundAccounts, businessLines);
    } else if (entry.origenTipo === 'CashFlow') {
      const cf = cashFlowMap.get(entry.origenId);
      if (cf) rebuilt = buildManualCashFlowJournalEntry(accounts, cf, entry.numero, rubroMap, fundAccounts);
    } else if (entry.origenTipo === 'Ajuste_Inventario') {
      const mv = moveMap.get(entry.origenId);
      if (mv) {
        rebuilt = buildInventoryAdjustmentJournalEntry(
          accounts,
          mv,
          state.config.tasaCambio,
          entry.numero,
          cats,
          businessLines
        );
      }
    }

    if (!rebuilt) return entry;
    return { ...rebuilt, id: entry.id, numero: entry.numero };
  });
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
  monthFilter?: string,
  lineFilter?: { categoryId?: string | Set<string>; accountIds?: Set<string> }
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

  const catSet =
    lineFilter?.categoryId instanceof Set
      ? lineFilter.categoryId
      : lineFilter?.categoryId
        ? new Set([lineFilter.categoryId])
        : null;

  for (const entry of filtered) {
    for (const line of entry.lineas) {
      if (catSet) {
        if (line.categoriaId) {
          if (!catSet.has(line.categoriaId)) continue;
        } else if (!lineFilter?.accountIds?.has(line.cuentaContableId)) {
          continue;
        }
      } else if (lineFilter?.accountIds && !lineFilter.accountIds.has(line.cuentaContableId)) {
        continue;
      }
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
  monthFilter?: string,
  accountIdsFilter?: Set<string>,
  categoryIdFilter?: string | Set<string>
) {
  const { rows: allRows } = computeTrialBalance(
    accounts,
    entries,
    monthFilter,
    categoryIdFilter || accountIdsFilter
      ? { categoryId: categoryIdFilter, accountIds: accountIdsFilter }
      : undefined
  );
  const rows =
    !categoryIdFilter && accountIdsFilter
      ? allRows.filter((r) => accountIdsFilter.has(r.account.id))
      : allRows;
  const byCode = (code: string) => rows.find((r) => r.account.codigo === code)?.saldoNeto || 0;

  const ingresosDetalle = rows.filter(
    (r) => r.account.tipo === 'Ingreso' && (r.debeMov !== 0 || r.haberMov !== 0)
  );
  const costosDetalle = rows.filter(
    (r) => r.account.tipo === 'Costo' && (r.debeMov !== 0 || r.haberMov !== 0)
  );
  const gastosDetalle = rows.filter(
    (r) => r.account.tipo === 'Gasto' && (r.debeMov !== 0 || r.haberMov !== 0)
  );

  const ventas = byCode('4101');
  const delivery = byCode('4102');
  const otrosIngresos = byCode('4201');
  const gananciaCambiaria = byCode('4202');
  const customIngresos = round2(
    ingresosDetalle
      .filter((r) => !['4101', '4102', '4201', '4202'].includes(r.account.codigo))
      .reduce((acc, r) => acc + r.saldoNeto, 0)
  );
  const totalIngresos = round2(
    ingresosDetalle.reduce((acc, r) => acc + r.saldoNeto, 0)
  );

  const costoVentas = round2(
    costosDetalle.reduce((acc, r) => acc + r.saldoNeto, 0)
  );
  const utilidadBruta = round2(totalIngresos - costoVentas);

  const gastosOperativos = byCode('6101');
  const mermasAjustes = byCode('6102');
  const perdidaCambiaria = byCode('6201');
  const customGastos = round2(
    gastosDetalle
      .filter((r) => !['6101', '6102', '6201'].includes(r.account.codigo))
      .reduce((acc, r) => acc + r.saldoNeto, 0)
  );
  const totalGastos = round2(
    gastosDetalle.reduce((acc, r) => acc + r.saldoNeto, 0)
  );
  const utilidadNeta = round2(utilidadBruta - totalGastos);

  return {
    ingresosDetalle,
    costosDetalle,
    gastosDetalle,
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
  upToMonth?: string,
  accountIdsFilter?: Set<string>,
  categoryIdFilter?: string | Set<string>
) {
  const filteredEntries = upToMonth
    ? entries.filter((e) => e.fecha.slice(0, 7) <= upToMonth)
    : entries;

  const { rows: allRows } = computeTrialBalance(
    accounts,
    filteredEntries,
    undefined,
    categoryIdFilter || accountIdsFilter
      ? { categoryId: categoryIdFilter, accountIds: accountIdsFilter }
      : undefined
  );
  const rows =
    !categoryIdFilter && accountIdsFilter
      ? allRows.filter((r) => accountIdsFilter.has(r.account.id))
      : allRows;
  const activos = rows.filter((r) => r.account.tipo === 'Activo' && (r.debeMov !== 0 || r.haberMov !== 0));
  const pasivos = rows.filter((r) => r.account.tipo === 'Pasivo' && (r.debeMov !== 0 || r.haberMov !== 0));
  const patrimonio = rows.filter((r) => r.account.tipo === 'Patrimonio' && (r.debeMov !== 0 || r.haberMov !== 0));

  const { utilidadNeta: utilidadEjercicio } = computeIncomeStatement(
    accounts,
    filteredEntries,
    undefined,
    accountIdsFilter,
    categoryIdFilter
  );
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
