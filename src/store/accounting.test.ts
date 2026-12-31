import { describe, expect, it } from 'vitest';
import { createPaletasDemoState } from '../data/demoPreset';
import {
  computeBalanceSheet,
  computeIncomeStatement,
  computeTrialBalance,
  ensureAccountingAccounts,
  rebuildAllJournalEntries,
} from './accounting';
import { rebuildAccountingHistory, registerManualJournalEntry, registerSale } from './engine';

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
});
