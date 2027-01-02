import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  FileSpreadsheet,
  Plus,
  RefreshCw,
  Scale,
  Search,
  Trash2,
} from 'lucide-react';
import { Modal } from '../components/ui/Modal';
import {
  computeBalanceSheet,
  computeIncomeStatement,
  computeTrialBalance,
  ensureAccountingAccounts,
  ensureBusinessLines,
  enrichEntriesWithBusinessLines,
} from '../store/accounting';
import {
  deleteManualJournalEntry,
  rebuildAccountingHistory,
  reconcileCashBalanceWithAccounting,
  registerManualJournalEntry,
} from '../store/engine';
import type { ActionResult } from '../store/engine';
import { isCreditCardAccountType, type AppState, type JournalEntry, type JournalOriginType } from '../types/domain';
import { formatDateTimeNI, formatMoney, round2 } from '../utils/formatters';

interface Props {
  state: AppState;
  applyAction: (fn: (prev: AppState) => ActionResult, msg?: string) => boolean;
}

type AccountingTab = 'diario' | 'mayor' | 'balanza' | 'estados';

export const AccountingModule: React.FC<Props> = ({ state, applyAction }) => {
  const [subTab, setSubTab] = useState<AccountingTab>('estados');
  const [monthFilter, setMonthFilter] = useState<string>('');
  const [search, setSearch] = useState('');
  const [originFilter, setOriginFilter] = useState<string>('ALL');
  const [businessLineId, setBusinessLineId] = useState<string>('ALL');
  const [selectedAccountId, setSelectedAccountId] = useState<string>('ACC-4102');
  const [viewingEntry, setViewingEntry] = useState<JournalEntry | null>(null);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [expandedExpenseIds, setExpandedExpenseIds] = useState<Record<string, boolean>>({});

  const [manualFecha, setManualFecha] = useState(() => new Date().toISOString().slice(0, 16));
  const [manualDesc, setManualDesc] = useState('');
  const [manualLines, setManualLines] = useState<
    Array<{ cuentaContableId: string; debeNIO: number; haberNIO: number; nota: string }>
  >([
    { cuentaContableId: 'ACC-1101', debeNIO: 0, haberNIO: 0, nota: '' },
    { cuentaContableId: 'ACC-3101', debeNIO: 0, haberNIO: 0, nota: '' },
  ]);

  const { monedaBaseReportes: cur, tasaCambio: rate } = state.config;
  const currentMonth = new Date().toISOString().slice(0, 7);
  const accounts = useMemo(() => ensureAccountingAccounts(state), [state]);
  const entries = state.journalEntries || [];

  const autoRebuiltRef = useRef(false);
  useEffect(() => {
    if (
      !autoRebuiltRef.current &&
      state.journalEntries === undefined &&
      state.config.rolActual !== 'Solo lectura'
    ) {
      autoRebuiltRef.current = true;
      applyAction(
        (prev) => rebuildAccountingHistory(prev),
        'Contabilidad inicializada y reconstruida desde el historial.'
      );
    }
  }, [state.journalEntries, state.config.rolActual, applyAction]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (monthFilter && !e.fecha.startsWith(monthFilter)) return false;
      if (originFilter !== 'ALL' && e.origenTipo !== originFilter) return false;
      if (!q) return true;
      const inHeader =
        e.numero.toLowerCase().includes(q) ||
        e.descripcion.toLowerCase().includes(q) ||
        e.usuario.toLowerCase().includes(q);
      const inLines = e.lineas.some(
        (l) =>
          l.cuentaCodigo.toLowerCase().includes(q) ||
          l.cuentaNombre.toLowerCase().includes(q) ||
          (l.nota || '').toLowerCase().includes(q)
      );
      return inHeader || inLines;
    });
  }, [entries, monthFilter, originFilter, search]);

  const trialBalance = useMemo(
    () => computeTrialBalance(accounts, entries, monthFilter || undefined),
    [accounts, entries, monthFilter]
  );

  const cashReconciliation = useMemo(() => {
    const safeRate = rate > 0 ? rate : 36.62;
    const liquidezNIO = round2(
      state.accounts
        .filter((a) => a.activo && !isCreditCardAccountType(a.tipo))
        .reduce((acc, a) => acc + (a.moneda === 'NIO' ? a.saldoActual : a.saldoActual * safeRate), 0)
    );
    let saldo1101 = 0;
    for (const e of entries) {
      for (const l of e.lineas) {
        if (l.cuentaCodigo === '1101') {
          saldo1101 = round2(saldo1101 + l.debeNIO - l.haberNIO);
        }
      }
    }
    const diff = round2(liquidezNIO - saldo1101);
    return { liquidezNIO, saldo1101, diff };
  }, [state.accounts, entries, rate]);

  const businessLines = useMemo(() => ensureBusinessLines(state), [state]);

  const selectedBusinessLine = useMemo(
    () => businessLines.find((b) => b.id === businessLineId) || null,
    [businessLines, businessLineId]
  );

  const matchingCategoryIds = useMemo(() => {
    if (!selectedBusinessLine) return undefined;
    const ids = new Set<string>([selectedBusinessLine.id]);
    for (const c of state.categories) {
      if ((c.lineaNegocioId || c.categoriaPadreId || c.id) === selectedBusinessLine.id) {
        ids.add(c.id);
      }
    }
    return ids;
  }, [selectedBusinessLine, state.categories]);

  const enrichedEntries = useMemo(
    () => enrichEntriesWithBusinessLines(state, entries),
    [state, entries]
  );

  const incomeStatement = useMemo(
    () =>
      computeIncomeStatement(
        accounts,
        enrichedEntries,
        monthFilter || undefined,
        undefined,
        matchingCategoryIds
      ),
    [accounts, enrichedEntries, monthFilter, matchingCategoryIds]
  );

  const expenseBreakdownByAccount = useMemo(() => {
    const expenseAccountIds = new Set(incomeStatement.gastosDetalle.map((r) => r.account.id));
    const cashFlowById = new Map(state.cashFlow.map((cf) => [cf.id, cf]));
    const byAccount = new Map<string, Map<string, { montoNIO: number; count: number }>>();

    for (const entry of enrichedEntries) {
      if (monthFilter && !entry.fecha.startsWith(monthFilter)) continue;
      for (const line of entry.lineas) {
        if (!expenseAccountIds.has(line.cuentaContableId)) continue;
        if (matchingCategoryIds) {
          if (!line.categoriaId || !matchingCategoryIds.has(line.categoriaId)) continue;
        }
        const net = round2(line.debeNIO - line.haberNIO);
        if (net === 0) continue;

        let concepto = '';
        if (entry.origenTipo === 'CashFlow' && entry.origenId) {
          const cf = cashFlowById.get(entry.origenId);
          concepto =
            line.nota?.trim() ||
            cf?.rubro?.trim() ||
            cf?.descripcion?.trim() ||
            'Movimiento de Caja';
        } else if (entry.origenTipo === 'Ajuste_Inventario') {
          concepto = line.nota?.trim() || 'Mermas y Ajustes de Inventario';
        } else {
          concepto = line.nota?.trim() || entry.descripcion?.trim() || entry.origenTipo;
        }

        let accMap = byAccount.get(line.cuentaContableId);
        if (!accMap) {
          accMap = new Map();
          byAccount.set(line.cuentaContableId, accMap);
        }
        const prev = accMap.get(concepto) || { montoNIO: 0, count: 0 };
        accMap.set(concepto, {
          montoNIO: round2(prev.montoNIO + net),
          count: prev.count + 1,
        });
      }
    }

    const result: Record<string, Array<{ concepto: string; montoNIO: number; count: number }>> = {};
    for (const [accId, accMap] of byAccount.entries()) {
      result[accId] = Array.from(accMap.entries())
        .map(([concepto, data]) => ({ concepto, montoNIO: data.montoNIO, count: data.count }))
        .filter((item) => item.montoNIO !== 0)
        .sort((a, b) => Math.abs(b.montoNIO) - Math.abs(a.montoNIO));
    }
    return result;
  }, [incomeStatement.gastosDetalle, state.cashFlow, enrichedEntries, monthFilter, matchingCategoryIds]);

  const balanceSheet = useMemo(
    () =>
      computeBalanceSheet(
        accounts,
        enrichedEntries,
        monthFilter || undefined
      ),
    [accounts, enrichedEntries, monthFilter]
  );

  const lineBalanceSummary = useMemo(() => {
    if (!selectedBusinessLine || !matchingCategoryIds) return null;

    const upToEntries = monthFilter
      ? enrichedEntries.filter((e) => e.fecha.slice(0, 7) <= monthFilter)
      : enrichedEntries;
    const tb = computeTrialBalance(accounts, upToEntries, undefined, {
      categoryId: matchingCategoryIds,
    });
    const inventarioNIO = round2(
      tb.rows
        .filter(
          (r) =>
            r.account.tipo === 'Activo' &&
            r.account.codigo.startsWith('110') &&
            r.account.codigo !== '1101' &&
            r.account.codigo !== '1102'
        )
        .reduce((sum, r) => sum + r.saldoNeto, 0)
    );

    const salesById = new Map(state.sales.map((s) => [s.id, s]));
    const cxcNIO = round2(
      state.receivables.reduce((sum, rec) => {
        if (rec.saldoPendienteNIO <= 0) return sum;
        const sale = rec.ventaId ? salesById.get(rec.ventaId) : undefined;
        if (!sale || !sale.lineas.length) return sum;
        const totalSaleSubtotals = sale.lineas.reduce((s, l) => s + l.subtotalNIO, 0);
        if (totalSaleSubtotals <= 0) return sum;
        const lineSubtotal = sale.lineas
          .filter((l) => matchingCategoryIds.has(l.categoriaId))
          .reduce((s, l) => s + l.subtotalNIO, 0);
        if (lineSubtotal <= 0) return sum;
        return sum + rec.saldoPendienteNIO * (lineSubtotal / totalSaleSubtotals);
      }, 0)
    );

    const purchasesById = new Map(state.purchases.map((p) => [p.id, p]));
    const cxpNIO = round2(
      state.payables.reduce((sum, pay) => {
        if (pay.saldoPendienteNIO <= 0) return sum;
        const purchase = pay.compraId ? purchasesById.get(pay.compraId) : undefined;
        if (!purchase || !purchase.lineas.length) return sum;
        const totalPurchaseSubtotals = purchase.lineas.reduce((s, l) => s + l.subtotalNIO, 0);
        if (totalPurchaseSubtotals <= 0) return sum;
        const lineSubtotal = purchase.lineas
          .filter((l) => matchingCategoryIds.has(l.categoriaId))
          .reduce((s, l) => s + l.subtotalNIO, 0);
        if (lineSubtotal <= 0) return sum;
        return sum + pay.saldoPendienteNIO * (lineSubtotal / totalPurchaseSubtotals);
      }, 0)
    );

    return { inventarioNIO, cxcNIO, cxpNIO };
  }, [
    selectedBusinessLine,
    matchingCategoryIds,
    monthFilter,
    enrichedEntries,
    accounts,
    state.receivables,
    state.sales,
    state.payables,
    state.purchases,
  ]);

  // Libro Mayor for selectedAccountId
  const ledgerData = useMemo(() => {
    const acc = accounts.find((a) => a.id === selectedAccountId) || accounts[0];
    if (!acc) return { acc: null, rows: [], totalDebe: 0, totalHaber: 0, saldoFinal: 0 };

    const periodEntries = entries
      .filter((e) => !monthFilter || e.fecha.startsWith(monthFilter))
      .slice()
      .sort((a, b) => a.fecha.localeCompare(b.fecha));

    let running = 0;
    let totalDebe = 0;
    let totalHaber = 0;
    const rows: Array<{
      entryId: string;
      numero: string;
      fecha: string;
      descripcion: string;
      origenTipo: JournalOriginType;
      nota?: string;
      debeNIO: number;
      haberNIO: number;
      saldoNIO: number;
    }> = [];

    for (const e of periodEntries) {
      for (const l of e.lineas) {
        if (l.cuentaContableId !== acc.id) continue;
        totalDebe = round2(totalDebe + l.debeNIO);
        totalHaber = round2(totalHaber + l.haberNIO);
        const delta =
          acc.naturaleza === 'Deudora' ? l.debeNIO - l.haberNIO : l.haberNIO - l.debeNIO;
        running = round2(running + delta);
        rows.push({
          entryId: e.id,
          numero: e.numero,
          fecha: e.fecha,
          descripcion: e.descripcion,
          origenTipo: e.origenTipo,
          nota: l.nota,
          debeNIO: l.debeNIO,
          haberNIO: l.haberNIO,
          saldoNIO: running,
        });
      }
    }

    return { acc, rows, totalDebe, totalHaber, saldoFinal: running };
  }, [accounts, entries, selectedAccountId, monthFilter]);

  const handleExportCSV = () => {
    const csvRows = [
      ['Asiento', 'Fecha', 'Origen', 'Descripcion', 'Cuenta Codigo', 'Cuenta Nombre', 'Debe (C$)', 'Haber (C$)', 'Nota'],
    ];
    for (const e of filteredEntries) {
      for (const l of e.lineas) {
        csvRows.push([
          e.numero,
          e.fecha,
          e.origenTipo,
          `"${e.descripcion.replace(/"/g, '""')}"`,
          l.cuentaCodigo,
          `"${l.cuentaNombre.replace(/"/g, '""')}"`,
          l.debeNIO.toFixed(2),
          l.haberNIO.toFixed(2),
          `"${(l.nota || '').replace(/"/g, '""')}"`,
        ]);
      }
    }
    const blob = new Blob([csvRows.map((r) => r.join(',')).join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `contabilidad-rhema-${monthFilter || 'todo'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const manualDebe = round2(manualLines.reduce((acc, l) => acc + (Number(l.debeNIO) || 0), 0));
  const manualHaber = round2(manualLines.reduce((acc, l) => acc + (Number(l.haberNIO) || 0), 0));
  const manualBalanced = manualDebe > 0 && Math.abs(manualDebe - manualHaber) <= 0.01;

  const handleSaveManual = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = applyAction(
      (prev) =>
        registerManualJournalEntry(prev, {
          fecha: new Date(manualFecha).toISOString(),
          descripcion: manualDesc,
          lineas: manualLines,
        }),
      'Asiento contable manual registrado.'
    );
    if (ok) {
      setManualModalOpen(false);
      setManualDesc('');
      setManualLines([
        { cuentaContableId: 'ACC-1101', debeNIO: 0, haberNIO: 0, nota: '' },
        { cuentaContableId: 'ACC-3101', debeNIO: 0, haberNIO: 0, nota: '' },
      ]);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-[#1E3A8A]" /> Contabilidad Integrada (Partida Doble)
          </h2>
          <p className="text-xs text-slate-500">
            Libro Diario, Libro Mayor, Balanza y Estados Financieros ligados en tiempo real
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 text-xs">
            <button
              type="button"
              onClick={() => setMonthFilter('')}
              className={`rounded-md px-2.5 py-1 font-medium ${
                !monthFilter ? 'bg-[#1E3A8A] text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              Todo
            </button>
            <button
              type="button"
              onClick={() => setMonthFilter(currentMonth)}
              className={`rounded-md px-2.5 py-1 font-medium ${
                monthFilter === currentMonth
                  ? 'bg-[#1E3A8A] text-white'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              Este mes
            </button>
            <input
              type="month"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="rounded-md border border-slate-200 px-2 py-0.5 text-xs text-slate-700"
              title="Filtrar por mes"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              if (
                window.confirm(
                  '¿Reconstruir todos los asientos automáticos desde el historial de ventas, compras, abonos, caja y ajustes? Se conservarán tus asientos manuales.'
                )
              ) {
                applyAction(
                  (prev) => rebuildAccountingHistory(prev),
                  'Asientos contables reconstruidos desde todo el historial.'
                );
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#1E3A8A]" /> Reconstruir Historial
          </button>

          <button
            type="button"
            onClick={handleExportCSV}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" /> CSV
          </button>

          <button
            type="button"
            onClick={() => setManualModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0F172A]"
          >
            <Plus className="h-3.5 w-3.5" /> Asiento Manual
          </button>
        </div>
      </div>

      {/* Cash Reconciliation Status Banner */}
      {Math.abs(cashReconciliation.diff) > 0.05 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-2.5 text-xs">
          <div className="text-amber-900">
            <span className="font-semibold">Diferencia entre Liquidez Dashboard y Cuenta 1101:</span>{' '}
            Dashboard: <strong>{formatMoney(cashReconciliation.liquidezNIO, cur, rate)}</strong> ·
            Contabilidad 1101: <strong>{formatMoney(cashReconciliation.saldo1101, cur, rate)}</strong>{' '}
            · Diferencia: <strong>{formatMoney(cashReconciliation.diff, cur, rate)}</strong>
          </div>
          <button
            type="button"
            onClick={() =>
              applyAction(
                (prev) => reconcileCashBalanceWithAccounting(prev),
                'Cuenta 1101 cuadrada con la Liquidez de Caja/Bancos.'
              )
            }
            className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700"
          >
            Cuadrar 1101 ahora
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-2 text-[11px] text-emerald-800">
          <span>
            <strong>Caja Cuadrada ✓</strong> · Liquidez Dashboard = Cuenta 1101 ({formatMoney(cashReconciliation.liquidezNIO, cur, rate)})
          </span>
        </div>
      )}

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2 text-xs">
        {[
          { id: 'diario', label: `Libro Diario (${filteredEntries.length})`, icon: BookOpen },
          { id: 'mayor', label: 'Libro Mayor (Auxiliar)', icon: Search },
          { id: 'balanza', label: 'Balanza de Comprobación', icon: Scale },
          { id: 'estados', label: 'Estados Financieros (P&L / Balance)', icon: FileSpreadsheet },
        ].map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as AccountingTab)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition-colors ${
                active
                  ? 'bg-[#1E3A8A] text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: LIBRO DIARIO */}
      {subTab === 'diario' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-12 text-xs">
            <div className="relative sm:col-span-8">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por No. asiento, descripción, cuenta o nota..."
                className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 focus:border-[#1E3A8A] focus:outline-none"
              />
            </div>
            <select
              value={originFilter}
              onChange={(e) => setOriginFilter(e.target.value)}
              className="sm:col-span-4 rounded-lg border border-slate-200 px-3 py-2 bg-white"
            >
              <option value="ALL">Todos los orígenes</option>
              <option value="Venta">Ventas</option>
              <option value="Compra">Compras</option>
              <option value="Pago_CxC">Abonos CxC</option>
              <option value="Pago_CxP">Pagos CxP</option>
              <option value="CashFlow">Caja / Gastos / Transferencias</option>
              <option value="Ajuste_Inventario">Ajustes de Inventario</option>
              <option value="Manual">Asientos Manuales</option>
            </select>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">Asiento</th>
                    <th className="py-3 px-4">Fecha</th>
                    <th className="py-3 px-4">Origen</th>
                    <th className="py-3 px-4">Descripción</th>
                    <th className="py-3 px-4 text-right">Debe</th>
                    <th className="py-3 px-4 text-right">Haber</th>
                    <th className="py-3 px-4 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredEntries.map((entry) => (
                    <tr
                      key={entry.id}
                      onClick={() => setViewingEntry(entry)}
                      className="cursor-pointer hover:bg-blue-50/40 transition-colors"
                    >
                      <td className="py-2.5 px-4 font-mono font-semibold text-slate-800">
                        {entry.numero}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">{formatDateTimeNI(entry.fecha)}</td>
                      <td className="py-2.5 px-4">
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                          {entry.origenTipo}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 font-medium">{entry.descripcion}</td>
                      <td className="py-2.5 px-4 text-right font-semibold text-slate-900">
                        {formatMoney(entry.totalDebeNIO, cur, rate)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-semibold text-slate-900">
                        {formatMoney(entry.totalHaberNIO, cur, rate)}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setViewingEntry(entry);
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <Eye className="h-3 w-3" /> Ver
                          </button>
                          {entry.origenTipo === 'Manual' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (window.confirm(`¿Eliminar asiento manual ${entry.numero}?`)) {
                                  applyAction(
                                    (prev) => deleteManualJournalEntry(prev, entry.id),
                                    'Asiento manual eliminado.'
                                  );
                                }
                              }}
                              className="rounded-md p-1.5 text-rose-500 hover:bg-rose-50"
                              title="Eliminar asiento manual"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filteredEntries.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        No hay asientos contables en este filtro.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: LIBRO MAYOR */}
      {subTab === 'mayor' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 min-w-0 sm:min-w-[280px] flex-1">
              <label className="font-semibold text-slate-700 whitespace-nowrap">Cuenta:</label>
              <select
                value={selectedAccountId}
                onChange={(e) => setSelectedAccountId(e.target.value)}
                className="flex-1 rounded-lg border border-slate-200 px-3 py-2 bg-white font-medium text-slate-800"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.codigo} — {a.nombre} ({a.tipo})
                  </option>
                ))}
              </select>
            </div>
            {ledgerData.acc && (
              <div className="flex flex-wrap items-center gap-4">
                <span>
                  Debe: <strong className="text-slate-900">{formatMoney(ledgerData.totalDebe, cur, rate)}</strong>
                </span>
                <span>
                  Haber: <strong className="text-slate-900">{formatMoney(ledgerData.totalHaber, cur, rate)}</strong>
                </span>
                <span className="rounded-lg bg-blue-50 px-3 py-1.5 text-[#1E3A8A]">
                  Saldo ({ledgerData.acc.naturaleza}):{' '}
                  <strong>{formatMoney(ledgerData.saldoFinal, cur, rate)}</strong>
                </span>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">Asiento</th>
                    <th className="py-3 px-4">Fecha</th>
                    <th className="py-3 px-4">Descripción / Nota</th>
                    <th className="py-3 px-4 text-right">Debe</th>
                    <th className="py-3 px-4 text-right">Haber</th>
                    <th className="py-3 px-4 text-right">Saldo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ledgerData.rows.map((r, i) => (
                    <tr key={`${r.entryId}-${i}`} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono font-semibold text-slate-800">{r.numero}</td>
                      <td className="py-2.5 px-4 text-slate-600">{formatDateTimeNI(r.fecha)}</td>
                      <td className="py-2.5 px-4 text-slate-700">
                        <span className="font-medium">{r.descripcion}</span>
                        {r.nota && <span className="block text-[10px] text-slate-500">{r.nota}</span>}
                      </td>
                      <td className="py-2.5 px-4 text-right font-medium text-slate-800">
                        {r.debeNIO > 0 ? formatMoney(r.debeNIO, cur, rate) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-medium text-slate-800">
                        {r.haberNIO > 0 ? formatMoney(r.haberNIO, cur, rate) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-bold text-[#1E3A8A]">
                        {formatMoney(r.saldoNIO, cur, rate)}
                      </td>
                    </tr>
                  ))}
                  {ledgerData.rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        Esta cuenta no tiene movimientos en el periodo seleccionado.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: BALANZA DE COMPROBACIÓN */}
      {subTab === 'balanza' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Código</th>
                  <th className="py-3 px-4">Cuenta</th>
                  <th className="py-3 px-4">Tipo</th>
                  <th className="py-3 px-4 text-right">Mov. Debe</th>
                  <th className="py-3 px-4 text-right">Mov. Haber</th>
                  <th className="py-3 px-4 text-right">Saldo Deudor</th>
                  <th className="py-3 px-4 text-right">Saldo Acreedor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {trialBalance.rows.map((r) => (
                  <tr
                    key={r.account.id}
                    onClick={() => {
                      setSelectedAccountId(r.account.id);
                      setSubTab('mayor');
                    }}
                    className="cursor-pointer hover:bg-blue-50/40"
                    title="Clic para ver Libro Mayor de esta cuenta"
                  >
                    <td className="py-2.5 px-4 font-mono font-semibold text-slate-700">{r.account.codigo}</td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{r.account.nombre}</td>
                    <td className="py-2.5 px-4 text-slate-500">{r.account.tipo}</td>
                    <td className="py-2.5 px-4 text-right">{formatMoney(r.debeMov, cur, rate)}</td>
                    <td className="py-2.5 px-4 text-right">{formatMoney(r.haberMov, cur, rate)}</td>
                    <td className="py-2.5 px-4 text-right font-semibold text-slate-800">
                      {r.saldoDeudor > 0 ? formatMoney(r.saldoDeudor, cur, rate) : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-semibold text-slate-800">
                      {r.saldoAcreedor > 0 ? formatMoney(r.saldoAcreedor, cur, rate) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 bg-slate-50 font-bold text-slate-900">
                  <td colSpan={3} className="py-3 px-4 text-right">
                    TOTALES ({Math.abs(trialBalance.totalDebe - trialBalance.totalHaber) <= 0.05 ? 'Cuadrado ✓' : 'Descuadre'})
                  </td>
                  <td className="py-3 px-4 text-right">{formatMoney(trialBalance.totalDebe, cur, rate)}</td>
                  <td className="py-3 px-4 text-right">{formatMoney(trialBalance.totalHaber, cur, rate)}</td>
                  <td className="py-3 px-4 text-right text-[#1E3A8A]">
                    {formatMoney(trialBalance.totalSaldoDeudor, cur, rate)}
                  </td>
                  <td className="py-3 px-4 text-right text-[#1E3A8A]">
                    {formatMoney(trialBalance.totalSaldoAcreedor, cur, rate)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: ESTADOS FINANCIEROS */}
      {subTab === 'estados' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-700">Vista de Estados Financieros:</span>
              <select
                value={businessLineId}
                onChange={(e) => setBusinessLineId(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-800"
              >
                <option value="ALL">Consolidado (Todo el Negocio)</option>
                {businessLines.map((b) => (
                  <option key={b.id} value={b.id}>
                    Línea: {b.nombre}
                  </option>
                ))}
              </select>
            </div>
            {selectedBusinessLine && (
              <span className="text-[11px] text-[#1E3A8A] font-medium">
                Mostrando cuentas asignadas a {selectedBusinessLine.nombre}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Estado de Resultados */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
              <div className="border-b border-slate-200 pb-2.5">
                <h3 className="text-sm font-bold text-slate-900">
                  Estado de Resultados (P&amp;L)
                  {selectedBusinessLine ? ` · ${selectedBusinessLine.nombre}` : ' · Consolidado'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {monthFilter ? `Periodo: ${monthFilter}` : 'Acumulado histórico completo'}
                </p>
              </div>
              <div className="space-y-1.5">
                {incomeStatement.ingresosDetalle.length === 0 ? (
                  <p className="text-slate-400 italic py-1">Sin ingresos registrados en este filtro</p>
                ) : (
                  incomeStatement.ingresosDetalle.map((r) => (
                    <div key={r.account.id} className="flex justify-between py-1">
                      <span
                        className={
                          r.account.codigo === '4102'
                            ? 'text-blue-700 font-medium'
                            : 'text-slate-600'
                        }
                      >
                        {r.account.codigo} · {r.account.nombre}
                      </span>
                      <span
                        className={`font-semibold ${
                          r.account.codigo === '4102' ? 'text-blue-700' : ''
                        }`}
                      >
                        {formatMoney(r.saldoNeto, cur, rate)}
                      </span>
                    </div>
                  ))
                )}
                <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold text-slate-900">
                  <span>Total Ingresos</span>
                  <span>{formatMoney(incomeStatement.totalIngresos, cur, rate)}</span>
                </div>

                {incomeStatement.costosDetalle.length === 0 ? (
                  <div className="flex justify-between py-1 text-rose-700">
                    <span>(-) Costo de Ventas (CPP)</span>
                    <span className="font-semibold">-{formatMoney(0, cur, rate)}</span>
                  </div>
                ) : (
                  incomeStatement.costosDetalle.map((r) => (
                    <div key={r.account.id} className="flex justify-between py-1 text-rose-700">
                      <span>(-) {r.account.codigo} · {r.account.nombre}</span>
                      <span className="font-semibold">-{formatMoney(r.saldoNeto, cur, rate)}</span>
                    </div>
                  ))
                )}
                <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold text-slate-900">
                  <span>Utilidad Bruta</span>
                  <span>{formatMoney(incomeStatement.utilidadBruta, cur, rate)}</span>
                </div>

                {incomeStatement.gastosDetalle.map((r) => {
                  const isExpanded = Boolean(expandedExpenseIds[r.account.id]);
                  const breakdown = expenseBreakdownByAccount[r.account.id] || [];
                  return (
                    <div key={r.account.id} className="space-y-1">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedExpenseIds((prev) => ({
                            ...prev,
                            [r.account.id]: !prev[r.account.id],
                          }))
                        }
                        className="w-full flex items-center justify-between py-1 px-1 -mx-1 rounded text-rose-700 hover:bg-rose-50/70 transition-colors text-left cursor-pointer"
                        title="Tocar para ver integración por concepto de egreso"
                      >
                        <span className="flex items-center gap-1 font-medium">
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                          )}
                          <span>
                            (-) {r.account.codigo} · {r.account.nombre}
                          </span>
                        </span>
                        <span className="font-semibold">-{formatMoney(r.saldoNeto, cur, rate)}</span>
                      </button>

                      {isExpanded && (
                        <div className="ml-4 pl-2.5 border-l-2 border-rose-200 space-y-1 pb-1">
                          {breakdown.length === 0 ? (
                            <div className="text-[11px] text-slate-400 italic py-0.5">
                              Sin conceptos detallados para este filtro.
                            </div>
                          ) : (
                            breakdown.map((item) => {
                              const pct =
                                r.saldoNeto > 0
                                  ? Math.round((item.montoNIO / r.saldoNeto) * 100)
                                  : 0;
                              return (
                                <div
                                  key={item.concepto}
                                  className="flex items-center justify-between text-[11px] text-slate-600"
                                >
                                  <span className="truncate pr-2">
                                    {item.concepto}{' '}
                                    <span className="text-slate-400">({item.count})</span>
                                  </span>
                                  <span className="font-mono text-rose-700 shrink-0">
                                    -{formatMoney(item.montoNIO, cur, rate)}
                                    {r.saldoNeto > 0 ? (
                                      <span className="text-slate-400 ml-1">({pct}%)</span>
                                    ) : null}
                                  </span>
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
                <div className="flex justify-between border-t-2 border-slate-300 pt-2 text-sm font-bold">
                  <span>
                    {selectedBusinessLine ? 'Resultado de la Línea' : 'Utilidad Neta del Periodo'}
                  </span>
                  <span
                    className={
                      incomeStatement.utilidadNeta >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }
                  >
                    {formatMoney(incomeStatement.utilidadNeta, cur, rate)}
                  </span>
                </div>
              </div>
            </div>

            {/* Balance General */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
              <div className="border-b border-slate-200 pb-2.5">
                <h3 className="text-sm font-bold text-slate-900">
                  Balance General · Consolidado del Negocio
                </h3>
                <p className="text-[11px] text-slate-500">
                  {monthFilter ? `Acumulado hasta cierre de ${monthFilter}` : 'Saldos acumulados actuales'}
                  {selectedBusinessLine
                    ? ' · Siempre cuadrado porque Caja, Bancos, Tarjetas y Capital son cuentas compartidas'
                    : ''}
                </p>
              </div>

              {selectedBusinessLine && lineBalanceSummary && (
                <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3 space-y-2">
                  <div className="text-[11px] font-semibold text-sky-900">
                    Saldos propios de la línea · {selectedBusinessLine.nombre}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="rounded-md bg-white/80 border border-sky-100 px-2.5 py-1.5">
                      <div className="text-[10px] text-slate-500">Inventario ({selectedBusinessLine.nombre})</div>
                      <div className="font-mono font-bold text-slate-900">
                        {formatMoney(lineBalanceSummary.inventarioNIO, cur, rate)}
                      </div>
                    </div>
                    <div className="rounded-md bg-white/80 border border-sky-100 px-2.5 py-1.5">
                      <div className="text-[10px] text-slate-500">CxC de la Línea</div>
                      <div className="font-mono font-bold text-emerald-700">
                        {formatMoney(lineBalanceSummary.cxcNIO, cur, rate)}
                      </div>
                    </div>
                    <div className="rounded-md bg-white/80 border border-sky-100 px-2.5 py-1.5">
                      <div className="text-[10px] text-slate-500">CxP de la Línea</div>
                      <div className="font-mono font-bold text-rose-700">
                        {formatMoney(lineBalanceSummary.cxpNIO, cur, rate)}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            <div className="space-y-3">
              <div>
                <h4 className="font-bold text-slate-800 uppercase text-[11px] mb-1">Activos</h4>
                {balanceSheet.activos.map((r) => (
                  <div key={r.account.id} className="flex justify-between py-0.5">
                    <span className="text-slate-600">{r.account.codigo} · {r.account.nombre}</span>
                    <span className="font-medium">{formatMoney(r.saldoNeto, cur, rate)}</span>
                  </div>
                ))}
                <div className="flex justify-between border-t border-slate-200 pt-1 font-bold text-slate-900">
                  <span>Total Activos</span>
                  <span>{formatMoney(balanceSheet.totalActivos, cur, rate)}</span>
                </div>
              </div>

              <div>
                <h4 className="font-bold text-slate-800 uppercase text-[11px] mb-1">Pasivos</h4>
                {balanceSheet.pasivos.length === 0 ? (
                  <p className="text-slate-400 italic">Sin pasivos registrados</p>
                ) : (
                  balanceSheet.pasivos.map((r) => (
                    <div key={r.account.id} className="flex justify-between py-0.5">
                      <span className="text-slate-600">{r.account.codigo} · {r.account.nombre}</span>
                      <span className="font-medium">{formatMoney(r.saldoNeto, cur, rate)}</span>
                    </div>
                  ))
                )}
                <div className="flex justify-between border-t border-slate-200 pt-1 font-semibold text-slate-800">
                  <span>Total Pasivos</span>
                  <span>{formatMoney(balanceSheet.totalPasivos, cur, rate)}</span>
                </div>
              </div>

              <div>
                <h4 className="font-bold text-slate-800 uppercase text-[11px] mb-1">Patrimonio</h4>
                {balanceSheet.patrimonio.map((r) => (
                  <div key={r.account.id} className="flex justify-between py-0.5">
                    <span className="text-slate-600">{r.account.codigo} · {r.account.nombre}</span>
                    <span className="font-medium">{formatMoney(r.saldoNeto, cur, rate)}</span>
                  </div>
                ))}
                <div className="flex justify-between py-0.5">
                  <span className="text-slate-600">Resultado del Ejercicio</span>
                  <span className="font-medium">{formatMoney(balanceSheet.utilidadEjercicio, cur, rate)}</span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-1 font-semibold text-slate-800">
                  <span>Total Patrimonio</span>
                  <span>{formatMoney(balanceSheet.totalPatrimonio, cur, rate)}</span>
                </div>
              </div>

              <div className="flex justify-between border-t-2 border-slate-300 pt-2 text-sm font-bold text-[#1E3A8A]">
                <span>Total Pasivo + Patrimonio</span>
                <span>{formatMoney(balanceSheet.totalPasivosYPatrimonio, cur, rate)}</span>
              </div>
            </div>
          </div>
          </div>
        </div>
      )}

      {/* Modal: Ver Detalle de Asiento */}
      <Modal
        open={Boolean(viewingEntry)}
        onClose={() => setViewingEntry(null)}
        title={viewingEntry ? `Asiento ${viewingEntry.numero} · ${viewingEntry.origenTipo}` : 'Asiento'}
        maxWidth="max-w-2xl"
      >
        {viewingEntry && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div>
                <span className="text-[10px] uppercase text-slate-500">Fecha</span>
                <p className="font-semibold text-slate-800">{formatDateTimeNI(viewingEntry.fecha)}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-500">Usuario</span>
                <p className="font-semibold text-slate-800">{viewingEntry.usuario}</p>
              </div>
              <div className="col-span-2">
                <span className="text-[10px] uppercase text-slate-500">Descripción</span>
                <p className="font-medium text-slate-800">{viewingEntry.descripcion}</p>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="py-2 px-3">Código</th>
                    <th className="py-2 px-3">Cuenta</th>
                    <th className="py-2 px-3 text-right">Debe</th>
                    <th className="py-2 px-3 text-right">Haber</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {viewingEntry.lineas.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2 px-3 font-mono font-semibold text-slate-700">{l.cuentaCodigo}</td>
                      <td className="py-2 px-3">
                        <span className="font-medium text-slate-800">{l.cuentaNombre}</span>
                        {l.nota && <span className="block text-[10px] text-slate-500">{l.nota}</span>}
                      </td>
                      <td className="py-2 px-3 text-right font-semibold">
                        {l.debeNIO > 0 ? formatMoney(l.debeNIO, cur, rate) : '—'}
                      </td>
                      <td className="py-2 px-3 text-right font-semibold">
                        {l.haberNIO > 0 ? formatMoney(l.haberNIO, cur, rate) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50 font-bold">
                    <td colSpan={2} className="py-2 px-3 text-right">Totales:</td>
                    <td className="py-2 px-3 text-right">{formatMoney(viewingEntry.totalDebeNIO, cur, rate)}</td>
                    <td className="py-2 px-3 text-right">{formatMoney(viewingEntry.totalHaberNIO, cur, rate)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Nuevo Asiento Manual */}
      <Modal
        open={manualModalOpen}
        onClose={() => setManualModalOpen(false)}
        title="Registrar Asiento Contable Manual"
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleSaveManual} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Fecha</label>
              <input
                type="datetime-local"
                required
                value={manualFecha}
                onChange={(e) => setManualFecha(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Descripción / Concepto</label>
              <input
                type="text"
                required
                value={manualDesc}
                onChange={(e) => setManualDesc(e.target.value)}
                placeholder="Ej. Aporte de capital inicial, ajuste contable..."
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-800">Líneas del Asiento (en C$)</span>
              <button
                type="button"
                onClick={() =>
                  setManualLines((prev) => [
                    ...prev,
                    { cuentaContableId: accounts[0]?.id || 'ACC-1101', debeNIO: 0, haberNIO: 0, nota: '' },
                  ])
                }
                className="text-[11px] font-semibold text-[#1E3A8A] hover:underline"
              >
                + Agregar línea
              </button>
            </div>
            {manualLines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <select
                  value={line.cuentaContableId}
                  onChange={(e) =>
                    setManualLines((prev) =>
                      prev.map((l, i) => (i === idx ? { ...l, cuentaContableId: e.target.value } : l))
                    )
                  }
                  className="col-span-5 rounded-lg border border-slate-200 px-2 py-1.5 bg-white"
                >
                  {accounts.filter((a) => a.activo).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.codigo} · {a.nombre}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  placeholder="Debe C$"
                  value={line.debeNIO || ''}
                  onChange={(e) =>
                    setManualLines((prev) =>
                      prev.map((l, i) =>
                        i === idx ? { ...l, debeNIO: Number(e.target.value) || 0, haberNIO: 0 } : l
                      )
                    )
                  }
                  className="col-span-2 rounded-lg border border-slate-200 px-2 py-1.5 text-right"
                />
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  placeholder="Haber C$"
                  value={line.haberNIO || ''}
                  onChange={(e) =>
                    setManualLines((prev) =>
                      prev.map((l, i) =>
                        i === idx ? { ...l, haberNIO: Number(e.target.value) || 0, debeNIO: 0 } : l
                      )
                    )
                  }
                  className="col-span-2 rounded-lg border border-slate-200 px-2 py-1.5 text-right"
                />
                <input
                  type="text"
                  placeholder="Nota"
                  value={line.nota}
                  onChange={(e) =>
                    setManualLines((prev) =>
                      prev.map((l, i) => (i === idx ? { ...l, nota: e.target.value } : l))
                    )
                  }
                  className="col-span-2 rounded-lg border border-slate-200 px-2 py-1.5"
                />
                {manualLines.length > 2 && (
                  <button
                    type="button"
                    onClick={() => setManualLines((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-1 text-rose-500 hover:text-rose-700 text-center"
                  >
                    <Trash2 className="h-3.5 w-3.5 inline" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 border border-slate-200">
            <span>
              Debe: <strong>C$ {manualDebe.toFixed(2)}</strong> · Haber:{' '}
              <strong>C$ {manualHaber.toFixed(2)}</strong>
            </span>
            <span className={manualBalanced ? 'text-emerald-700 font-semibold' : 'text-rose-600 font-semibold'}>
              {manualBalanced ? 'Asiento cuadrado ✓' : `Diferencia: C$ ${Math.abs(manualDebe - manualHaber).toFixed(2)}`}
            </span>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setManualModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!manualBalanced}
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white disabled:opacity-50"
            >
              Guardar Asiento
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
