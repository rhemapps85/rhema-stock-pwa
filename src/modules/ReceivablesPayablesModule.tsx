import React, { useState } from 'react';
import { DollarSign, Eye, Trash2 } from 'lucide-react';
import { Modal } from '../components/ui/Modal';
import {
  cancelPayablePayment,
  cancelReceivablePayment,
  registerPayablePayment,
  registerReceivablePayment,
} from '../store/engine';
import type { ActionResult } from '../store/engine';
import type { AppState, CurrencyCode, Payable, Receivable } from '../types/domain';
import { isPayableOverdue, isReceivableOverdue } from '../utils/analytics';
import { formatDateNI, formatDateTimeNI, formatMoney } from '../utils/formatters';

interface Props {
  mode: 'cxc' | 'cxp';
  state: AppState;
  applyAction: (fn: (prev: AppState) => ActionResult, msg?: string) => boolean;
}

export const ReceivablesPayablesModule: React.FC<Props> = ({ mode, state, applyAction }) => {
  const isCxC = mode === 'cxc';
  const [selectedCxC, setSelectedCxC] = useState<Receivable | null>(null);
  const [selectedCxP, setSelectedCxP] = useState<Payable | null>(null);
  const [viewingItem, setViewingItem] = useState<Receivable | Payable | null>(null);
  const [cuentaId, setCuentaId] = useState(state.accounts[0]?.id || '');
  const [moneda, setMoneda] = useState<CurrencyCode>('NIO');
  const [tasaCambio, setTasaCambio] = useState<number>(state.config.tasaCambio);
  const [monto, setMonto] = useState(0);
  const [referencia, setReferencia] = useState('');

  const { monedaBaseReportes: cur, tasaCambio: rate } = state.config;
  const selectedAccount = state.accounts.find((a) => a.id === cuentaId);
  const usesDifferentCurrency = moneda !== 'NIO' || selectedAccount?.moneda === 'USD';
  const effectiveRate = tasaCambio > 0 ? tasaCambio : rate;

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

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold text-slate-900">
          {isCxC ? 'Cuentas por Cobrar (Clientes)' : 'Cuentas por Pagar (Proveedores)'}
        </h2>
        <p className="text-xs text-slate-500">
          {isCxC
            ? 'Control de créditos otorgados, vencimientos y abonos parciales o totales'
            : 'Obligaciones pendientes con proveedores, vencimientos y pagos'}
        </p>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Documento</th>
                <th className="py-3 px-4">{isCxC ? 'Cliente' : 'Proveedor'}</th>
                <th className="py-3 px-4">Emisión / Vence</th>
                <th className="py-3 px-4 text-right">Original</th>
                <th className="py-3 px-4 text-right">Saldo Pendiente</th>
                <th className="py-3 px-4">Estado</th>
                <th className="py-3 px-4 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => {
                const overdue = isCxC
                  ? isReceivableOverdue(item as Receivable)
                  : isPayableOverdue(item as Payable);
                const docRef = isCxC
                  ? (item as Receivable).ventaNumero
                  : (item as Payable).compraNumero;
                const party = isCxC
                  ? (item as Receivable).cliente
                  : (item as Payable).proveedor;

                return (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono">
                      <span className="font-semibold text-slate-900">{item.id}</span>
                      <span className="block text-[10px] text-slate-400">Ref: {docRef}</span>
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{party}</td>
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
    </div>
  );
};
