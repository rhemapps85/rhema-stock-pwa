import React, { useState } from 'react';
import { ArrowLeftRight, Edit2, Landmark, Lock, Plus, Trash2, Unlock } from 'lucide-react';
import { Modal } from '../components/ui/Modal';
import {
  closeMonth,
  deleteManualCashFlow,
  registerAccountTransfer,
  registerManualCashFlow,
  toggleMonthlyCloseLock,
  updateManualCashFlow,
  upsertAccount,
} from '../store/engine';
import type { ActionResult } from '../store/engine';
import type { AccountFund, AppState, CashFlowEntry, CurrencyCode } from '../types/domain';
import { formatDateTimeNI, formatMoney } from '../utils/formatters';

interface Props {
  state: AppState;
  applyAction: (fn: (prev: AppState) => ActionResult, msg?: string) => boolean;
}

export const CashFlowModule: React.FC<Props> = ({ state, applyAction }) => {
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
    });
    setFlowModalOpen(true);
  };

  const openEditFlow = (entry: CashFlowEntry) => {
    if (entry.tipo === 'TRANSFERENCIA') return;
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
    });
    setFlowModalOpen(true);
  };

  const handleSaveFlow = (e: React.FormEvent) => {
    e.preventDefault();
    if (editingFlowId) {
      const ok = applyAction(
        (prev) =>
          updateManualCashFlow(prev, {
            id: editingFlowId,
            ...flowForm,
          }),
        'Movimiento actualizado y saldos recalculados.'
      );
      if (ok) {
        setFlowModalOpen(false);
        setEditingFlowId(null);
      }
      return;
    }

    const ok = applyAction(
      (prev) =>
        registerManualCashFlow(prev, {
          fecha: new Date().toISOString(),
          ...flowForm,
        }),
      'Movimiento de caja registrado.'
    );
    if (ok) {
      setFlowModalOpen(false);
      setFlowForm((f) => ({ ...f, descripcion: '', montoOriginal: 0, comprobante: '' }));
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
      {/* Accounts Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Landmark className="h-4 w-4 text-[#1E3A8A]" /> Cuentas de Caja, Bancos y Billeteras
          </h2>
          <p className="text-xs text-slate-500">
            Administra múltiples cajas y cuentas bancarias en C$ o $
          </p>
        </div>
        <button
          type="button"
          onClick={openNewAccount}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] hover:bg-slate-50"
        >
          <Plus className="h-3.5 w-3.5" /> Nueva Cuenta / Banco
        </button>
      </div>

      {/* Accounts Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {state.accounts.map((acc) => (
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
              </div>
            </div>
            <p className="mt-1 text-sm font-semibold text-slate-900">{acc.nombre}</p>
            <p className="mt-2 text-lg font-bold text-[#1E3A8A]">
              {acc.moneda === 'NIO' ? 'C$' : '$'}{' '}
              {acc.saldoActual.toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </p>
          </div>
        ))}
      </div>

      {/* Actions Header */}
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

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTransferModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" /> Transferencia Bimoneda
          </button>
          <button
            type="button"
            onClick={() => setCloseModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Lock className="h-3.5 w-3.5" /> Cierre Mensual
          </button>
          <button
            type="button"
            onClick={openNewFlow}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0F172A]"
          >
            <Plus className="h-4 w-4" /> Registrar Gasto / Ingreso
          </button>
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
                <th className="py-3 px-4">Descripción</th>
                <th className="py-3 px-4">Comprobante</th>
                <th className="py-3 px-4 text-right">Monto</th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredFlow.map((c) => {
                const isManual = !c.referenciaTipo || c.referenciaTipo === 'Manual';
                return (
                  <tr key={c.id} className="hover:bg-slate-50/70">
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
                    <td className="py-2.5 px-4 text-slate-600">
                      {c.descripcion}
                      {c.diferencialCambiarioNIO !== undefined && c.diferencialCambiarioNIO !== 0 && (
                        <span className="ml-1.5 text-[10px] text-amber-700">
                          (Dif. camb: C$ {c.diferencialCambiarioNIO})
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-slate-500">{c.comprobante || '—'}</td>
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
                              onClick={() => openEditFlow(c)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                              title="Editar movimiento manual"
                            >
                              <Edit2 className="h-3 w-3" /> Editar
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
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
                        <span
                          className="text-[10px] text-slate-400"
                          title={`Vinculado a ${c.referenciaTipo} ${c.referenciaId || ''}`}
                        >
                          Auto ({c.referenciaTipo})
                        </span>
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
                  setAccountForm((f) => ({ ...f, tipo: e.target.value as AccountFund['tipo'] }))
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              >
                <option value="Caja">Caja</option>
                <option value="Banco">Banco</option>
                <option value="Digital">Digital / Billetera</option>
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
          {!editingAccount && (
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Saldo Inicial ({accountForm.moneda})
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
                  setFlowForm((f) => ({
                    ...f,
                    tipo: t,
                    rubro:
                      t === 'EGRESO'
                        ? state.config.rubrosGasto[0] || 'Otros gastos'
                        : state.config.rubrosIngreso[0] || 'Otros ingresos',
                  }));
                }}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              >
                <option value="EGRESO">Gasto Operativo (Egreso)</option>
                <option value="INGRESO">Ingreso No Operativo</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Rubro</label>
              <select
                value={flowForm.rubro}
                onChange={(e) => setFlowForm((f) => ({ ...f, rubro: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              >
                {(flowForm.tipo === 'EGRESO'
                  ? state.config.rubrosGasto
                  : state.config.rubrosIngreso
                ).map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Descripción *</label>
            <input
              required
              value={flowForm.descripcion}
              onChange={(e) => setFlowForm((f) => ({ ...f, descripcion: e.target.value }))}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Cuenta</label>
              <select
                value={flowForm.cuentaId}
                onChange={(e) => setFlowForm((f) => ({ ...f, cuentaId: e.target.value }))}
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
    </div>
  );
};
