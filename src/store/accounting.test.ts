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
  registerManualJournalEntry,
  registerManualPayable,
  registerManualReceivable,
  registerSale,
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
});
