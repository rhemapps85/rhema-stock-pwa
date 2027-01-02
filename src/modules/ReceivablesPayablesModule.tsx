import React, { useMemo, useState } from 'react';
import { DollarSign, Edit2, Eye, Plus, Search, Trash2, X } from 'lucide-react';
import { Modal } from '../components/ui/Modal';
import { SearchableSelect } from '../components/ui/SearchableSelect';
import { ensureAccountingAccounts, getBusinessLineNamesForCategoryIds } from '../store/accounting';
import {
  cancelPayablePayment,
  cancelReceivablePayment,
  deleteManualPayable,
  deleteManualReceivable,
  registerManualPayable,
  registerManualReceivable,
  registerPayablePayment,
  registerReceivablePayment,
  updateManualPayable,
  updateManualReceivable,
} from '../store/engine';
import type { ActionResult } from '../store/engine';
import type { AppState, CurrencyCode, Payable, Receivable } from '../types/domain';
import { isPayableOverdue, isReceivableOverdue } from '../utils/analytics';
import { formatDateNI, formatDateTimeNI, formatMoney, round2 } from '../utils/formatters';

interface Props {
  mode: 'cxc' | 'cxp';
  state: AppState;
  applyAction: (fn: (prev: AppState) => ActionResult, msg?: string) => boolean;
}

export const ReceivablesPayablesModule: React.FC<Props> = ({ mode, state, applyAction }) => {
  const isCxC = mode === 'cxc';
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'UNPAID' | 'OVERDUE' | 'Parcial' | 'Pagada'>('ALL');
  const [selectedCxC, setSelectedCxC] = useState<Receivable | null>(null);
  const [selectedCxP, setSelectedCxP] = useState<Payable | null>(null);
  const [viewingItem, setViewingItem] = useState<Receivable | Payable | null>(null);
  const [cuentaId, setCuentaId] = useState(state.accounts[0]?.id || '');
  const [moneda, setMoneda] = useState<CurrencyCode>('NIO');
  const [tasaCambio, setTasaCambio] = useState<number>(state.config.tasaCambio);
  const [monto, setMonto] = useState(0);
  const [referencia, setReferencia] = useState('');

  // Manual CxC / CxP modal state
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [editingManual, setEditingManual] = useState<Receivable | Payable | null>(null);
  const [manualForm, setManualForm] = useState({
    esSaldoInicial: true,
    party: '',
    concepto: '',
    fechaEmision: new Date().toISOString().slice(0, 10),
    fechaVencimiento: new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10),
    moneda: 'NIO' as CurrencyCode,
    tasaCambio: state.config.tasaCambio,
    montoOriginal: 0,
    cuentaContrapartidaId: 'ACC-3101',
  });

  const { monedaBaseReportes: cur, tasaCambio: rate } = state.config;
  const accountingAccounts = useMemo(() => ensureAccountingAccounts(state), [state]);
  const selectedAccount = state.accounts.find((a) => a.id === cuentaId);
  const usesDifferentCurrency = moneda !== 'NIO' || selectedAccount?.moneda === 'USD';
  const effectiveRate = tasaCambio > 0 ? tasaCambio : rate;

  const contactSuggestions = useMemo(
    () =>
      (state.contacts || [])
        .filter((c) =>
          c.activo &&
          (isCxC ? c.tipo === 'Cliente' || c.tipo === 'Ambos' : c.tipo === 'Proveedor' || c.tipo === 'Ambos')
        )
        .map((c) => c.nombre)
        .sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' })),
    [state.contacts, isCxC]
  );

  const openNewManualModal = () => {
    setEditingManual(null);
    setManualForm({
      esSaldoInicial: true,
      party: '',
      concepto: '',
      fechaEmision: new Date().toISOString().slice(0, 10),
      fechaVencimiento: new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10),
      moneda: 'NIO',
      tasaCambio: state.config.tasaCambio,
      montoOriginal: 0,
      cuentaContrapartidaId: 'ACC-3101',
    });
    setManualModalOpen(true);
  };

  const openEditManualModal = (item: Receivable | Payable) => {
    setEditingManual(item);
    const party = isCxC ? (item as Receivable).cliente : (item as Payable).proveedor;
    setManualForm({
      esSaldoInicial: item.esSaldoInicial ?? true,
      party,
      concepto: item.concepto || (isCxC ? (item as Receivable).ventaNumero : (item as Payable).compraNumero),
      fechaEmision: item.fechaEmision.slice(0, 10),
      fechaVencimiento: item.fechaVencimiento.slice(0, 10),
      moneda: item.monedaOriginal || 'NIO',
      tasaCambio: item.tasaCambio || state.config.tasaCambio,
      montoOriginal: item.montoOriginalMoneda ?? item.montoOriginalNIO,
      cuentaContrapartidaId: item.cuentaContrapartidaId || 'ACC-3101',
    });
    setManualModalOpen(true);
  };

  const handleSaveManual = (e: React.FormEvent) => {
    e.preventDefault();
    const fechaEmisionISO = new Date(`${manualForm.fechaEmision}T12:00:00`).toISOString();
    const fechaVencISO = new Date(`${manualForm.fechaVencimiento}T12:00:00`).toISOString();
    const manualRate = manualForm.tasaCambio > 0 ? manualForm.tasaCambio : rate;

    if (isCxC) {
      const ok = applyAction(
        (prev) =>
          editingManual
            ? updateManualReceivable(prev, editingManual.id, {
                cliente: manualForm.party,
                concepto: manualForm.concepto,
                fechaEmision: fechaEmisionISO,
                fechaVencimiento: fechaVencISO,
                moneda: manualForm.moneda,
                tasaCambio: manualRate,
                montoOriginal: manualForm.montoOriginal,
                esSaldoInicial: manualForm.esSaldoInicial,
                cuentaContrapartidaId: manualForm.cuentaContrapartidaId,
              })
            : registerManualReceivable(prev, {
                cliente: manualForm.party,
                concepto: manualForm.concepto,
                fechaEmision: fechaEmisionISO,
                fechaVencimiento: fechaVencISO,
                moneda: manualForm.moneda,
                tasaCambio: manualRate,
                montoOriginal: manualForm.montoOriginal,
                esSaldoInicial: manualForm.esSaldoInicial,
                cuentaContrapartidaId: manualForm.cuentaContrapartidaId,
              }),
        editingManual
          ? 'Cuenta por cobrar manual actualizada.'
          : 'Cuenta por cobrar manual registrada y contabilizada.'
      );
      if (ok) setManualModalOpen(false);
    } else {
      const ok = applyAction(
        (prev) =>
          editingManual
            ? updateManualPayable(prev, editingManual.id, {
                proveedor: manualForm.party,
                concepto: manualForm.concepto,
                fechaEmision: fechaEmisionISO,
                fechaVencimiento: fechaVencISO,
                moneda: manualForm.moneda,
                tasaCambio: manualRate,
                montoOriginal: manualForm.montoOriginal,
                esSaldoInicial: manualForm.esSaldoInicial,
                cuentaContrapartidaId: manualForm.cuentaContrapartidaId,
              })
            : registerManualPayable(prev, {
                proveedor: manualForm.party,
                concepto: manualForm.concepto,
                fechaEmision: fechaEmisionISO,
                fechaVencimiento: fechaVencISO,
                moneda: manualForm.moneda,
                tasaCambio: manualRate,
                montoOriginal: manualForm.montoOriginal,
                esSaldoInicial: manualForm.esSaldoInicial,
                cuentaContrapartidaId: manualForm.cuentaContrapartidaId,
              }),
        editingManual
          ? 'Cuenta por pagar manual actualizada.'
          : 'Cuenta por pagar manual registrada y contabilizada.'
      );
      if (ok) setManualModalOpen(false);
    }
  };

  const openPaymentModal = (item: Receivable | Payable) => {
    setMoneda('NIO');
    setTasaCambio(state.config.tasaCambio);
    setMonto(item.saldoPendienteNIO);
    setReferencia('');
    if (isCxC) setSelectedCxC(item as Receivable);
    else setSelectedCxP(item as Payable);
  };

  const handlePayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (isCxC && selectedCxC) {
      const ok = applyAction(
        (prev) =>
          registerReceivablePayment(prev, {
            cxcId: selectedCxC.id,
            fecha: new Date().toISOString(),
            cuentaId,
            moneda,
            tasaCambio: effectiveRate,
            montoOriginal: monto,
            referencia,
          }),
        'Abono de cliente registrado y reflejado en caja.'
      );
      if (ok) setSelectedCxC(null);
    } else if (!isCxC && selectedCxP) {
      const ok = applyAction(
        (prev) =>
          registerPayablePayment(prev, {
            cxpId: selectedCxP.id,
            fecha: new Date().toISOString(),
            cuentaId,
            moneda,
            tasaCambio: effectiveRate,
            montoOriginal: monto,
            referencia,
          }),
        'Pago a proveedor registrado y reflejado en caja.'
      );
      if (ok) setSelectedCxP(null);
    }
  };

  const items = isCxC ? state.receivables : state.payables;
  const payments = isCxC ? state.receivablePayments : state.payablePayments;

  const { totalPendienteNIO, totalOriginalNIO, pendingCount, overdueCount, groupedParties } =
    useMemo(() => {
      const groupsMap = new Map<string, Array<Receivable | Payable>>();
      let totPend = 0;
      let totOrig = 0;
      let pendCnt = 0;
      let overCnt = 0;

      for (const item of items) {
        const party = (
          (isCxC ? (item as Receivable).cliente : (item as Payable).proveedor) || 'Sin nombre'
        ).trim();
        const pend = round2(item.saldoPendienteNIO);
        totPend = round2(totPend + pend);
        totOrig = round2(totOrig + round2(item.montoOriginalNIO));
        if (item.estado !== 'Pagada' && pend > 0) pendCnt += 1;
        const overdue = isCxC
          ? isReceivableOverdue(item as Receivable)
          : isPayableOverdue(item as Payable);
        if (overdue) overCnt += 1;

        const list = groupsMap.get(party) || [];
        list.push(item);
        groupsMap.set(party, list);
      }

      const groups = Array.from(groupsMap.entries()).map(([party, list]) => {
        const sortedItems = list.slice().sort((a, b) => {
          const aPaid = a.estado === 'Pagada' || round2(a.saldoPendienteNIO) <= 0 ? 1 : 0;
          const bPaid = b.estado === 'Pagada' || round2(b.saldoPendienteNIO) <= 0 ? 1 : 0;
          if (aPaid !== bPaid) return aPaid - bPaid;
          return (a.fechaVencimiento || a.fechaEmision).localeCompare(
            b.fechaVencimiento || b.fechaEmision
          );
        });
        const subtotalOriginalNIO = round2(
          sortedItems.reduce((acc, i) => acc + round2(i.montoOriginalNIO), 0)
        );
        const subtotalPendienteNIO = round2(
          sortedItems.reduce((acc, i) => acc + round2(i.saldoPendienteNIO), 0)
        );
        const groupPendingCount = sortedItems.filter(
          (i) => i.estado !== 'Pagada' && round2(i.saldoPendienteNIO) > 0
        ).length;
        const groupPaidCount = sortedItems.length - groupPendingCount;

        return {
          party,
          items: sortedItems,
          subtotalOriginalNIO,
          subtotalPendienteNIO,
          pendingCount: groupPendingCount,
          paidCount: groupPaidCount,
        };
      });

      groups.sort((a, b) => {
        const aHasDebt = a.subtotalPendienteNIO > 0 ? 0 : 1;
        const bHasDebt = b.subtotalPendienteNIO > 0 ? 0 : 1;
        if (aHasDebt !== bHasDebt) return aHasDebt - bHasDebt;
        return a.party.localeCompare(b.party, 'es', { sensitivity: 'base' });
      });

      return {
        totalPendienteNIO: totPend,
        totalOriginalNIO: totOrig,
        pendingCount: pendCnt,
        overdueCount: overCnt,
        groupedParties: groups,
      };
    }, [items, isCxC]);

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q && statusFilter === 'ALL') return groupedParties;

    return groupedParties
      .map((g) => {
        const partyMatches = q ? g.party.toLowerCase().includes(q) : false;
        const matchingItems = g.items.filter((item) => {
          const overdue = isCxC
            ? isReceivableOverdue(item as Receivable)
            : isPayableOverdue(item as Payable);
          const pend = round2(item.saldoPendienteNIO);
          if (statusFilter === 'UNPAID' && (item.estado === 'Pagada' || pend <= 0)) return false;
          if (statusFilter === 'OVERDUE' && !overdue) return false;
          if (statusFilter === 'Parcial' && item.estado !== 'Parcial') return false;
          if (statusFilter === 'Pagada' && item.estado !== 'Pagada') return false;

          if (!q || partyMatches) return true;
          const ref = isCxC ? (item as Receivable).ventaNumero : (item as Payable).compraNumero;
          const statusLabel = overdue ? 'vencida' : item.estado.toLowerCase();
          return (
            item.id.toLowerCase().includes(q) ||
            (ref || '').toLowerCase().includes(q) ||
            (item.concepto || '').toLowerCase().includes(q) ||
            statusLabel.includes(q)
          );
        });

        if (matchingItems.length === 0) return null;

        const subtotalOriginalNIO = round2(
          matchingItems.reduce((acc, i) => acc + round2(i.montoOriginalNIO), 0)
        );
        const subtotalPendienteNIO = round2(
          matchingItems.reduce((acc, i) => acc + round2(i.saldoPendienteNIO), 0)
        );
        const groupPendingCount = matchingItems.filter(
          (i) => i.estado !== 'Pagada' && round2(i.saldoPendienteNIO) > 0
        ).length;
        return {
          ...g,
          items: matchingItems,
          subtotalOriginalNIO,
          subtotalPendienteNIO,
          pendingCount: groupPendingCount,
          paidCount: matchingItems.length - groupPendingCount,
        };
      })
      .filter((g): g is NonNullable<typeof g> => g !== null);
  }, [groupedParties, searchQuery, statusFilter, isCxC]);

  return (
    <div className="space-y-6">
      <div className="sticky top-[57px] sm:top-[61px] z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/95 backdrop-blur px-4 py-2.5 shadow-sm">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            {isCxC ? 'Cuentas por Cobrar (Clientes)' : 'Cuentas por Pagar (Proveedores)'}
          </h2>
          <p className="text-xs text-slate-500">
            {isCxC
              ? 'Control de créditos otorgados, saldos iniciales y abonos parciales o totales'
              : 'Obligaciones pendientes con proveedores, saldos iniciales, préstamos y pagos'}
          </p>
        </div>
        <button
          type="button"
          onClick={openNewManualModal}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0F172A]"
        >
          <Plus className="h-4 w-4" />
          {isCxC ? 'Nueva CxC / Saldo Inicial' : 'Nueva CxP / Saldo Inicial'}
        </button>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {isCxC ? 'Total Cuentas por Cobrar' : 'Total Cuentas por Pagar'}
          </p>
          <p
            className={`mt-1 text-xl font-bold ${
              isCxC ? 'text-[#1E3A8A]' : 'text-rose-700'
            }`}
          >
            {formatMoney(totalPendienteNIO, cur, rate)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Equiv: {formatMoney(totalPendienteNIO, cur === 'NIO' ? 'USD' : 'NIO', rate)} · Original:{' '}
            {formatMoney(totalOriginalNIO, cur, rate)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Documentos Pendientes
          </p>
          <p className="mt-1 text-xl font-bold text-slate-900">{pendingCount}</p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {overdueCount > 0 ? (
              <span className="font-semibold text-rose-600">{overdueCount} vencidas</span>
            ) : (
              'Sin documentos vencidos'
            )}{' '}
            · {items.length} registros totales
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {isCxC ? 'Clientes con Saldo' : 'Proveedores con Saldo'}
          </p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {groupedParties.filter((g) => g.subtotalPendienteNIO > 0).length}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            De {groupedParties.length} {isCxC ? 'clientes' : 'proveedores'} en historial
          </p>
        </div>
      </div>

      {/* Search & Status Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto flex-1">
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                isCxC
                  ? 'Buscar por cliente, factura, documento o estado...'
                  : 'Buscar por proveedor, compra, documento o estado...'
              }
              className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-8 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A8A] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                title="Limpiar búsqueda"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(
                e.target.value as 'ALL' | 'UNPAID' | 'OVERDUE' | 'Parcial' | 'Pagada'
              )
            }
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#1E3A8A] focus:outline-none"
          >
            <option value="ALL">Todos los estados</option>
            <option value="UNPAID">Pendientes (con saldo)</option>
            <option value="OVERDUE">Vencidas</option>
            <option value="Parcial">Parciales</option>
            <option value="Pagada">Pagadas</option>
          </select>
        </div>
        {(searchQuery.trim() || statusFilter !== 'ALL') && (
          <span className="text-xs text-slate-500">
            Mostrando <span className="font-semibold text-slate-800">{filteredGroups.length}</span> de{' '}
            {groupedParties.length} {isCxC ? 'clientes' : 'proveedores'}
          </span>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Documento</th>
                <th className="py-3 px-4">{isCxC ? 'Cliente' : 'Proveedor'}</th>
                <th className="py-3 px-4">Línea</th>
                <th className="py-3 px-4">Emisión / Vence</th>
                <th className="py-3 px-4 text-right">Original</th>
                <th className="py-3 px-4 text-right">Saldo Pendiente</th>
                <th className="py-3 px-4">Estado</th>
                <th className="py-3 px-4 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredGroups.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    {searchQuery.trim()
                      ? `No se encontraron resultados para "${searchQuery.trim()}".`
                      : 'No hay registros todavía.'}
                  </td>
                </tr>
              )}
              {filteredGroups.map((group) => (
                <React.Fragment key={group.party}>
                  <tr className="bg-slate-100/80 border-t border-slate-200">
                    <td colSpan={4} className="py-2 px-4 font-semibold text-slate-900">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{group.party}</span>
                        <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 border border-slate-200">
                          {group.pendingCount} pendiente{group.pendingCount === 1 ? '' : 's'}
                          {group.paidCount > 0 ? ` · ${group.paidCount} pagada${group.paidCount === 1 ? '' : 's'}` : ''}
                        </span>
                      </div>
                    </td>
                    <td className="py-2 px-4 text-right text-[11px] font-medium text-slate-600">
                      Subt: {formatMoney(group.subtotalOriginalNIO, cur, rate)}
                    </td>
                    <td
                      className={`py-2 px-4 text-right font-bold ${
                        group.subtotalPendienteNIO > 0
                          ? isCxC
                            ? 'text-[#1E3A8A]'
                            : 'text-rose-700'
                          : 'text-emerald-700'
                      }`}
                    >
                      {formatMoney(group.subtotalPendienteNIO, cur, rate)}
                    </td>
                    <td colSpan={2} className="py-2 px-4">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          group.subtotalPendienteNIO > 0
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {group.subtotalPendienteNIO > 0 ? 'Con saldo' : 'Saldado'}
                      </span>
                    </td>
                  </tr>
                  {group.items.map((item) => {
                const overdue = isCxC
                  ? isReceivableOverdue(item as Receivable)
                  : isPayableOverdue(item as Payable);
                const docRef = isCxC
                  ? (item as Receivable).ventaNumero
                  : (item as Payable).compraNumero;
                const party = isCxC
                  ? (item as Receivable).cliente
                  : (item as Payable).proveedor;
                const isManual = isCxC
                  ? item.origen === 'Manual' || !(item as Receivable).ventaId
                  : item.origen === 'Manual' || !(item as Payable).compraId;
                const hasItemPayments = isCxC
                  ? state.receivablePayments.some((p) => p.cxcId === item.id)
                  : state.payablePayments.some((p) => p.cxpId === item.id);
                const linkedDocLines = isCxC
                  ? state.sales.find((s) => s.id === (item as Receivable).ventaId)?.lineas
                  : state.purchases.find((p) => p.id === (item as Payable).compraId)?.lineas;
                const lineLabel =
                  linkedDocLines && linkedDocLines.length > 0
                    ? getBusinessLineNamesForCategoryIds(
                        state,
                        linkedDocLines.map((l) => l.categoriaId)
                      ).join(', ') || 'General'
                    : isManual
                      ? 'Manual / Saldo Inicial'
                      : 'General';

                return (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-slate-900">{item.id}</span>
                        {isManual && (
                          <span className="rounded bg-blue-50 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-[#1E3A8A]">
                            {item.esSaldoInicial ? 'Saldo Inicial' : 'Manual'}
                          </span>
                        )}
                      </div>
                      <span className="block text-[10px] text-slate-400">Ref: {docRef}</span>
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{party}</td>
                    <td className="py-2.5 px-4">
                      <span className="inline-block rounded bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-[#1E3A8A]">
                        {lineLabel}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">
                      {formatDateNI(item.fechaEmision)} →{' '}
                      <span className={overdue ? 'font-semibold text-rose-600' : ''}>
                        {formatDateNI(item.fechaVencimiento)}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right text-slate-600">
                      {formatMoney(item.montoOriginalNIO, cur, rate)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-bold text-slate-900">
                      {formatMoney(item.saldoPendienteNIO, cur, rate)}
                    </td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          item.estado === 'Pagada'
                            ? 'bg-emerald-50 text-emerald-700'
                            : overdue
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {overdue ? 'Vencida' : item.estado}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setViewingItem(item)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-[#1E3A8A] hover:bg-blue-50"
                          title="Consultar detalle y abonos"
                        >
                          <Eye className="h-3 w-3" /> Ver
                        </button>
                        {isManual && !hasItemPayments && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditManualModal(item)}
                              className="rounded-md border border-slate-200 p-1 text-slate-600 hover:bg-slate-100"
                              title="Editar registro manual"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `¿Eliminar ${item.id} (${party})? Se revertirá su asiento contable.`
                                  )
                                ) {
                                  applyAction(
                                    (prev) =>
                                      isCxC
                                        ? deleteManualReceivable(prev, item.id)
                                        : deleteManualPayable(prev, item.id),
                                    'Registro manual eliminado y contabilidad actualizada.'
                                  );
                                }
                              }}
                              className="rounded-md p-1 text-rose-500 hover:bg-rose-50"
                              title="Eliminar registro manual"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                        {item.estado !== 'Pagada' && (
                          <button
                            type="button"
                            onClick={() => openPaymentModal(item)}
                            className="inline-flex items-center gap-1 rounded-md bg-[#1E3A8A] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0F172A]"
                          >
                            <DollarSign className="h-3 w-3" />
                            {isCxC ? 'Registrar Abono' : 'Registrar Pago'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Payment History */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold text-slate-900 mb-3">
          {isCxC ? 'Historial de Abonos Recibidos' : 'Historial de Pagos Realizados'}
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-2 pr-3">ID Pago</th>
                <th className="py-2 px-3">Fecha</th>
                <th className="py-2 px-3">Documento</th>
                <th className="py-2 px-3">Referencia</th>
                <th className="py-2 px-3 text-right">Monto</th>
                <th className="py-2 pl-3 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {payments.map((p) => (
                <tr key={p.id}>
                  <td className="py-2 pr-3 font-mono text-slate-700">{p.id}</td>
                  <td className="py-2 px-3 text-slate-600">{formatDateTimeNI(p.fecha)}</td>
                  <td className="py-2 px-3 font-medium text-slate-800">
                    {'cxcId' in p ? p.cxcId : p.cxpId}
                  </td>
                  <td className="py-2 px-3 text-slate-500">{p.referencia || '—'}</td>
                  <td className="py-2 px-3 text-right font-semibold text-slate-900">
                    {formatMoney(p.montoNIO, cur, rate)}
                  </td>
                  <td className="py-2 pl-3 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          window.confirm(
                            `¿Anular el ${isCxC ? 'abono' : 'pago'} ${p.id}? Se restaurará el saldo pendiente y se revertirá la caja.`
                          )
                        ) {
                          applyAction(
                            (prev) =>
                              isCxC
                                ? cancelReceivablePayment(prev, p.id)
                                : cancelPayablePayment(prev, p.id),
                            `${isCxC ? 'Abono' : 'Pago'} ${p.id} anulado.`
                          );
                        }
                      }}
                      className="rounded-md p-1.5 text-rose-500 hover:bg-rose-50"
                      title={isCxC ? 'Anular abono' : 'Anular pago'}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Payment Modal */}
      <Modal
        open={Boolean(selectedCxC || selectedCxP)}
        onClose={() => {
          setSelectedCxC(null);
          setSelectedCxP(null);
        }}
        title={isCxC ? `Abono a ${selectedCxC?.id}` : `Pago a ${selectedCxP?.id}`}
        subtitle={`Saldo pendiente: ${formatMoney(
          (isCxC ? selectedCxC?.saldoPendienteNIO : selectedCxP?.saldoPendienteNIO) || 0,
          cur,
          rate
        )}`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handlePayment} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              {isCxC ? 'Cuenta Destino' : 'Cuenta Origen'}
            </label>
            <select
              value={cuentaId}
              onChange={(e) => setCuentaId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            >
              {state.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nombre} ({a.moneda})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Moneda</label>
              <select
                value={moneda}
                onChange={(e) => setMoneda(e.target.value as CurrencyCode)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              >
                <option value="NIO">Córdobas (C$)</option>
                <option value="USD">Dólares ($)</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Monto *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={monto}
                onChange={(e) => setMonto(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
          </div>
          {usesDifferentCurrency && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 space-y-1">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-amber-900">
                  T.C. pactado (C$ por $1)
                </label>
                <span className="text-[10px] text-amber-700">
                  Equiv: {moneda === 'USD' ? `C$ ${(monto * effectiveRate).toFixed(2)}` : `$ ${(monto / effectiveRate).toFixed(2)}`}
                </span>
              </div>
              <input
                type="number"
                min="0.01"
                step="0.0001"
                value={tasaCambio}
                onChange={(e) => setTasaCambio(Number(e.target.value))}
                className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 font-mono text-slate-900"
              />
            </div>
          )}
          <div>
            <label className="block font-medium text-slate-700 mb-1">Referencia / Recibo</label>
            <input
              value={referencia}
              onChange={(e) => setReferencia(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setSelectedCxC(null);
                setSelectedCxP(null);
              }}
              className="rounded-lg border border-slate-200 px-4 py-2"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white"
            >
              Confirmar
            </button>
          </div>
        </form>
      </Modal>

      {/* CxC / CxP Detail Modal */}
      <Modal
        open={Boolean(viewingItem)}
        onClose={() => setViewingItem(null)}
        title={viewingItem ? `Detalle ${viewingItem.id}` : ''}
        subtitle={
          viewingItem
            ? `Ref: ${isCxC ? (viewingItem as Receivable).ventaNumero : (viewingItem as Payable).compraNumero}`
            : undefined
        }
        maxWidth="max-w-2xl"
      >
        {viewingItem && (() => {
          const linkedSale = isCxC
            ? state.sales.find((s) => s.id === (viewingItem as Receivable).ventaId)
            : undefined;
          const linkedPurchase = !isCxC
            ? state.purchases.find((p) => p.id === (viewingItem as Payable).compraId)
            : undefined;
          const itemPayments = payments.filter((p) =>
            isCxC ? 'cxcId' in p && p.cxcId === viewingItem.id : 'cxpId' in p && p.cxpId === viewingItem.id
          );
          const party = isCxC
            ? (viewingItem as Receivable).cliente
            : (viewingItem as Payable).proveedor;
          const paidAmount = Math.max(
            0,
            viewingItem.montoOriginalNIO - viewingItem.saldoPendienteNIO
          );

          return (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-3">
                <div>
                  <span className="text-[10px] uppercase text-slate-400">
                    {isCxC ? 'Cliente' : 'Proveedor'}
                  </span>
                  <p className="font-semibold text-slate-900">{party}</p>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-400">Emisión</span>
                  <p className="font-medium text-slate-800">
                    {formatDateNI(viewingItem.fechaEmision)}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-400">Vencimiento</span>
                  <p className="font-medium text-slate-800">
                    {formatDateNI(viewingItem.fechaVencimiento)}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-400">Monto Original</span>
                  <p className="font-semibold text-slate-900">
                    {formatMoney(viewingItem.montoOriginalNIO, cur, rate)}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-400">
                    {isCxC ? 'Total Abonado' : 'Total Pagado'}
                  </span>
                  <p className="font-semibold text-emerald-700">
                    {formatMoney(paidAmount, cur, rate)}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-400">Saldo Pendiente</span>
                  <p className="font-bold text-rose-700">
                    {formatMoney(viewingItem.saldoPendienteNIO, cur, rate)}
                  </p>
                </div>
                <div className="col-span-2 sm:col-span-3">
                  <span className="text-[10px] uppercase text-slate-400">Línea de Negocio</span>
                  <p className="font-semibold text-[#1E3A8A]">
                    {(() => {
                      const docLines = linkedSale?.lineas || linkedPurchase?.lineas;
                      if (docLines && docLines.length > 0) {
                        return (
                          getBusinessLineNamesForCategoryIds(
                            state,
                            docLines.map((l) => l.categoriaId)
                          ).join(', ') || 'General'
                        );
                      }
                      return viewingItem.origen === 'Manual' ? 'Manual / Saldo Inicial' : 'General';
                    })()}
                  </p>
                </div>
              </div>

              {(linkedSale || linkedPurchase) && (
                <div>
                  <h4 className="font-semibold text-slate-800 mb-1.5">
                    Productos del Documento ({linkedSale ? linkedSale.numero : linkedPurchase?.numero})
                  </h4>
                  <div className="rounded-lg border border-slate-200 overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                          <th className="py-2 px-3">Producto</th>
                          <th className="py-2 px-3 text-right">Cant.</th>
                          <th className="py-2 px-3 text-right">Subtotal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(linkedSale?.lineas || linkedPurchase?.lineas || []).map((l) => (
                          <tr key={l.id}>
                            <td className="py-1.5 px-3 font-medium text-slate-800">
                              {l.productoNombre}
                            </td>
                            <td className="py-1.5 px-3 text-right">{l.cantidad}</td>
                            <td className="py-1.5 px-3 text-right font-semibold text-slate-900">
                              {formatMoney(l.subtotalNIO, cur, rate)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div>
                <h4 className="font-semibold text-slate-800 mb-1.5">
                  {isCxC ? 'Abonos Registrados' : 'Pagos Registrados'} ({itemPayments.length})
                </h4>
                {itemPayments.length === 0 ? (
                  <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-center text-slate-400">
                    Sin {isCxC ? 'abonos' : 'pagos'} registrados aún.
                  </p>
                ) : (
                  <div className="rounded-lg border border-slate-200 overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                          <th className="py-2 px-3">ID</th>
                          <th className="py-2 px-3">Fecha</th>
                          <th className="py-2 px-3">Cuenta</th>
                          <th className="py-2 px-3">Referencia</th>
                          <th className="py-2 px-3 text-right">Monto</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {itemPayments.map((p) => (
                          <tr key={p.id}>
                            <td className="py-1.5 px-3 font-mono text-slate-700">{p.id}</td>
                            <td className="py-1.5 px-3 text-slate-600">
                              {formatDateTimeNI(p.fecha)}
                            </td>
                            <td className="py-1.5 px-3 text-slate-700">
                              {state.accounts.find((a) => a.id === p.cuentaId)?.nombre || '—'}
                            </td>
                            <td className="py-1.5 px-3 text-slate-500">{p.referencia || '—'}</td>
                            <td className="py-1.5 px-3 text-right font-semibold text-slate-900">
                              {formatMoney(p.montoNIO, cur, p.tasaCambio || rate)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setViewingItem(null)}
                  className="rounded-lg bg-[#0F172A] px-4 py-2 font-semibold text-white"
                >
                  Cerrar
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Modal: Nueva / Editar CxC o CxP Manual */}
      <Modal
        open={manualModalOpen}
        onClose={() => setManualModalOpen(false)}
        title={
          editingManual
            ? `Editar ${isCxC ? 'CxC' : 'CxP'} Manual (${editingManual.id})`
            : isCxC
              ? 'Nueva Cuenta por Cobrar / Saldo Inicial'
              : 'Nueva Cuenta por Pagar / Saldo Inicial'
        }
      >
        <form onSubmit={handleSaveManual} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() =>
                setManualForm((f) => ({
                  ...f,
                  esSaldoInicial: true,
                  cuentaContrapartidaId: 'ACC-3101',
                }))
              }
              className={`rounded-lg border px-3 py-2 font-semibold text-left ${
                manualForm.esSaldoInicial
                  ? 'border-[#1E3A8A] bg-blue-50 text-[#1E3A8A]'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              Saldo Inicial
              <span className="block font-normal text-[10px] opacity-80">
                Contra Capital y Aportes (3101)
              </span>
            </button>
            <button
              type="button"
              onClick={() =>
                setManualForm((f) => ({
                  ...f,
                  esSaldoInicial: false,
                  cuentaContrapartidaId: isCxC ? 'ACC-4201' : 'ACC-6101',
                }))
              }
              className={`rounded-lg border px-3 py-2 font-semibold text-left ${
                !manualForm.esSaldoInicial
                  ? 'border-[#1E3A8A] bg-blue-50 text-[#1E3A8A]'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              Operación / Otro
              <span className="block font-normal text-[10px] opacity-80">
                Préstamo, servicio o gasto por pagar
              </span>
            </button>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="font-medium text-slate-700">
                {isCxC ? 'Cliente / Deudor' : 'Proveedor / Acreedor'}
              </label>
              {contactSuggestions.length > 0 && (
                <div className="w-52">
                  <SearchableSelect
                    value=""
                    onChange={(val) => {
                      if (val) setManualForm((f) => ({ ...f, party: val }));
                    }}
                    options={contactSuggestions.map((name) => ({ value: name, label: name }))}
                    placeholder={isCxC ? 'Buscar cliente...' : 'Buscar proveedor...'}
                    searchPlaceholder="Buscar..."
                    emptyText="Sin resultados"
                  />
                </div>
              )}
            </div>
            <input
              type="text"
              required
              list="cxc-cxp-contacts"
              value={manualForm.party}
              onChange={(e) => setManualForm((f) => ({ ...f, party: e.target.value }))}
              placeholder={isCxC ? 'Nombre del cliente...' : 'Nombre del proveedor o banco...'}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
            <datalist id="cxc-cxp-contacts">
              {contactSuggestions.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Concepto / Referencia de Documento
            </label>
            <input
              type="text"
              required
              value={manualForm.concepto}
              onChange={(e) => setManualForm((f) => ({ ...f, concepto: e.target.value }))}
              placeholder="Ej. Saldo inicial Fact. 014, Préstamo equipo..."
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Fecha Emisión</label>
              <input
                type="date"
                required
                value={manualForm.fechaEmision}
                onChange={(e) => setManualForm((f) => ({ ...f, fechaEmision: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Fecha Vencimiento</label>
              <input
                type="date"
                required
                value={manualForm.fechaVencimiento}
                onChange={(e) => setManualForm((f) => ({ ...f, fechaVencimiento: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Moneda</label>
              <select
                value={manualForm.moneda}
                onChange={(e) =>
                  setManualForm((f) => ({ ...f, moneda: e.target.value as CurrencyCode }))
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white"
              >
                <option value="NIO">Córdoba (C$)</option>
                <option value="USD">Dólar ($)</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Monto ({manualForm.moneda === 'NIO' ? 'C$' : '$'})
              </label>
              <input
                type="number"
                step="0.01"
                min={0.01}
                required
                value={manualForm.montoOriginal || ''}
                onChange={(e) =>
                  setManualForm((f) => ({ ...f, montoOriginal: Number(e.target.value) || 0 }))
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            {manualForm.moneda === 'USD' && (
              <div>
                <label className="block font-medium text-slate-700 mb-1">Tipo de Cambio</label>
                <input
                  type="number"
                  step="0.0001"
                  min={1}
                  value={manualForm.tasaCambio}
                  onChange={(e) =>
                    setManualForm((f) => ({ ...f, tasaCambio: Number(e.target.value) || rate }))
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </div>
            )}
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Cuenta Contable Contrapartida
            </label>
            <select
              value={manualForm.cuentaContrapartidaId}
              onChange={(e) =>
                setManualForm((f) => ({ ...f, cuentaContrapartidaId: e.target.value }))
              }
              className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white"
            >
              {accountingAccounts
                .filter((a) => a.activo && a.codigo !== (isCxC ? '1102' : '2101'))
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.codigo} · {a.nombre} ({a.tipo})
                  </option>
                ))}
            </select>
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
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white"
            >
              {editingManual ? 'Guardar Cambios' : 'Registrar'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
