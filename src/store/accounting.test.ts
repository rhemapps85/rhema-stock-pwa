import { describe, expect, it } from 'vitest';
import { createPaletasDemoState } from '../data/demoPreset';
import {
  computeBalanceSheet,
  computeIncomeStatement,
  computeTrialBalance,
  ensureAccountingAccounts,
  rebuildAllJournalEntries,
} from './accounting';
import {
  deleteManualPayable,
  rebuildAccountingHistory,
  registerAccountTransfer,
  registerManualJournalEntry,
  registerManualPayable,
  registerManualReceivable,
  registerSale,
  upsertAccount,
} from './engine';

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

  it('routes purchases, sales, and COGS to category-specific business line accounts and supports filtered P&L', () => {
    const demo = createPaletasDemoState();
    const amazonCat = {
      ...demo.categories[0],
      id: 'CAT-AMZ',
      nombre: 'Artículos Amazon',
      prefijoSku: 'AMZ',
      cuentaIngresoId: 'ACC-4103',
      cuentaCostoId: 'ACC-5102',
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
    expect(entry?.lineas.find((l) => l.cuentaCodigo === '4103')?.haberNIO).toBe(900);
    expect(entry?.lineas.find((l) => l.cuentaCodigo === '5102')?.debeNIO).toBe(400);
    expect(entry?.lineas.find((l) => l.cuentaCodigo === '1104')?.haberNIO).toBe(400);

    const accounts = ensureAccountingAccounts(saleRes.state);
    const lineFilter = new Set(['ACC-4103', 'ACC-5102', 'ACC-1104']);
    const linePnl = computeIncomeStatement(accounts, saleRes.state.journalEntries || [], undefined, lineFilter);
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
});
