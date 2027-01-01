import { describe, expect, it } from 'vitest';
import { createPaletasDemoState } from '../data/demoPreset';
import {
  computeBalanceSheet,
  computeIncomeStatement,
  computeTrialBalance,
  enrichEntriesWithBusinessLines,
  ensureAccountingAccounts,
  rebuildAllJournalEntries,
} from './accounting';
import {
  deleteAccount,
  deleteManualPayable,
  rebuildAccountingHistory,
  registerAccountTransfer,
  registerManualCashFlow,
  registerManualJournalEntry,
  registerManualPayable,
  registerManualReceivable,
  registerSale,
  upsertAccount,
  upsertBusinessLine,
  upsertCategory,
} from './engine';
import { isCreditCardAccountType } from '../types/domain';
import { computeDashboardKPIs } from '../utils/analytics';

describe('Accounting Engine (Partida Doble)', () => {
  it('reconstructs balanced journal entries from demo history', () => {
    const demo = createPaletasDemoState();
    const res = rebuildAccountingHistory(demo);
    expect(res.ok).toBe(true);
    const entries = res.state.journalEntries || [];
    expect(entries.length).toBeGreaterThan(0);

    for (const e of entries) {
      expect(Math.abs(e.totalDebeNIO - e.totalHaberNIO)).toBeLessThanOrEqual(0.01);
    }

    const accounts = ensureAccountingAccounts(res.state);
    const tb = computeTrialBalance(accounts, entries);
    expect(Math.abs(tb.totalDebe - tb.totalHaber)).toBeLessThanOrEqual(0.05);
    expect(Math.abs(tb.totalSaldoDeudor - tb.totalSaldoAcreedor)).toBeLessThanOrEqual(0.05);

    const bs = computeBalanceSheet(accounts, entries);
    expect(Math.abs(bs.totalActivos - bs.totalPasivosYPatrimonio)).toBeLessThanOrEqual(0.05);
  });

  it('records delivery revenue separately in account 4102 even on credit sales', () => {
    const demo = createPaletasDemoState();
    const prod = demo.products[0];
    const saleRes = registerSale(demo, {
      fecha: new Date().toISOString(),
      cliente: 'Cliente Crédito Delivery',
      metodoPago: 'Crédito',
      moneda: 'NIO',
      descuentoNIO: 0,
      deliveryNIO: 80,
      deliveryDireccion: 'Managua',
      lineas: [{ productoId: prod.id, cantidad: 1, precioUnitarioNIO: 100 }],
    });

    expect(saleRes.ok).toBe(true);
    const entries = saleRes.state.journalEntries || [];
    const saleEntry = entries[0];
    expect(saleEntry.origenTipo).toBe('Venta');
    const cxcLine = saleEntry.lineas.find((l) => l.cuentaCodigo === '1102');
    const salesLine = saleEntry.lineas.find((l) => l.cuentaCodigo === '4101');
    const delivLine = saleEntry.lineas.find((l) => l.cuentaCodigo === '4102');

    expect(cxcLine?.debeNIO).toBe(180);
    expect(salesLine?.haberNIO).toBe(100);
    expect(delivLine?.haberNIO).toBe(80);

    const accounts = ensureAccountingAccounts(saleRes.state);
    const pnl = computeIncomeStatement(accounts, entries);
    expect(pnl.delivery).toBeGreaterThanOrEqual(80);
  });

  it('rejects unbalanced manual journal entries and preserves balanced ones on rebuild', () => {
    const demo = createPaletasDemoState();
    const bad = registerManualJournalEntry(demo, {
      fecha: new Date().toISOString(),
      descripcion: 'Asiento descuadrado',
      lineas: [
        { cuentaContableId: 'ACC-1101', debeNIO: 100, haberNIO: 0 },
        { cuentaContableId: 'ACC-3101', debeNIO: 0, haberNIO: 90 },
      ],
    });
    expect(bad.ok).toBe(false);

    const good = registerManualJournalEntry(demo, {
      fecha: new Date().toISOString(),
      descripcion: 'Aporte capital',
      lineas: [
        { cuentaContableId: 'ACC-1101', debeNIO: 500, haberNIO: 0 },
        { cuentaContableId: 'ACC-3101', debeNIO: 0, haberNIO: 500 },
      ],
    });
    expect(good.ok).toBe(true);

    const rebuilt = rebuildAllJournalEntries(good.state);
    expect(rebuilt.some((e) => e.origenTipo === 'Manual' && e.descripcion === 'Aporte capital')).toBe(
      true
    );
  });

  it('registers manual CxC and CxP opening balances against 3101 and includes 1201/2201 accounts', () => {
    const demo = createPaletasDemoState();
    const accounts = ensureAccountingAccounts(demo);
    expect(accounts.some((a) => a.codigo === '1201')).toBe(true);
    expect(accounts.some((a) => a.codigo === '2201')).toBe(true);

    const today = new Date().toISOString();
    const cxcRes = registerManualReceivable(demo, {
      cliente: 'Cliente Saldo Inicial',
      concepto: 'Fact. previa 001',
      fechaEmision: today,
      fechaVencimiento: today,
      moneda: 'NIO',
      montoOriginal: 450,
      esSaldoInicial: true,
    });
    expect(cxcRes.ok).toBe(true);
    const cxcEntry = cxcRes.state.journalEntries?.[0];
    expect(cxcEntry?.origenTipo).toBe('CxC_Manual');
    expect(cxcEntry?.lineas.find((l) => l.cuentaCodigo === '1102')?.debeNIO).toBe(450);
    expect(cxcEntry?.lineas.find((l) => l.cuentaCodigo === '3101')?.haberNIO).toBe(450);

    const cxpRes = registerManualPayable(cxcRes.state, {
      proveedor: 'Banco Proveedor',
      concepto: 'Saldo inicial deuda',
      fechaEmision: today,
      fechaVencimiento: today,
      moneda: 'NIO',
      montoOriginal: 300,
      esSaldoInicial: true,
    });
    expect(cxpRes.ok).toBe(true);
    const cxpEntry = cxpRes.state.journalEntries?.[0];
    expect(cxpEntry?.origenTipo).toBe('CxP_Manual');
    expect(cxpEntry?.lineas.find((l) => l.cuentaCodigo === '3101')?.debeNIO).toBe(300);
    expect(cxpEntry?.lineas.find((l) => l.cuentaCodigo === '2101')?.haberNIO).toBe(300);

    const payId = cxpRes.state.payables[0].id;
    const delRes = deleteManualPayable(cxpRes.state, payId);
    expect(delRes.ok).toBe(true);
    expect(delRes.state.journalEntries?.some((j) => j.origenId === payId)).toBe(false);
  });

  it('routes inventory to category-specific account while unifying sales (4101) and COGS (5101) by business line', () => {
    const demo = createPaletasDemoState();
    const amazonCat = {
      ...demo.categories[0],
      id: 'CAT-AMZ',
      nombre: 'Artículos Amazon',
      prefijoSku: 'AMZ',
      cuentaInventarioId: 'ACC-1104',
    };
    const amazonProd = {
      ...demo.products[0],
      id: 'PRD-AMZ-1',
      sku: 'AMZ-001',
      nombre: 'Audífonos Amazon',
      categoriaId: 'CAT-AMZ',
      costoUnitarioNIO: 200,
      precioVentaNIO: 450,
      stockActual: 5,
    };
    const state = {
      ...demo,
      categories: [...demo.categories, amazonCat],
      products: [...demo.products, amazonProd],
    };

    const saleRes = registerSale(state, {
      fecha: new Date().toISOString(),
      cliente: 'Cliente Amazon',
      metodoPago: 'Efectivo',
      cuentaId: state.accounts[0].id,
      moneda: 'NIO',
      descuentoNIO: 0,
      lineas: [{ productoId: amazonProd.id, cantidad: 2, precioUnitarioNIO: 450 }],
    });
    expect(saleRes.ok).toBe(true);
    const entry = saleRes.state.journalEntries?.[0];
    expect(entry?.lineas.find((l) => l.cuentaCodigo === '4101' && l.categoriaId === 'CAT-AMZ')?.haberNIO).toBe(900);
    expect(entry?.lineas.find((l) => l.cuentaCodigo === '5101' && l.categoriaId === 'CAT-AMZ')?.debeNIO).toBe(400);
    expect(entry?.lineas.find((l) => l.cuentaCodigo === '1104' && l.categoriaId === 'CAT-AMZ')?.haberNIO).toBe(400);

    const accounts = ensureAccountingAccounts(saleRes.state);
    const lineFilter = new Set(['ACC-4101', 'ACC-5101', 'ACC-6101', 'ACC-1104']);
    const linePnl = computeIncomeStatement(
      accounts,
      saleRes.state.journalEntries || [],
      undefined,
      lineFilter,
      'CAT-AMZ'
    );
    expect(linePnl.totalIngresos).toBe(900);
    expect(linePnl.costoVentas).toBe(400);
    expect(linePnl.utilidadBruta).toBe(500);
  });

  it('keeps 1101 Cash & Banks reconciled with Dashboard liquidity on new account initial balance and FX transfers', () => {
    const demo = createPaletasDemoState();
    const rebuilt = rebuildAccountingHistory(demo);
    expect(rebuilt.ok).toBe(true);

    // Create a new USD account with initial balance 50.38
    const accRes = upsertAccount(rebuilt.state, {
      nombre: 'BAC Dólares',
      tipo: 'Banco',
      moneda: 'USD',
      saldoInicial: 50.38,
      activo: true,
    });
    expect(accRes.ok).toBe(true);

    // Perform an FX transfer from USD to NIO at a custom rate (37.00 vs 36.62)
    const usdAcc = accRes.state.accounts.find((a) => a.nombre === 'BAC Dólares')!;
    const nioAcc = accRes.state.accounts.find((a) => a.moneda === 'NIO')!;
    const trRes = registerAccountTransfer(accRes.state, {
      fecha: new Date().toISOString(),
      cuentaOrigenId: usdAcc.id,
      cuentaDestinoId: nioAcc.id,
      montoOrigen: 20,
      tasaAplicada: 37.0,
      notas: 'Venta de $20',
    });
    expect(trRes.ok).toBe(true);

    const rate = trRes.state.config.tasaCambio;
    const liquidezNIO = Number(
      trRes.state.accounts
        .filter((a) => a.activo)
        .reduce((acc, a) => acc + (a.moneda === 'NIO' ? a.saldoActual : a.saldoActual * rate), 0)
        .toFixed(2)
    );
    let saldo1101 = 0;
    for (const e of trRes.state.journalEntries || []) {
      for (const l of e.lineas) {
        if (l.cuentaCodigo === '1101') {
          saldo1101 += l.debeNIO - l.haberNIO;
        }
      }
    }
    expect(Math.abs(liquidezNIO - saldo1101)).toBeLessThanOrEqual(0.05);
  });

  it('handles Tarjeta de Crédito as liability (2102) excluded from cash liquidity', () => {
    const demo = createPaletasDemoState();
    const rebuilt = rebuildAccountingHistory(demo);
    expect(rebuilt.ok).toBe(true);

    const baseKpis = computeDashboardKPIs({
      ...rebuilt.state,
      tasaCambio: rebuilt.state.config.tasaCambio,
    });

    // 1. Create a Tarjeta de Crédito account with $200 initial debt
    const cardRes = upsertAccount(rebuilt.state, {
      nombre: 'Visa BAC USD',
      tipo: 'Tarjeta de Crédito',
      moneda: 'USD',
      saldoInicial: 200,
      activo: true,
    });
    expect(cardRes.ok).toBe(true);

    const cardAcc = cardRes.state.accounts.find((a) => a.nombre === 'Visa BAC USD')!;
    expect(isCreditCardAccountType(cardAcc.tipo)).toBe(true);
    expect(cardAcc.saldoActual).toBe(-200);

    // Liquidez en Caja/Bancos must NOT decrease when adding a credit card with debt
    const afterCardKpis = computeDashboardKPIs({
      ...cardRes.state,
      tasaCambio: cardRes.state.config.tasaCambio,
    });
    expect(afterCardKpis.liquidezTotalNIO).toBe(baseKpis.liquidezTotalNIO);

    // 2. Register an operating expense ($50) paid with the credit card
    const expenseRes = registerManualCashFlow(cardRes.state, {
      fecha: new Date().toISOString(),
      tipo: 'EGRESO',
      rubro: 'Publicidad',
      cuentaId: cardAcc.id,
      montoOriginal: 50,
      moneda: 'USD',
      descripcion: 'Pauta en redes con tarjeta',
    });
    expect(expenseRes.ok).toBe(true);
    const cardAfterExpense = expenseRes.state.accounts.find((a) => a.id === cardAcc.id)!;
    expect(cardAfterExpense.saldoActual).toBe(-250);

    // 3. Pay $100 toward the credit card from a NIO/USD cash/bank account
    const bankAcc = expenseRes.state.accounts.find((a) => !isCreditCardAccountType(a.tipo) && a.activo)!;
    const payRes = registerAccountTransfer(expenseRes.state, {
      fecha: new Date().toISOString(),
      cuentaOrigenId: bankAcc.id,
      cuentaDestinoId: cardAcc.id,
      montoOrigen: bankAcc.moneda === 'USD' ? 100 : 100 * expenseRes.state.config.tasaCambio,
      tasaAplicada: expenseRes.state.config.tasaCambio,
      notas: 'Abono a Visa BAC',
    });
    expect(payRes.ok).toBe(true);

    const cardFinal = payRes.state.accounts.find((a) => a.id === cardAcc.id)!;
    expect(cardFinal.saldoActual).toBe(-150);

    // Verify 2102 balance matches credit card debt in NIO (150 * tasaCambio)
    const rate = payRes.state.config.tasaCambio;
    let saldo2102 = 0;
    for (const e of payRes.state.journalEntries || []) {
      for (const l of e.lineas) {
        if (l.cuentaCodigo === '2102') {
          saldo2102 += l.haberNIO - l.debeNIO;
        }
      }
    }
    expect(Math.abs(saldo2102 - 150 * rate)).toBeLessThanOrEqual(0.1);
  });

  it('allows setting initial balance when editing a zero-balance account and deleting unused zero-balance accounts', () => {
    const demo = createPaletasDemoState();
    const rebuilt = rebuildAccountingHistory(demo);
    expect(rebuilt.ok).toBe(true);

    // 1. Create a credit card with 0 initial balance
    const createRes = upsertAccount(rebuilt.state, {
      nombre: 'Wallmart 1586 US$',
      tipo: 'Tarjeta de Crédito',
      moneda: 'USD',
      saldoInicial: 0,
      activo: true,
    });
    expect(createRes.ok).toBe(true);
    const createdCard = createRes.state.accounts.find((a) => a.nombre === 'Wallmart 1586 US$')!;
    expect(createdCard.saldoActual).toBe(0);

    // 2. Edit the card to enter initial debt of $300
    const editRes = upsertAccount(createRes.state, {
      id: createdCard.id,
      nombre: 'Wallmart 1586 US$',
      tipo: 'Tarjeta de Crédito',
      moneda: 'USD',
      saldoInicial: 300,
      activo: true,
    });
    expect(editRes.ok).toBe(true);
    const updatedCard = editRes.state.accounts.find((a) => a.id === createdCard.id)!;
    expect(updatedCard.saldoActual).toBe(-300);

    // Cannot delete an account with non-zero balance
    const failDelBalance = deleteAccount(editRes.state, createdCard.id);
    expect(failDelBalance.ok).toBe(false);

    // 3. Create an empty unused bank account and delete it
    const emptyRes = upsertAccount(editRes.state, {
      nombre: 'Cuenta Temporal',
      tipo: 'Banco',
      moneda: 'NIO',
      saldoInicial: 0,
      activo: true,
    });
    expect(emptyRes.ok).toBe(true);
    const emptyAcc = emptyRes.state.accounts.find((a) => a.nombre === 'Cuenta Temporal')!;
    const delRes = deleteAccount(emptyRes.state, emptyAcc.id);
    expect(delRes.ok).toBe(true);
    expect(delRes.state.accounts.some((a) => a.id === emptyAcc.id)).toBe(false);
  });

  it('separates expenses, revenues, and costs by business line (categoriaId) in Income Statement', () => {
    const demo = createPaletasDemoState();
    const rebuilt = rebuildAccountingHistory(demo);
    expect(rebuilt.ok).toBe(true);

    const catA = rebuilt.state.categories[0];
    const catB = rebuilt.state.categories[1];
    const cashAcc = rebuilt.state.accounts.find((a) => a.activo)!;

    // Register an expense assigned to catA and another assigned to catB
    const expARes = registerManualCashFlow(rebuilt.state, {
      fecha: new Date().toISOString(),
      tipo: 'EGRESO',
      rubro: 'Publicidad',
      descripcion: 'Anuncio línea A',
      cuentaId: cashAcc.id,
      moneda: 'NIO',
      montoOriginal: 300,
      categoriaId: catA.id,
    });
    expect(expARes.ok).toBe(true);

    const expBRes = registerManualCashFlow(expARes.state, {
      fecha: new Date().toISOString(),
      tipo: 'EGRESO',
      rubro: 'Publicidad',
      descripcion: 'Anuncio línea B',
      cuentaId: cashAcc.id,
      moneda: 'NIO',
      montoOriginal: 500,
      categoriaId: catB.id,
    });
    expect(expBRes.ok).toBe(true);

    const lineAccountIdsA = new Set<string>([
      catA.cuentaIngresoId || 'ACC-4101',
      catA.cuentaCostoId || 'ACC-5101',
      catA.cuentaInventarioId || 'ACC-1103',
    ]);
    const pnlA = computeIncomeStatement(
      expBRes.state.accountingAccounts || [],
      expBRes.state.journalEntries || [],
      undefined,
      lineAccountIdsA,
      catA.id
    );
    expect(pnlA.totalGastos).toBe(300);

    const lineAccountIdsB = new Set<string>([
      catB.cuentaIngresoId || 'ACC-4101',
      catB.cuentaCostoId || 'ACC-5101',
      catB.cuentaInventarioId || 'ACC-1103',
    ]);
    const pnlB = computeIncomeStatement(
      expBRes.state.accountingAccounts || [],
      expBRes.state.journalEntries || [],
      undefined,
      lineAccountIdsB,
      catB.id
    );
    expect(pnlB.totalGastos).toBe(500);
  });

  it('prorates a single expense across multiple business lines (distribucionLineas)', () => {
    const demo = createPaletasDemoState();
    const rebuilt = rebuildAccountingHistory(demo);
    expect(rebuilt.ok).toBe(true);

    const catA = rebuilt.state.categories[0];
    const catB = rebuilt.state.categories[1];
    const cashAcc = rebuilt.state.accounts.find((a) => a.activo && a.moneda === 'NIO')!;
    const initialCash = cashAcc.saldoActual;

    // 1. Reject mismatched split sum
    const badSplit = registerManualCashFlow(rebuilt.state, {
      fecha: new Date().toISOString(),
      tipo: 'EGRESO',
      rubro: 'Energía/Congeladores',
      descripcion: 'Luz prorrateada mal',
      cuentaId: cashAcc.id,
      moneda: 'NIO',
      montoOriginal: 1000,
      distribucionLineas: [
        { categoriaId: catA.id, montoOriginal: 500 },
        { categoriaId: catB.id, montoOriginal: 300 },
      ],
    });
    expect(badSplit.ok).toBe(false);

    // 2. Accept exact split sum (600 + 400 = 1000)
    const okSplit = registerManualCashFlow(rebuilt.state, {
      fecha: new Date().toISOString(),
      tipo: 'EGRESO',
      rubro: 'Energía/Congeladores',
      descripcion: 'Luz prorrateada',
      cuentaId: cashAcc.id,
      moneda: 'NIO',
      montoOriginal: 1000,
      distribucionLineas: [
        { categoriaId: catA.id, montoOriginal: 600 },
        { categoriaId: catB.id, montoOriginal: 400 },
      ],
    });
    expect(okSplit.ok).toBe(true);

    const cashAfter = okSplit.state.accounts.find((a) => a.id === cashAcc.id)!;
    expect(cashAfter.saldoActual).toBe(Number((initialCash - 1000).toFixed(2)));

    const pnlA = computeIncomeStatement(
      okSplit.state.accountingAccounts || [],
      okSplit.state.journalEntries || [],
      undefined,
      new Set([catA.cuentaIngresoId || 'ACC-4101']),
      catA.id
    );
    expect(pnlA.totalGastos).toBe(600);

    const pnlB = computeIncomeStatement(
      okSplit.state.accountingAccounts || [],
      okSplit.state.journalEntries || [],
      undefined,
      new Set([catB.cuentaIngresoId || 'ACC-4101']),
      catB.id
    );
    expect(pnlB.totalGastos).toBe(400);
  });

  it('supports multiple rubros and business lines in a single CashFlow entry', () => {
    const demo = createPaletasDemoState();
    const rebuilt = rebuildAccountingHistory(demo);
    expect(rebuilt.ok).toBe(true);

    const catA = rebuilt.state.categories[0];
    const cashAcc = rebuilt.state.accounts.find((a) => a.activo && a.moneda === 'NIO')!;

    const res = registerManualCashFlow(rebuilt.state, {
      fecha: new Date().toISOString(),
      tipo: 'EGRESO',
      rubro: 'Varios rubros',
      descripcion: 'Pago combinado factura servicios',
      cuentaId: cashAcc.id,
      moneda: 'NIO',
      montoOriginal: 900,
      distribucionLineas: [
        { categoriaId: catA.id, rubro: 'Energía/Congeladores', montoOriginal: 500 },
        { categoriaId: '', rubro: 'Internet/Telefonía', montoOriginal: 400 },
      ],
    });
    expect(res.ok).toBe(true);

    const entries = res.state.journalEntries || [];
    const lastEntry = entries.find((e) =>
      e.descripcion.includes('Pago combinado factura servicios')
    )!;
    expect(lastEntry).toBeDefined();
    expect(lastEntry.totalDebeNIO).toBe(900);
    expect(lastEntry.totalHaberNIO).toBe(900);

    const energiaLine = lastEntry.lineas.find((l) => l.nota === 'Energía/Congeladores');
    const internetLine = lastEntry.lineas.find((l) => l.nota === 'Internet/Telefonía');
    expect(energiaLine?.debeNIO).toBe(500);
    expect(energiaLine?.categoriaId).toBe(catA.id);
    expect(internetLine?.debeNIO).toBe(400);
    expect(internetLine?.categoriaId).toBeUndefined();
  });

  it('separates BusinessLine (Parametrization) from product Category (Inventory) and rolls up P&L', () => {
    const demo = createPaletasDemoState();
    const rebuilt = rebuildAccountingHistory(demo);
    expect(rebuilt.ok).toBe(true);

    // 1. Create a dedicated BusinessLine with its own inventory account ACC-1104
    const blRes = upsertBusinessLine(rebuilt.state, {
      nombre: 'Heladería Integral',
      color: '#1E3A8A',
      cuentaInventarioId: 'ACC-1104',
      activo: true,
    });
    expect(blRes.ok).toBe(true);
    const heladeria = blRes.state.businessLines!.find((b) => b.nombre === 'Heladería Integral')!;

    // 2. Create a product Category "Yogures" linked to Heladería Integral
    const catRes = upsertCategory(blRes.state, {
      nombre: 'Yogures',
      prefijoSku: 'YOG',
      descripcion: 'Yogures artesanales',
      lineaNegocioId: heladeria.id,
      color: '#10B981',
      stockMinimoDefault: 5,
      permitirVentaSinStock: false,
      estado: 'Activa',
    });
    expect(catRes.ok).toBe(true);
    const yoguresCat = catRes.state.categories.find((c) => c.nombre === 'Yogures')!;
    expect(yoguresCat.lineaNegocioId).toBe(heladeria.id);

    // 3. Add a product in Yogures and sell 2 units
    const yogurProd = {
      ...catRes.state.products[0],
      id: 'PRD-YOG-1',
      sku: 'YOG-001',
      nombre: 'Yogur Griego',
      categoriaId: yoguresCat.id,
      costoUnitarioNIO: 50,
      precioVentaNIO: 120,
      stockActual: 10,
    };
    const withProd = {
      ...catRes.state,
      products: [...catRes.state.products, yogurProd],
    };
    const saleRes = registerSale(withProd, {
      fecha: new Date().toISOString(),
      cliente: 'Cliente Yogur',
      metodoPago: 'Efectivo',
      cuentaId: withProd.accounts[0].id,
      moneda: 'NIO',
      descuentoNIO: 0,
      lineas: [{ productoId: yogurProd.id, cantidad: 2, precioUnitarioNIO: 120 }],
    });
    expect(saleRes.ok).toBe(true);

    // Inventory should hit ACC-1104 (from BusinessLine), revenue 4101, COGS 5101, tagged with heladeria.id
    const saleEntry = saleRes.state.journalEntries![0];
    expect(saleEntry.lineas.find((l) => l.cuentaCodigo === '4101' && l.categoriaId === heladeria.id)?.haberNIO).toBe(240);
    expect(saleEntry.lineas.find((l) => l.cuentaCodigo === '5101' && l.categoriaId === heladeria.id)?.debeNIO).toBe(100);
    expect(saleEntry.lineas.find((l) => l.cuentaCodigo === '1104' && l.categoriaId === heladeria.id)?.haberNIO).toBe(100);

    // 4. Register an expense directly to heladeria.id and check P&L
    const expRes = registerManualCashFlow(saleRes.state, {
      fecha: new Date().toISOString(),
      tipo: 'EGRESO',
      rubro: 'Publicidad',
      descripcion: 'Promo Yogures',
      cuentaId: saleRes.state.accounts[0].id,
      moneda: 'NIO',
      montoOriginal: 40,
      categoriaId: heladeria.id,
    });
    expect(expRes.ok).toBe(true);

    const pnl = computeIncomeStatement(
      expRes.state.accountingAccounts || [],
      expRes.state.journalEntries || [],
      undefined,
      new Set(['ACC-4101', 'ACC-5101', 'ACC-1104']),
      new Set([heladeria.id, yoguresCat.id])
    );
    expect(pnl.totalIngresos).toBe(240);
    expect(pnl.costoVentas).toBe(100);
    expect(pnl.totalGastos).toBe(40);
    expect(pnl.utilidadNeta).toBe(100);
  });

  it('shows zero in other business lines when all operations belong only to Paletas (even before rebuild)', () => {
    const demo = createPaletasDemoState();
    const rebuilt = rebuildAccountingHistory(demo);
    expect(rebuilt.ok).toBe(true);

    // Add a new BusinessLine "Ropa" with no sales, purchases, or expenses
    const ropaRes = upsertBusinessLine(rebuilt.state, {
      nombre: 'Ropa',
      color: '#EC4899',
      cuentaInventarioId: 'ACC-1103',
      activo: true,
    });
    expect(ropaRes.ok).toBe(true);
    const ropaLine = ropaRes.state.businessLines!.find((b) => b.nombre === 'Ropa')!;

    // Simulate legacy journal entries stripped of categoriaId (before user clicks Reconstruir)
    const legacyEntries = (ropaRes.state.journalEntries || []).map((e) => ({
      ...e,
      lineas: e.lineas.map((l) => ({ ...l, categoriaId: undefined })),
    }));
    const enriched = enrichEntriesWithBusinessLines(ropaRes.state, legacyEntries);

    const ropaPnl = computeIncomeStatement(
      ropaRes.state.accountingAccounts || [],
      enriched,
      undefined,
      undefined,
      new Set([ropaLine.id])
    );
    expect(ropaPnl.totalIngresos).toBe(0);
    expect(ropaPnl.costoVentas).toBe(0);
    expect(ropaPnl.totalGastos).toBe(0);
    expect(ropaPnl.utilidadNeta).toBe(0);
  });
});
