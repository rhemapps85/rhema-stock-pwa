import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Edit2, Eye, ImagePlus, Landmark, Lock, Plus, Trash2, Unlock } from 'lucide-react';
import { Modal } from '../components/ui/Modal';
import { SearchableSelect } from '../components/ui/SearchableSelect';
import {
  ensureBusinessLines,
  getBusinessLineLabelForCashFlow,
  getBusinessLineNamesForCategoryIds,
} from '../store/accounting';
import {
  cancelPayablePayment,
  cancelPurchase,
  cancelReceivablePayment,
  cancelSale,
  closeMonth,
  deleteAccount,
  deleteManualCashFlow,
  registerAccountTransfer,
  registerManualCashFlow,
  toggleMonthlyCloseLock,
  updateManualCashFlow,
  upsertAccount,
  upsertContact,
} from '../store/engine';
import type { ActionResult } from '../store/engine';
import {
  DEFAULT_ACCOUNT_TYPES,
  isCreditCardAccountType,
  type AccountFund,
  type AppState,
  type CashFlowEntry,
  type CashFlowLineSplit,
  type CurrencyCode,
  type Purchase,
  type Sale,
} from '../types/domain';
import { formatDateTimeNI, formatMoney, round2 } from '../utils/formatters';
import { compressImageFile } from '../utils/imageUtils';

interface Props {
  state: AppState;
  applyAction: (fn: (prev: AppState) => ActionResult, msg?: string) => boolean;
  onEditSale?: (sale: Sale) => void;
  onEditPurchase?: (purchase: Purchase) => void;
}

export const CashFlowModule: React.FC<Props> = ({ state, applyAction, onEditSale, onEditPurchase }) => {
  const [viewingEntry, setViewingEntry] = useState<CashFlowEntry | null>(null);
  const [flowModalOpen, setFlowModalOpen] = useState(false);
  const [editingFlowId, setEditingFlowId] = useState<string | null>(null);

  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<AccountFund | null>(null);
  const [accountForm, setAccountForm] = useState({
    nombre: '',
    tipo: 'Caja' as AccountFund['tipo'],
    moneda: 'NIO' as CurrencyCode,
    saldoInicial: 0,
    activo: true,
  });

  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const [filterNat, setFilterNat] = useState('ALL');

  const [flowForm, setFlowForm] = useState({
    tipo: 'EGRESO' as 'INGRESO' | 'EGRESO',
    rubro: state.config.rubrosGasto[0] || 'Otros gastos',
    descripcion: '',
    cuentaId: state.accounts[0]?.id || '',
    moneda: state.config.monedaBaseReportes as CurrencyCode,
    montoOriginal: 0,
    comprobante: '',
    recurrencia: 'Ninguna' as 'Ninguna' | 'Semanal' | 'Quincenal' | 'Mensual',
    categoriaId: '',
    proveedor: '',
    soporteUrl: '',
  });
  const [flowSplits, setFlowSplits] = useState<CashFlowLineSplit[]>([]);
  const [zoomSoporteOpen, setZoomSoporteOpen] = useState(false);
  const [newSupplierOpen, setNewSupplierOpen] = useState(false);
  const [newSupplierForm, setNewSupplierForm] = useState({
    nombre: '',
    telefono: '',
    direccion: '',
  });

  const [transferForm, setTransferForm] = useState({
    cuentaOrigenId: state.accounts[0]?.id || '',
    cuentaDestinoId: state.accounts[1]?.id || state.accounts[0]?.id || '',
    montoOrigen: 0,
    tasaAplicada: state.config.tasaCambio,
    notas: '',
  });

  const [closePeriodo, setClosePeriodo] = useState(() => new Date().toISOString().slice(0, 7));
  const [closeNotas, setCloseNotas] = useState('');

  const { monedaBaseReportes: cur, tasaCambio: rate } = state.config;

  const filteredFlow = state.cashFlow.filter(
    (c) => filterNat === 'ALL' || c.naturaleza === filterNat
  );

  const rubroOptions = useMemo(() => {
    const rawList =
      flowForm.tipo === 'EGRESO' ? state.config.rubrosGasto : state.config.rubrosIngreso;
    const unique = Array.from(new Set([...rawList, ...(flowForm.rubro ? [flowForm.rubro] : [])]));
    return unique
      .slice()
      .sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }))
      .map((r) => ({ value: r, label: r }));
  }, [flowForm.tipo, flowForm.rubro, state.config.rubrosGasto, state.config.rubrosIngreso]);

  const supplierOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of state.contacts || []) {
      if (c.activo && (c.tipo === 'Proveedor' || c.tipo === 'Ambos')) {
        map.set(c.nombre, c.telefono ? `Tel: ${c.telefono}` : 'Proveedor');
      }
    }
    for (const p of state.purchases) {
      if (p.proveedor && !map.has(p.proveedor)) map.set(p.proveedor, 'Compra');
    }
    for (const cf of state.cashFlow) {
      if (cf.proveedor && !map.has(cf.proveedor)) map.set(cf.proveedor, 'Gasto');
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0], 'es', { sensitivity: 'base' }))
      .map(([nombre, sublabel]) => ({ value: nombre, label: nombre, sublabel }));
  }, [state.contacts, state.purchases, state.cashFlow]);

  const openNewAccount = () => {
    setEditingAccount(null);
    setAccountForm({
      nombre: '',
      tipo: 'Banco',
      moneda: 'NIO',
      saldoInicial: 0,
      activo: true,
    });
    setAccountModalOpen(true);
  };

  const openEditAccount = (acc: AccountFund) => {
    setEditingAccount(acc);
    setAccountForm({
      nombre: acc.nombre,
      tipo: acc.tipo,
      moneda: acc.moneda,
      saldoInicial: acc.saldoActual,
      activo: acc.activo,
    });
    setAccountModalOpen(true);
  };

  const handleSaveAccount = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = applyAction(
      (prev) =>
        upsertAccount(prev, {
          id: editingAccount?.id,
          ...accountForm,
        }),
      editingAccount ? 'Cuenta actualizada.' : 'Nueva cuenta/caja creada.'
    );
    if (ok) setAccountModalOpen(false);
  };

  const handleDeleteAccount = (acc: AccountFund) => {
    if (!window.confirm(`¿Eliminar la cuenta "${acc.nombre}"? Solo es posible si no tiene movimientos.`)) {
      return;
    }
    applyAction((prev) => deleteAccount(prev, acc.id), 'Cuenta eliminada.');
  };

  const openNewFlow = () => {
    setEditingFlowId(null);
    setFlowForm({
      tipo: 'EGRESO',
      rubro: state.config.rubrosGasto[0] || 'Otros gastos',
      descripcion: '',
      cuentaId: state.accounts.find((a) => a.activo)?.id || state.accounts[0]?.id || '',
      moneda: state.config.monedaBaseReportes,
      montoOriginal: 0,
      comprobante: '',
      recurrencia: 'Ninguna',
      categoriaId: '',
      proveedor: '',
      soporteUrl: '',
    });
    setFlowSplits([]);
    setFlowModalOpen(true);
  };

  const openEditFlow = (entry: CashFlowEntry) => {
    if (entry.tipo === 'TRANSFERENCIA') return;
    const hasSplits = Boolean(entry.distribucionLineas && entry.distribucionLineas.length > 0);
    setEditingFlowId(entry.id);
    setFlowForm({
      tipo: entry.tipo,
      rubro: entry.rubro,
      descripcion: entry.descripcion,
      cuentaId:
        (entry.tipo === 'INGRESO' ? entry.cuentaDestinoId : entry.cuentaOrigenId) ||
        state.accounts[0]?.id ||
        '',
      moneda: entry.monedaOriginal,
      montoOriginal: entry.montoOriginal,
      comprobante: entry.comprobante || '',
      recurrencia: entry.recurrencia || 'Ninguna',
      categoriaId: hasSplits ? '__SPLIT__' : entry.categoriaId || '',
      proveedor: entry.proveedor || '',
      soporteUrl: entry.soporteUrl || '',
    });
    setFlowSplits(
      hasSplits
        ? entry.distribucionLineas!.map((s) => ({ ...s, rubro: s.rubro || entry.rubro }))
        : []
    );
    setFlowModalOpen(true);
  };

  const handleSaveFlow = (e: React.FormEvent) => {
    e.preventDefault();
    const isSplit = flowForm.categoriaId === '__SPLIT__';
    const distinctSplitRubros = isSplit
      ? Array.from(new Set(flowSplits.map((s) => (s.rubro || flowForm.rubro).trim()).filter(Boolean)))
      : [];
    const effectiveRubro = isSplit
      ? distinctSplitRubros.length > 1
        ? 'Varios rubros'
        : distinctSplitRubros[0] || flowForm.rubro
      : flowForm.rubro;
    if (editingFlowId) {
      const ok = applyAction(
        (prev) =>
          updateManualCashFlow(prev, {
            id: editingFlowId,
            ...flowForm,
            rubro: effectiveRubro,
            proveedor: flowForm.tipo === 'EGRESO' ? flowForm.proveedor.trim() || undefined : undefined,
            soporteUrl: flowForm.soporteUrl || undefined,
            categoriaId: isSplit ? undefined : flowForm.categoriaId || undefined,
            distribucionLineas: isSplit ? flowSplits : undefined,
          }),
        'Movimiento actualizado y saldos recalculados.'
      );
      if (ok) {
        setFlowModalOpen(false);
        setEditingFlowId(null);
        setFlowSplits([]);
      }
      return;
    }

    const ok = applyAction(
      (prev) =>
        registerManualCashFlow(prev, {
          fecha: new Date().toISOString(),
          ...flowForm,
          rubro: effectiveRubro,
          proveedor: flowForm.tipo === 'EGRESO' ? flowForm.proveedor.trim() || undefined : undefined,
          soporteUrl: flowForm.soporteUrl || undefined,
          categoriaId: isSplit ? undefined : flowForm.categoriaId || undefined,
          distribucionLineas: isSplit ? flowSplits : undefined,
        }),
      'Movimiento de caja registrado.'
    );
    if (ok) {
      setFlowModalOpen(false);
      setFlowForm((f) => ({
        ...f,
        descripcion: '',
        montoOriginal: 0,
        comprobante: '',
        categoriaId: '',
        proveedor: '',
        soporteUrl: '',
      }));
      setFlowSplits([]);
    }
  };

  const handleTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = applyAction(
      (prev) =>
        registerAccountTransfer(prev, {
          fecha: new Date().toISOString(),
          ...transferForm,
        }),
      'Transferencia bimoneda registrada.'
    );
    if (ok) setTransferModalOpen(false);
  };

  const handleCloseMonth = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = applyAction(
      (prev) => closeMonth(prev, closePeriodo, closeNotas),
      `Periodo ${closePeriodo} cerrado y bloqueado.`
    );
    if (ok) {
      setCloseModalOpen(false);
      setCloseNotas('');
    }
  };

  return (
    <div className="space-y-6">
      {/* Sticky Top Action Bar */}
      <div className="sticky top-[57px] sm:top-[61px] z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white/95 backdrop-blur px-4 py-2.5 shadow-sm">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Landmark className="h-4 w-4 text-[#1E3A8A]" /> Caja, Bancos y Transacciones
          </h2>
          <p className="text-[11px] text-slate-500">
            Administra cuentas y registra gastos, ingresos o transferencias
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openNewAccount}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-[#1E3A8A] hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" /> Nueva Cuenta
          </button>
          <button
            type="button"
            onClick={() => setTransferModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" /> Transferencia
          </button>
          <button
            type="button"
            onClick={() => setCloseModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Lock className="h-3.5 w-3.5" /> Cierre Mensual
          </button>
          <button
            type="button"
            onClick={openNewFlow}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0F172A]"
          >
            <Plus className="h-4 w-4" /> Nueva Transacción
          </button>
        </div>
      </div>

      {/* Accounts Grouped by Type with Subtotals */}
      <div className="space-y-5">
        {(() => {
          const safeRate = rate > 0 ? rate : 36.62;
          const configuredTypes =
            state.config.tiposCuenta && state.config.tiposCuenta.length > 0
              ? state.config.tiposCuenta
              : DEFAULT_ACCOUNT_TYPES;
          const allTypes = Array.from(
            new Set([...configuredTypes, ...state.accounts.map((a) => a.tipo)])
          );
          const groups = allTypes
            .map((tipo) => {
              const accs = state.accounts
                .filter((a) => a.tipo === tipo)
                .slice()
                .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));
              const activeAccs = accs.filter((a) => a.activo);
              const subtotalNIOOnly = round2(
                activeAccs
                  .filter((a) => a.moneda === 'NIO')
                  .reduce((sum, a) => sum + a.saldoActual, 0)
              );
              const subtotalUSDOnly = round2(
                activeAccs
                  .filter((a) => a.moneda === 'USD')
                  .reduce((sum, a) => sum + a.saldoActual, 0)
              );
              const subtotalConsolidatedNIO = round2(
                subtotalNIOOnly + subtotalUSDOnly * safeRate
              );
              return {
                tipo,
                accounts: accs,
                subtotalNIOOnly,
                subtotalUSDOnly,
                subtotalConsolidatedNIO,
                isCard: isCreditCardAccountType(tipo),
              };
            })
            .filter((g) => g.accounts.length > 0);

          return groups.map((group) => (
            <div key={group.tipo} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    {group.tipo}
                  </h3>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                    {group.accounts.length} cuenta{group.accounts.length === 1 ? '' : 's'}
                  </span>
                  {group.isCard && (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 border border-amber-200">
                      Pasivo 2102
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  {group.subtotalNIOOnly !== 0 && (
                    <span className="text-slate-600">
                      C$:{' '}
                      <span className="font-semibold text-slate-800">
                        C$ {group.subtotalNIOOnly.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </span>
                    </span>
                  )}
                  {group.subtotalUSDOnly !== 0 && (
                    <span className="text-slate-600">
                      US$:{' '}
                      <span className="font-semibold text-slate-800">
                        $ {group.subtotalUSDOnly.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </span>
                    </span>
                  )}
                  <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-800">
                    Subtotal:{' '}
                    <span className={group.isCard ? 'text-rose-700' : 'text-[#1E3A8A]'}>
                      {formatMoney(group.subtotalConsolidatedNIO, cur, safeRate)}
                    </span>
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {group.accounts.map((acc) => (
                  <div
                    key={acc.id}
                    className={`rounded-xl border p-4 transition-colors ${
                      acc.activo ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50 opacity-65'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-500 uppercase">
                        {acc.tipo} {!acc.activo && '· Inactiva'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                          {acc.moneda}
                        </span>
                        <button
                          type="button"
                          onClick={() => openEditAccount(acc)}
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          title="Editar cuenta"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>
                        {acc.saldoActual === 0 && (
                          <button
                            type="button"
                            onClick={() => handleDeleteAccount(acc)}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            title="Eliminar cuenta sin movimientos"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-slate-900">{acc.nombre}</p>
                    <p
                      className={`mt-2 text-lg font-bold ${
                        group.isCard && acc.saldoActual < 0 ? 'text-rose-700' : 'text-[#1E3A8A]'
                      }`}
                    >
                      {acc.moneda === 'NIO' ? 'C$' : '$'}{' '}
                      {acc.saldoActual.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ));
        })()}
      </div>

      {/* Ledger Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filterNat}
            onChange={(e) => setFilterNat(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
          >
            <option value="ALL">Todos los movimientos</option>
            <option value="INGRESO_OPERATIVO">Ingresos Operativos (Ventas/CxC)</option>
            <option value="INGRESO_EXTRAORDINARIO">Ingresos Extraordinarios</option>
            <option value="COSTO_COMPRAS">Costo Compras / CxP</option>
            <option value="GASTO_OPERATIVO">Gastos Operativos</option>
            <option value="TRANSFERENCIA_INTERNA">Transferencias Internas</option>
          </select>
        </div>
      </div>

      {/* Cash Flow Ledger */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Fecha</th>
                <th className="py-3 px-4">Naturaleza</th>
                <th className="py-3 px-4">Rubro</th>
                <th className="py-3 px-4">Línea</th>
                <th className="py-3 px-4">Descripción</th>
                <th className="py-3 px-4">Comprobante</th>
                <th className="py-3 px-4 text-right">Monto</th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredFlow.map((c) => {
                const isManual = !c.referenciaTipo || c.referenciaTipo === 'Manual';
                const lineLabel = getBusinessLineLabelForCashFlow(state, c);
                return (
                  <tr
                    key={c.id}
                    onClick={() => setViewingEntry(c)}
                    className="cursor-pointer hover:bg-blue-50/40 transition-colors"
                  >
                    <td className="py-2.5 px-4 text-slate-600">{formatDateTimeNI(c.fecha)}</td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          c.tipo === 'INGRESO'
                            ? 'bg-emerald-50 text-emerald-700'
                            : c.tipo === 'EGRESO'
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-blue-50 text-blue-700'
                        }`}
                      >
                        {c.naturaleza}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-800">{c.rubro}</td>
                    <td className="py-2.5 px-4">
                      <span className="inline-block rounded bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-[#1E3A8A]">
                        {lineLabel}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">
                      <div>{c.descripcion}</div>
                      {c.proveedor && (
                        <div className="text-[10px] text-slate-500">Proveedor: {c.proveedor}</div>
                      )}
                      {c.diferencialCambiarioNIO !== undefined && c.diferencialCambiarioNIO !== 0 && (
                        <span className="ml-1.5 text-[10px] text-amber-700">
                          (Dif. camb: C$ {c.diferencialCambiarioNIO})
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-slate-500">
                      <div className="flex items-center gap-1.5">
                        <span>{c.comprobante || '—'}</span>
                        {c.soporteUrl && (
                          <span
                            className="inline-flex items-center rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700"
                            title="Tiene fotografía de soporte adjunta"
                          >
                            <ImagePlus className="h-3 w-3" />
                          </span>
                        )}
                      </div>
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-semibold ${
                        c.tipo === 'INGRESO'
                          ? 'text-emerald-700'
                          : c.tipo === 'EGRESO'
                            ? 'text-rose-700'
                            : 'text-slate-700'
                      }`}
                    >
                      {c.tipo === 'EGRESO' ? '-' : c.tipo === 'INGRESO' ? '+' : ''}
                      {formatMoney(c.montoNIO, cur, rate)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {isManual || c.referenciaTipo === 'Transferencia' ? (
                        <div className="inline-flex items-center gap-1">
                          {isManual && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEditFlow(c);
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                              title="Editar movimiento manual"
                            >
                              <Edit2 className="h-3 w-3" /> Editar
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (
                                window.confirm(
                                  `¿Anular el movimiento "${c.descripcion}"? Se revertirá su impacto en la(s) cuenta(s).`
                                )
                              ) {
                                applyAction(
                                  (prev) => deleteManualCashFlow(prev, c.id),
                                  'Movimiento anulado y saldo revertido.'
                                );
                              }
                            }}
                            className="rounded-md p-1.5 text-rose-500 hover:bg-rose-50"
                            title="Anular movimiento"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setViewingEntry(c);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                          title={`Ver detalle de ${c.referenciaTipo} ${c.referenciaId || ''}`}
                        >
                          <Eye className="h-3 w-3" /> {c.referenciaTipo}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Monthly Closes Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold text-slate-900 mb-3">
          Cierres Mensuales (Bloqueo de Periodo)
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-2 pr-3">Periodo</th>
                <th className="py-2 px-3">Cerrado por</th>
                <th className="py-2 px-3 text-right">Ingresos Op.</th>
                <th className="py-2 px-3 text-right">Gastos Op.</th>
                <th className="py-2 px-3 text-right">Utilidad Neta</th>
                <th className="py-2 pl-3 text-right">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {state.monthlyCloses.map((mc) => (
                <tr key={mc.id}>
                  <td className="py-2.5 pr-3 font-semibold text-slate-900">{mc.periodo}</td>
                  <td className="py-2.5 px-3 text-slate-600">{mc.cerradoPor}</td>
                  <td className="py-2.5 px-3 text-right">
                    {formatMoney(mc.ingresosOperativosNIO, cur, rate)}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    {formatMoney(mc.gastosOperativosNIO, cur, rate)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-semibold text-emerald-700">
                    {formatMoney(mc.utilidadNetaNIO, cur, rate)}
                  </td>
                  <td className="py-2.5 pl-3 text-right">
                    <button
                      type="button"
                      onClick={() =>
                        applyAction(
                          (prev) => toggleMonthlyCloseLock(prev, mc.id),
                          'Estado de bloqueo actualizado.'
                        )
                      }
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                        mc.bloqueado
                          ? 'bg-slate-900 text-white'
                          : 'bg-amber-50 text-amber-800 border border-amber-200'
                      }`}
                    >
                      {mc.bloqueado ? (
                        <>
                          <Lock className="h-3 w-3" /> Bloqueado
                        </>
                      ) : (
                        <>
                          <Unlock className="h-3 w-3" /> Abierto
                        </>
                      )}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Account Create/Edit Modal */}
      <Modal
        open={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
        title={editingAccount ? `Editar Cuenta: ${editingAccount.nombre}` : 'Nueva Cuenta de Caja o Banco'}
        subtitle="Define cuentas independientes para controlar efectivo, bancos y billeteras"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveAccount} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Nombre de la Cuenta *</label>
            <input
              required
              value={accountForm.nombre}
              onChange={(e) => setAccountForm((f) => ({ ...f, nombre: e.target.value }))}
              placeholder="Ej. Caja Chica Sucursal 2 / Banco Banpro C$"
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Tipo</label>
              <select
                value={accountForm.tipo}
                onChange={(e) =>
                  setAccountForm((f) => ({ ...f, tipo: e.target.value }))
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              >
                {(state.config.tiposCuenta && state.config.tiposCuenta.length > 0
                  ? state.config.tiposCuenta
                  : DEFAULT_ACCOUNT_TYPES
                ).map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
                {!(
                  state.config.tiposCuenta && state.config.tiposCuenta.length > 0
                    ? state.config.tiposCuenta
                    : DEFAULT_ACCOUNT_TYPES
                ).includes(accountForm.tipo) && (
                  <option value={accountForm.tipo}>{accountForm.tipo}</option>
                )}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Moneda</label>
              <select
                disabled={Boolean(editingAccount)}
                value={accountForm.moneda}
                onChange={(e) =>
                  setAccountForm((f) => ({ ...f, moneda: e.target.value as CurrencyCode }))
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 disabled:bg-slate-100"
              >
                <option value="NIO">Córdobas (C$)</option>
                <option value="USD">Dólares ($)</option>
              </select>
            </div>
          </div>
          {(!editingAccount || editingAccount.saldoActual === 0) && (
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                {isCreditCardAccountType(accountForm.tipo)
                  ? `Deuda Inicial (${accountForm.moneda})`
                  : `Saldo Inicial (${accountForm.moneda})`}
              </label>
              <input
                type="number"
                step="0.01"
                value={accountForm.saldoInicial}
                onChange={(e) =>
                  setAccountForm((f) => ({ ...f, saldoInicial: Number(e.target.value) }))
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
              {isCreditCardAccountType(accountForm.tipo) && (
                <p className="mt-1 text-xs text-amber-700">
                  Para Tarjeta de Crédito, ingresa tu deuda actual (se registrará como pasivo en{' '}
                  <span className="font-semibold">2102</span> y no afectará la Liquidez en Caja).
                </p>
              )}
            </div>
          )}
          <label className="flex items-center gap-2 text-slate-700 pt-1">
            <input
              type="checkbox"
              checked={accountForm.activo}
              onChange={(e) => setAccountForm((f) => ({ ...f, activo: e.target.checked }))}
            />
            Cuenta activa para operaciones
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAccountModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white hover:bg-[#0F172A]"
            >
              Guardar Cuenta
            </button>
          </div>
        </form>
      </Modal>

      {/* Manual Expense/Income Create & Edit Modal */}
      <Modal
        open={flowModalOpen}
        onClose={() => {
          setFlowModalOpen(false);
          setEditingFlowId(null);
        }}
        title={
          editingFlowId
            ? `Editar Movimiento (${editingFlowId})`
            : 'Registrar Gasto Operativo o Ingreso Extraordinario'
        }
        subtitle={
          editingFlowId
            ? 'Al guardar, se revertirá el saldo anterior y se aplicará el nuevo automáticamente'
            : undefined
        }
      >
        <form onSubmit={handleSaveFlow} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Tipo</label>
              <select
                value={flowForm.tipo}
                onChange={(e) => {
                  const t = e.target.value as 'INGRESO' | 'EGRESO';
                  const nextRubro =
                    t === 'EGRESO'
                      ? state.config.rubrosGasto[0] || 'Otros gastos'
                      : state.config.rubrosIngreso[0] || 'Otros ingresos';
                  setFlowForm((f) => ({
                    ...f,
                    tipo: t,
                    rubro: nextRubro,
                  }));
                  setFlowSplits((prev) => prev.map((s) => ({ ...s, rubro: nextRubro })));
                }}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              >
                <option value="EGRESO">Gasto Operativo (Egreso)</option>
                <option value="INGRESO">Ingreso No Operativo</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Rubro / Concepto</label>
              {flowForm.categoriaId === '__SPLIT__' ? (
                <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-[11px] font-medium text-[#1E3A8A]">
                  Definido por cada fila en el desglose
                </div>
              ) : (
                <SearchableSelect
                  value={flowForm.rubro}
                  onChange={(val) => setFlowForm((f) => ({ ...f, rubro: val }))}
                  options={rubroOptions}
                  placeholder="Seleccionar rubro..."
                  searchPlaceholder="Buscar rubro o concepto..."
                  emptyText="No se encontró ese rubro"
                />
              )}
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Línea de Negocio (opcional · para separar en Estado de Resultados)
            </label>
            <select
              value={flowForm.categoriaId}
              onChange={(e) => {
                const val = e.target.value;
                setFlowForm((f) => ({ ...f, categoriaId: val }));
                if (val === '__SPLIT__' && flowSplits.length === 0) {
                  const activeLines = ensureBusinessLines(state).filter((b) => b.activo);
                  if (activeLines.length > 0) {
                    setFlowSplits(
                      activeLines.slice(0, 2).map((b) => ({
                        categoriaId: b.id,
                        rubro: flowForm.rubro,
                        montoOriginal: 0,
                      }))
                    );
                  } else {
                    setFlowSplits([{ categoriaId: '', rubro: flowForm.rubro, montoOriginal: 0 }]);
                  }
                }
              }}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            >
              <option value="">General / Todas las líneas</option>
              <option value="__SPLIT__">Desglosar por varios rubros y/o líneas (por monto)</option>
              {ensureBusinessLines(state)
                .filter((b) => b.activo)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.nombre}
                  </option>
                ))}
            </select>
          </div>
          {flowForm.categoriaId === '__SPLIT__' && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#1E3A8A]">
                  Desglose por Rubro y Línea ({flowForm.moneda})
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (flowSplits.length === 0 || flowForm.montoOriginal <= 0) return;
                      const n = flowSplits.length;
                      const base = round2(flowForm.montoOriginal / n);
                      let acc = 0;
                      setFlowSplits(
                        flowSplits.map((s, idx) => {
                          const isLast = idx === n - 1;
                          const val = isLast ? round2(flowForm.montoOriginal - acc) : base;
                          acc = round2(acc + val);
                          return { ...s, montoOriginal: val };
                        })
                      );
                    }}
                    className="rounded-md border border-blue-200 bg-white px-2 py-1 text-[11px] font-medium text-[#1E3A8A] hover:bg-blue-50"
                  >
                    Partes iguales
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const activeLines = ensureBusinessLines(state).filter((b) => b.activo);
                      const used = new Set(flowSplits.map((s) => s.categoriaId));
                      const nextLine = activeLines.find((b) => !used.has(b.id)) || activeLines[0];
                      setFlowSplits((prev) => [
                        ...prev,
                        {
                          categoriaId: nextLine?.id || '',
                          rubro: flowForm.rubro,
                          montoOriginal: 0,
                        },
                      ]);
                    }}
                    className="inline-flex items-center gap-1 rounded-md bg-[#1E3A8A] px-2 py-1 text-[11px] font-semibold text-white hover:bg-[#0F172A]"
                  >
                    <Plus className="h-3 w-3" /> Fila
                  </button>
                </div>
              </div>
              <div className="space-y-2">
                {flowSplits.map((sp, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 sm:grid-cols-[1.2fr_1fr_auto_auto] items-center gap-1.5 rounded-lg border border-blue-100 bg-white/70 p-1.5"
                  >
                    <SearchableSelect
                      value={sp.rubro || flowForm.rubro}
                      onChange={(nextRubro) => {
                        setFlowSplits((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, rubro: nextRubro } : item))
                        );
                      }}
                      options={rubroOptions}
                      placeholder="Rubro..."
                      searchPlaceholder="Buscar rubro..."
                      emptyText="Sin resultados"
                    />
                    <select
                      value={sp.categoriaId}
                      onChange={(e) => {
                        const nextCatId = e.target.value;
                        setFlowSplits((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, categoriaId: nextCatId } : item))
                        );
                      }}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                    >
                      <option value="">General / Todas</option>
                      {ensureBusinessLines(state)
                        .filter((b) => b.activo)
                        .map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.nombre}
                          </option>
                        ))}
                    </select>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={sp.montoOriginal}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        setFlowSplits((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, montoOriginal: val } : item))
                        );
                      }}
                      placeholder="Monto"
                      className="w-full sm:w-24 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-right"
                    />
                    <button
                      type="button"
                      onClick={() => setFlowSplits((prev) => prev.filter((_, i) => i !== idx))}
                      className="justify-self-end rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="Quitar fila"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              {(() => {
                const sumSplits = round2(
                  flowSplits.reduce((acc, s) => acc + (Number(s.montoOriginal) || 0), 0)
                );
                const diff = round2((Number(flowForm.montoOriginal) || 0) - sumSplits);
                const isBalanced = Math.abs(diff) <= 0.01 && flowSplits.length > 0;
                return (
                  <div className="flex flex-wrap items-center justify-between border-t border-blue-200 pt-1.5 text-[11px]">
                    <span className="text-slate-600">
                      Asignado: <span className="font-mono font-semibold">{sumSplits.toFixed(2)}</span> /{' '}
                      <span className="font-mono">{(Number(flowForm.montoOriginal) || 0).toFixed(2)}</span>{' '}
                      {flowForm.moneda}
                    </span>
                    <span className={isBalanced ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-700'}>
                      {isBalanced ? 'Cuadrado ✓' : `Pendiente: ${diff.toFixed(2)} ${flowForm.moneda}`}
                    </span>
                  </div>
                );
              })()}
            </div>
          )}
          {flowForm.tipo === 'EGRESO' && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="font-medium text-slate-700">Proveedor (opcional)</label>
                <div className="w-full sm:w-56">
                  <SearchableSelect
                    value=""
                    onChange={(val) => {
                      if (val) setFlowForm((f) => ({ ...f, proveedor: val }));
                    }}
                    options={supplierOptions}
                    placeholder="Buscar o crear proveedor..."
                    searchPlaceholder="Buscar proveedor..."
                    emptyText="Sin proveedores coincidentes"
                    onCreateNew={() => {
                      setNewSupplierForm({
                        nombre: flowForm.proveedor.trim(),
                        telefono: '',
                        direccion: '',
                      });
                      setNewSupplierOpen(true);
                    }}
                    createNewLabel="+ Nuevo proveedor..."
                  />
                </div>
              </div>
              <input
                value={flowForm.proveedor}
                onChange={(e) => setFlowForm((f) => ({ ...f, proveedor: e.target.value }))}
                placeholder="Ej. ENEL / Claro / Distribuidora..."
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
          )}
          <div>
            <label className="block font-medium text-slate-700 mb-1">Descripción *</label>
            <input
              required
              value={flowForm.descripcion}
              onChange={(e) => setFlowForm((f) => ({ ...f, descripcion: e.target.value }))}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Cuenta</label>
              <select
                value={flowForm.cuentaId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  const acc = state.accounts.find((a) => a.id === nextId);
                  setFlowForm((f) => ({
                    ...f,
                    cuentaId: nextId,
                    moneda: acc ? acc.moneda : f.moneda,
                  }));
                }}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-2"
              >
                {state.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Moneda</label>
              <select
                value={flowForm.moneda}
                onChange={(e) =>
                  setFlowForm((f) => ({ ...f, moneda: e.target.value as CurrencyCode }))
                }
                className="w-full rounded-lg border border-slate-200 px-2.5 py-2"
              >
                <option value="NIO">C$ (NIO)</option>
                <option value="USD">$ (USD)</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Monto *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={flowForm.montoOriginal}
                onChange={(e) =>
                  setFlowForm((f) => ({ ...f, montoOriginal: Number(e.target.value) }))
                }
                className="w-full rounded-lg border border-slate-200 px-2.5 py-2"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Comprobante / Ref.</label>
              <input
                value={flowForm.comprobante}
                onChange={(e) => setFlowForm((f) => ({ ...f, comprobante: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Recurrencia sugerida</label>
              <select
                value={flowForm.recurrencia}
                onChange={(e) =>
                  setFlowForm((f) => ({
                    ...f,
                    recurrencia: e.target.value as typeof flowForm.recurrencia,
                  }))
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              >
                <option value="Ninguna">Ninguna</option>
                <option value="Semanal">Semanal</option>
                <option value="Quincenal">Quincenal</option>
                <option value="Mensual">Mensual</option>
              </select>
            </div>
          </div>

          {/* Soporte / Comprobante adjunto */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <label className="block font-medium text-slate-700 mb-2">
              Fotografía del soporte / comprobante (opcional)
            </label>
            <div className="flex flex-wrap items-center gap-3">
              {flowForm.soporteUrl ? (
                <img
                  src={flowForm.soporteUrl}
                  alt="Soporte de transacción"
                  className="h-16 w-16 rounded-lg border border-slate-200 object-cover bg-white"
                />
              ) : (
                <div className="flex h-16 w-16 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white text-slate-400">
                  <ImagePlus className="h-5 w-5" />
                </div>
              )}
              <div className="flex-1 min-w-[180px] space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100">
                    <ImagePlus className="h-3.5 w-3.5 text-[#1E3A8A]" />
                    Subir / Tomar foto
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        try {
                          const dataUrl = await compressImageFile(file, 720, 0.72);
                          setFlowForm((f) => ({ ...f, soporteUrl: dataUrl }));
                        } catch {
                          // ignore invalid image
                        }
                      }}
                    />
                  </label>
                  {flowForm.soporteUrl && (
                    <button
                      type="button"
                      onClick={() => setFlowForm((f) => ({ ...f, soporteUrl: '' }))}
                      className="rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-rose-600 hover:bg-rose-50"
                    >
                      Quitar
                    </button>
                  )}
                </div>
                <p className="text-[10px] text-slate-400">
                  Se comprime automáticamente para guardarse en la nube y consultarse luego.
                </p>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setFlowModalOpen(false);
                setEditingFlowId(null);
              }}
              className="rounded-lg border border-slate-200 px-4 py-2"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white"
            >
              {editingFlowId ? 'Guardar Cambios' : 'Guardar Movimiento'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Transfer Modal */}
      <Modal
        open={transferModalOpen}
        onClose={() => setTransferModalOpen(false)}
        title="Transferencia Bimoneda entre Cuentas"
        subtitle="Calcula automáticamente el diferencial cambiario respecto a la tasa oficial"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleTransfer} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Cuenta Origen</label>
            <select
              value={transferForm.cuentaOrigenId}
              onChange={(e) =>
                setTransferForm((f) => ({ ...f, cuentaOrigenId: e.target.value }))
              }
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            >
              {state.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nombre} ({a.moneda})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Cuenta Destino</label>
            <select
              value={transferForm.cuentaDestinoId}
              onChange={(e) =>
                setTransferForm((f) => ({ ...f, cuentaDestinoId: e.target.value }))
              }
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
              <label className="block font-medium text-slate-700 mb-1">Monto Origen</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={transferForm.montoOrigen}
                onChange={(e) =>
                  setTransferForm((f) => ({ ...f, montoOrigen: Number(e.target.value) }))
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Tasa Aplicada</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={transferForm.tasaAplicada}
                onChange={(e) =>
                  setTransferForm((f) => ({ ...f, tasaAplicada: Number(e.target.value) }))
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTransferModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white"
            >
              Transferir
            </button>
          </div>
        </form>
      </Modal>

      {/* Monthly Close Modal */}
      <Modal
        open={closeModalOpen}
        onClose={() => setCloseModalOpen(false)}
        title="Ejecutar Cierre Mensual"
        subtitle="Bloquea ediciones retroactivas en el periodo seleccionado"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCloseMonth} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Periodo (YYYY-MM)</label>
            <input
              type="month"
              required
              value={closePeriodo}
              onChange={(e) => setClosePeriodo(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Notas de cierre</label>
            <input
              value={closeNotas}
              onChange={(e) => setCloseNotas(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCloseModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#0F172A] px-4 py-2 font-semibold text-white"
            >
              Cerrar Periodo
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Detalle del Movimiento y Registro Origen */}
      <Modal
        open={Boolean(viewingEntry)}
        onClose={() => setViewingEntry(null)}
        title={
          viewingEntry
            ? `Detalle de Movimiento · ${viewingEntry.referenciaTipo || 'Manual'}`
            : 'Detalle de Movimiento'
        }
        maxWidth="max-w-3xl"
      >
        {viewingEntry && (() => {
          const refType = viewingEntry.referenciaTipo || 'Manual';
          const refId = viewingEntry.referenciaId;
          const linkedSale =
            refType === 'Venta' && refId
              ? state.sales.find((s) => s.id === refId)
              : undefined;
          const linkedPurchase =
            refType === 'Compra' && refId
              ? state.purchases.find((p) => p.id === refId)
              : undefined;
          const linkedRecPayment =
            refType === 'Pago_CxC' && refId
              ? state.receivablePayments.find((rp) => rp.id === refId)
              : undefined;
          const linkedReceivable = linkedRecPayment
            ? state.receivables.find((r) => r.id === linkedRecPayment.cxcId)
            : undefined;
          const linkedPayPayment =
            refType === 'Pago_CxP' && refId
              ? state.payablePayments.find((pp) => pp.id === refId)
              : undefined;
          const linkedPayable = linkedPayPayment
            ? state.payables.find((p) => p.id === linkedPayPayment.cxpId)
            : undefined;

          const accOrigen = viewingEntry.cuentaOrigenId
            ? state.accounts.find((a) => a.id === viewingEntry.cuentaOrigenId)
            : undefined;
          const accDestino = viewingEntry.cuentaDestinoId
            ? state.accounts.find((a) => a.id === viewingEntry.cuentaDestinoId)
            : undefined;

          const canEdit =
            (refType === 'Manual' || !viewingEntry.referenciaTipo) ||
            (refType === 'Venta' && Boolean(linkedSale) && Boolean(onEditSale)) ||
            (refType === 'Compra' && Boolean(linkedPurchase) && Boolean(onEditPurchase));

          const handleEditSource = () => {
            if (refType === 'Venta' && linkedSale && onEditSale) {
              setViewingEntry(null);
              onEditSale(linkedSale);
              return;
            }
            if (refType === 'Compra' && linkedPurchase && onEditPurchase) {
              setViewingEntry(null);
              onEditPurchase(linkedPurchase);
              return;
            }
            if (refType === 'Manual' || !viewingEntry.referenciaTipo) {
              const entry = viewingEntry;
              setViewingEntry(null);
              openEditFlow(entry);
            }
          };

          const handleCancelSource = () => {
            if (refType === 'Venta') {
              if (!linkedSale) {
                window.alert('La venta vinculada ya no se encuentra en el sistema.');
                return;
              }
              if (
                window.confirm(
                  `¿Anular la venta ${linkedSale.numero} (${linkedSale.cliente})? Se revertirá el inventario, cuentas por cobrar y los movimientos de caja (incluyendo delivery si aplica).`
                )
              ) {
                const ok = applyAction(
                  (prev) => cancelSale(prev, linkedSale.id),
                  `Venta ${linkedSale.numero} anulada y revertida.`
                );
                if (ok) setViewingEntry(null);
              }
              return;
            }
            if (refType === 'Compra') {
              if (!linkedPurchase) {
                window.alert('La compra vinculada ya no se encuentra en el sistema.');
                return;
              }
              if (
                window.confirm(
                  `¿Anular la compra ${linkedPurchase.numero} (${linkedPurchase.proveedor})? Se revertirá el stock, el costo promedio ponderado (CPP), cuentas por pagar y el egreso de caja.`
                )
              ) {
                const ok = applyAction(
                  (prev) => cancelPurchase(prev, linkedPurchase.id),
                  `Compra ${linkedPurchase.numero} anulada y revertida.`
                );
                if (ok) setViewingEntry(null);
              }
              return;
            }
            if (refType === 'Pago_CxC') {
              if (!linkedRecPayment) {
                window.alert('El abono de CxC vinculado ya no se encuentra en el sistema.');
                return;
              }
              if (
                window.confirm(
                  `¿Anular este abono de CxC (${linkedReceivable?.ventaNumero || linkedRecPayment.cxcId})? Se restaurará el saldo pendiente del cliente y se revertirá el ingreso en caja.`
                )
              ) {
                const ok = applyAction(
                  (prev) => cancelReceivablePayment(prev, linkedRecPayment.id),
                  'Abono de CxC anulado y revertido.'
                );
                if (ok) setViewingEntry(null);
              }
              return;
            }
            if (refType === 'Pago_CxP') {
              if (!linkedPayPayment) {
                window.alert('El abono de CxP vinculado ya no se encuentra en el sistema.');
                return;
              }
              if (
                window.confirm(
                  `¿Anular este abono de CxP (${linkedPayable?.compraNumero || linkedPayPayment.cxpId})? Se restaurará el saldo pendiente al proveedor y se revertirá el egreso en caja.`
                )
              ) {
                const ok = applyAction(
                  (prev) => cancelPayablePayment(prev, linkedPayPayment.id),
                  'Abono de CxP anulado y revertido.'
                );
                if (ok) setViewingEntry(null);
              }
              return;
            }
            if (
              window.confirm(
                `¿Anular el movimiento "${viewingEntry.descripcion}"? Se revertirá su impacto en la(s) cuenta(s).`
              )
            ) {
              const ok = applyAction(
                (prev) => deleteManualCashFlow(prev, viewingEntry.id),
                'Movimiento anulado y saldo revertido.'
              );
              if (ok) setViewingEntry(null);
            }
          };

          return (
            <div className="space-y-4 text-xs">
              {/* Resumen del movimiento en Caja */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div>
                  <span className="text-[10px] uppercase text-slate-500">Fecha</span>
                  <p className="font-semibold text-slate-800">{formatDateTimeNI(viewingEntry.fecha)}</p>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-500">Naturaleza / Rubro</span>
                  <p className="font-semibold text-slate-800">
                    {viewingEntry.naturaleza} · {viewingEntry.rubro}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-500">Monto</span>
                  <p
                    className={`font-bold ${
                      viewingEntry.tipo === 'INGRESO'
                        ? 'text-emerald-700'
                        : viewingEntry.tipo === 'EGRESO'
                          ? 'text-rose-700'
                          : 'text-slate-800'
                    }`}
                  >
                    {viewingEntry.tipo === 'EGRESO' ? '-' : viewingEntry.tipo === 'INGRESO' ? '+' : ''}
                    {formatMoney(viewingEntry.montoNIO, cur, rate)}
                    {viewingEntry.monedaOriginal !== cur && (
                      <span className="ml-1 text-[10px] font-normal text-slate-500">
                        ({viewingEntry.monedaOriginal} {viewingEntry.montoOriginal.toFixed(2)} @ {viewingEntry.tasaCambio})
                      </span>
                    )}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-500">Cuenta(s)</span>
                  <p className="font-medium text-slate-700">
                    {accOrigen && accDestino
                      ? `${accOrigen.nombre} → ${accDestino.nombre}`
                      : accDestino?.nombre || accOrigen?.nombre || '—'}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-500">Comprobante</span>
                  <p className="font-medium text-slate-700">{viewingEntry.comprobante || '—'}</p>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-500">Usuario</span>
                  <p className="font-medium text-slate-700">{viewingEntry.usuario}</p>
                </div>
                {viewingEntry.proveedor && (
                  <div className="col-span-2 sm:col-span-3">
                    <span className="text-[10px] uppercase text-slate-500">Proveedor</span>
                    <p className="font-medium text-slate-800">{viewingEntry.proveedor}</p>
                  </div>
                )}
                <div className="col-span-2 sm:col-span-3">
                  <span className="text-[10px] uppercase text-slate-500">Línea de Negocio</span>
                  <p className="font-semibold text-[#1E3A8A]">
                    {getBusinessLineLabelForCashFlow(state, viewingEntry)}
                  </p>
                  {viewingEntry.distribucionLineas && viewingEntry.distribucionLineas.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {viewingEntry.distribucionLineas.map((s, idx) => {
                        const lineName = s.categoriaId
                          ? getBusinessLineNamesForCategoryIds(state, [s.categoriaId])[0] ||
                            s.categoriaId
                          : 'General';
                        return (
                          <span
                            key={idx}
                            className="rounded bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-[#1E3A8A]"
                          >
                            {s.rubro ? `${s.rubro} · ` : ''}
                            {lineName}: {viewingEntry.monedaOriginal} {s.montoOriginal.toFixed(2)}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
                <div className="col-span-2 sm:col-span-3">
                  <span className="text-[10px] uppercase text-slate-500">Descripción</span>
                  <p className="font-medium text-slate-800">{viewingEntry.descripcion}</p>
                </div>
              </div>

              {/* Información del registro que alimentó el movimiento */}
              {refType === 'Venta' && (
                <div className="rounded-lg border border-slate-200 p-3 space-y-2.5">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <h4 className="font-semibold text-slate-900">
                      Venta Origen {linkedSale ? `· ${linkedSale.numero}` : ''}
                    </h4>
                    {linkedSale && (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                        {linkedSale.metodoPago} · {linkedSale.estadoPago}
                      </span>
                    )}
                  </div>
                  {linkedSale ? (
                    <>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                        <div>
                          <span className="text-slate-500">Cliente:</span>{' '}
                          <span className="font-medium text-slate-800">{linkedSale.cliente}</span>
                        </div>
                        <div>
                          <span className="text-slate-500">Fecha venta:</span>{' '}
                          <span className="font-medium text-slate-800">{formatDateTimeNI(linkedSale.fecha)}</span>
                        </div>
                        <div>
                          <span className="text-slate-500">Tasa:</span>{' '}
                          <span className="font-medium text-slate-800">C$ {linkedSale.tasaCambio}</span>
                        </div>
                      </div>
                      <div className="overflow-x-auto rounded border border-slate-100">
                        <table className="w-full text-left text-[11px]">
                          <thead className="bg-slate-50 text-slate-500">
                            <tr>
                              <th className="py-1.5 px-2.5">Producto</th>
                              <th className="py-1.5 px-2.5 text-right">Cant.</th>
                              <th className="py-1.5 px-2.5 text-right">Precio</th>
                              <th className="py-1.5 px-2.5 text-right">Subtotal</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {linkedSale.lineas.map((l) => (
                              <tr key={l.id}>
                                <td className="py-1.5 px-2.5 font-medium text-slate-800">{l.productoNombre}</td>
                                <td className="py-1.5 px-2.5 text-right">{l.cantidad}</td>
                                <td className="py-1.5 px-2.5 text-right">{formatMoney(l.precioUnitarioNIO, cur, rate)}</td>
                                <td className="py-1.5 px-2.5 text-right font-semibold">{formatMoney(l.subtotalNIO, cur, rate)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="flex flex-wrap justify-end gap-4 pt-1 text-[11px]">
                        <span>Subtotal: <strong>{formatMoney(linkedSale.subtotalNIO, cur, rate)}</strong></span>
                        {linkedSale.descuentoNIO > 0 && (
                          <span className="text-rose-600">Descuento: -{formatMoney(linkedSale.descuentoNIO, cur, rate)}</span>
                        )}
                        {(linkedSale.deliveryNIO || 0) > 0 && (
                          <span className="text-blue-700">
                            Delivery: +{formatMoney(linkedSale.deliveryNIO || 0, cur, rate)}
                            {linkedSale.deliveryDireccion ? ` (${linkedSale.deliveryDireccion})` : ''}
                          </span>
                        )}
                        <span className="text-slate-900">
                          Total Venta: <strong>{formatMoney(linkedSale.totalNIO, cur, rate)}</strong>
                        </span>
                      </div>
                    </>
                  ) : (
                    <p className="text-slate-500">La venta vinculada ({refId}) ya no existe.</p>
                  )}
                </div>
              )}

              {refType === 'Compra' && (
                <div className="rounded-lg border border-slate-200 p-3 space-y-2.5">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <h4 className="font-semibold text-slate-900">
                      Compra Origen {linkedPurchase ? `· ${linkedPurchase.numero}` : ''}
                    </h4>
                    {linkedPurchase && (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                        {linkedPurchase.metodoPago} · {linkedPurchase.estadoPago}
                      </span>
                    )}
                  </div>
                  {linkedPurchase ? (
                    <>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                        <div>
                          <span className="text-slate-500">Proveedor:</span>{' '}
                          <span className="font-medium text-slate-800">{linkedPurchase.proveedor}</span>
                        </div>
                        <div>
                          <span className="text-slate-500">Fecha compra:</span>{' '}
                          <span className="font-medium text-slate-800">{formatDateTimeNI(linkedPurchase.fecha)}</span>
                        </div>
                        <div>
                          <span className="text-slate-500">Tasa:</span>{' '}
                          <span className="font-medium text-slate-800">C$ {linkedPurchase.tasaCambio}</span>
                        </div>
                      </div>
                      <div className="overflow-x-auto rounded border border-slate-100">
                        <table className="w-full text-left text-[11px]">
                          <thead className="bg-slate-50 text-slate-500">
                            <tr>
                              <th className="py-1.5 px-2.5">Producto</th>
                              <th className="py-1.5 px-2.5 text-right">Cant.</th>
                              <th className="py-1.5 px-2.5 text-right">Costo Unit.</th>
                              <th className="py-1.5 px-2.5 text-right">Subtotal</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {linkedPurchase.lineas.map((l) => (
                              <tr key={l.id}>
                                <td className="py-1.5 px-2.5 font-medium text-slate-800">{l.productoNombre}</td>
                                <td className="py-1.5 px-2.5 text-right">{l.cantidad}</td>
                                <td className="py-1.5 px-2.5 text-right">{formatMoney(l.costoUnitarioNIO, cur, rate)}</td>
                                <td className="py-1.5 px-2.5 text-right font-semibold">{formatMoney(l.subtotalNIO, cur, rate)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="flex flex-wrap justify-end gap-4 pt-1 text-[11px]">
                        {(linkedPurchase.gastosAdicionalesNIO || 0) > 0 && (
                          <span className="text-slate-600">
                            Gastos adicionales: <strong>{formatMoney(linkedPurchase.gastosAdicionalesNIO || 0, cur, rate)}</strong>
                          </span>
                        )}
                        <span className="text-slate-900">
                          Total Compra: <strong>{formatMoney(linkedPurchase.totalNIO, cur, rate)}</strong>
                        </span>
                      </div>
                    </>
                  ) : (
                    <p className="text-slate-500">La compra vinculada ({refId}) ya no existe.</p>
                  )}
                </div>
              )}

              {refType === 'Pago_CxC' && (
                <div className="rounded-lg border border-slate-200 p-3 space-y-2">
                  <h4 className="font-semibold text-slate-900 border-b border-slate-100 pb-2">
                    Abono a Cuenta por Cobrar
                  </h4>
                  {linkedRecPayment ? (
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div>
                        <span className="text-slate-500">Factura / CxC:</span>{' '}
                        <span className="font-medium text-slate-800">
                          {linkedReceivable?.ventaNumero || linkedRecPayment.cxcId}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">Cliente:</span>{' '}
                        <span className="font-medium text-slate-800">{linkedReceivable?.cliente || '—'}</span>
                      </div>
                      <div>
                        <span className="text-slate-500">Monto abonado:</span>{' '}
                        <span className="font-semibold text-emerald-700">
                          {formatMoney(linkedRecPayment.montoNIO, cur, rate)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">Saldo pendiente actual:</span>{' '}
                        <span className="font-medium text-slate-800">
                          {linkedReceivable ? formatMoney(linkedReceivable.saldoPendienteNIO, cur, rate) : '—'}
                        </span>
                      </div>
                      {linkedRecPayment.referencia && (
                        <div className="col-span-2">
                          <span className="text-slate-500">Referencia:</span>{' '}
                          <span className="font-medium text-slate-800">{linkedRecPayment.referencia}</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-slate-500">El abono CxC vinculado ({refId}) ya no existe.</p>
                  )}
                </div>
              )}

              {refType === 'Pago_CxP' && (
                <div className="rounded-lg border border-slate-200 p-3 space-y-2">
                  <h4 className="font-semibold text-slate-900 border-b border-slate-100 pb-2">
                    Abono a Cuenta por Pagar
                  </h4>
                  {linkedPayPayment ? (
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div>
                        <span className="text-slate-500">Compra / CxP:</span>{' '}
                        <span className="font-medium text-slate-800">
                          {linkedPayable?.compraNumero || linkedPayPayment.cxpId}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">Proveedor:</span>{' '}
                        <span className="font-medium text-slate-800">{linkedPayable?.proveedor || '—'}</span>
                      </div>
                      <div>
                        <span className="text-slate-500">Monto abonado:</span>{' '}
                        <span className="font-semibold text-rose-700">
                          {formatMoney(linkedPayPayment.montoNIO, cur, rate)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">Saldo pendiente actual:</span>{' '}
                        <span className="font-medium text-slate-800">
                          {linkedPayable ? formatMoney(linkedPayable.saldoPendienteNIO, cur, rate) : '—'}
                        </span>
                      </div>
                      {linkedPayPayment.referencia && (
                        <div className="col-span-2">
                          <span className="text-slate-500">Referencia:</span>{' '}
                          <span className="font-medium text-slate-800">{linkedPayPayment.referencia}</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-slate-500">El abono CxP vinculado ({refId}) ya no existe.</p>
                  )}
                </div>
              )}

              {viewingEntry.soporteUrl && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">
                      Fotografía del soporte / comprobante
                    </span>
                    <button
                      type="button"
                      onClick={() => setZoomSoporteOpen(true)}
                      className="text-[11px] font-semibold text-[#1E3A8A] hover:underline"
                    >
                      Ampliar imagen
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setZoomSoporteOpen(true)}
                    className="block w-full overflow-hidden rounded-lg border border-slate-200 bg-white"
                  >
                    <img
                      src={viewingEntry.soporteUrl}
                      alt={`Soporte ${viewingEntry.id}`}
                      className="max-h-56 w-full object-contain"
                    />
                  </button>
                </div>
              )}

              {/* Acciones */}
              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setViewingEntry(null)}
                  className="rounded-lg border border-slate-200 px-3.5 py-2 font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cerrar
                </button>
                {canEdit && (
                  <button
                    type="button"
                    onClick={handleEditSource}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 font-semibold text-blue-700 hover:bg-blue-100"
                  >
                    <Edit2 className="h-3.5 w-3.5" /> Editar {refType === 'Venta' ? 'Venta' : refType === 'Compra' ? 'Compra' : 'Movimiento'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCancelSource}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 font-semibold text-white hover:bg-rose-700"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Anular / Borrar
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Support Image Zoom Modal */}
      <Modal
        open={Boolean(zoomSoporteOpen && viewingEntry?.soporteUrl)}
        onClose={() => setZoomSoporteOpen(false)}
        title={viewingEntry ? `Soporte ${viewingEntry.id}` : 'Soporte de Transacción'}
        maxWidth="max-w-3xl"
      >
        {viewingEntry?.soporteUrl && (
          <div className="space-y-3">
            <img
              src={viewingEntry.soporteUrl}
              alt={`Soporte ampliado ${viewingEntry.id}`}
              className="max-h-[75vh] w-full rounded-lg border border-slate-200 object-contain bg-slate-50"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setZoomSoporteOpen(false)}
                className="rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white"
              >
                Cerrar
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Quick Create Supplier Modal */}
      <Modal
        open={newSupplierOpen}
        onClose={() => setNewSupplierOpen(false)}
        title="Nuevo Proveedor"
        subtitle="Se guardará en Contactos y quedará seleccionado en el gasto"
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newSupplierForm.nombre.trim()) return;
            const ok = applyAction(
              (prev) =>
                upsertContact(prev, {
                  nombre: newSupplierForm.nombre.trim(),
                  tipo: 'Proveedor',
                  telefono: newSupplierForm.telefono.trim() || undefined,
                  direccion: newSupplierForm.direccion.trim() || undefined,
                  activo: true,
                }),
              'Proveedor creado y seleccionado.'
            );
            if (ok) {
              setFlowForm((f) => ({ ...f, proveedor: newSupplierForm.nombre.trim() }));
              setNewSupplierOpen(false);
            }
          }}
          className="space-y-3 text-xs"
        >
          <div>
            <label className="block font-medium text-slate-700 mb-1">Nombre *</label>
            <input
              required
              value={newSupplierForm.nombre}
              onChange={(e) => setNewSupplierForm((f) => ({ ...f, nombre: e.target.value }))}
              placeholder="Ej. Distribuidora Central S.A."
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Teléfono</label>
              <input
                value={newSupplierForm.telefono}
                onChange={(e) => setNewSupplierForm((f) => ({ ...f, telefono: e.target.value }))}
                placeholder="Ej. 8888-0000"
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Dirección</label>
              <input
                value={newSupplierForm.direccion}
                onChange={(e) => setNewSupplierForm((f) => ({ ...f, direccion: e.target.value }))}
                placeholder="Opcional"
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setNewSupplierOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-600"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white hover:bg-[#0F172A]"
            >
              Guardar Proveedor
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
