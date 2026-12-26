import React, { useState } from 'react';
import { ArrowLeftRight, Lock, Plus, Unlock } from 'lucide-react';
import { Modal } from '../components/ui/Modal';
import {
  closeMonth,
  registerAccountTransfer,
  registerManualCashFlow,
  toggleMonthlyCloseLock,
} from '../store/engine';
import type { ActionResult } from '../store/engine';
import type { AppState, CurrencyCode } from '../types/domain';
import { formatDateTimeNI, formatMoney } from '../utils/formatters';

interface Props {
  state: AppState;
  applyAction: (fn: (prev: AppState) => ActionResult, msg?: string) => boolean;
}

export const CashFlowModule: React.FC<Props> = ({ state, applyAction }) => {
  const [flowModalOpen, setFlowModalOpen] = useState(false);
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

  const handleSaveFlow = (e: React.FormEvent) => {
    e.preventDefault();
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
      {/* Accounts Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {state.accounts.map((acc) => (
          <div key={acc.id} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 uppercase">{acc.tipo}</span>
              <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                {acc.moneda}
              </span>
            </div>
            <p className="mt-1 text-sm font-semibold text-slate-900">{acc.nombre}</p>
            <p className="mt-2 text-lg font-bold text-[#1E3A8A]">
              {acc.moneda === 'NIO' ? 'C$' : '$'} {acc.saldoActual.toLocaleString('en-US', { minimumFractionDigits: 2 })}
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
            onClick={() => setFlowModalOpen(true)}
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
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredFlow.map((c) => (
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
                </tr>
              ))}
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

      {/* Manual Expense/Income Modal */}
      <Modal
        open={flowModalOpen}
        onClose={() => setFlowModalOpen(false)}
        title="Registrar Gasto Operativo o Ingreso Extraordinario"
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
              onClick={() => setFlowModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white"
            >
              Guardar Movimiento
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
