import React, { useMemo, useState } from 'react';
import { Edit2, Eye, History, Plus, Printer, Search, Trash2 } from 'lucide-react';
import { SaleTicketModal } from '../components/SaleTicketModal';
import { Modal } from '../components/ui/Modal';
import { getBusinessLineNamesForCategoryIds } from '../store/accounting';
import { cancelSale } from '../store/engine';
import type { ActionResult } from '../store/engine';
import type { AppState, Sale } from '../types/domain';
import { formatDateTimeNI, formatMoney, round2 } from '../utils/formatters';

interface Props {
  state: AppState;
  applyAction: (fn: (prev: AppState) => ActionResult, msg?: string) => boolean;
  onEditSale: (sale: Sale) => void;
  onNewSale?: () => void;
}

export const SalesHistoryModule: React.FC<Props> = ({ state, applyAction, onEditSale, onNewSale }) => {
  const [search, setSearch] = useState('');
  const [metodoFilter, setMetodoFilter] = useState<string>('ALL');
  const [estadoFilter, setEstadoFilter] = useState<string>('ALL');
  const [monthFilter, setMonthFilter] = useState<string>('');
  const [viewingSale, setViewingSale] = useState<Sale | null>(null);
  const [ticketSale, setTicketSale] = useState<Sale | null>(null);

  const { monedaBaseReportes: cur, tasaCambio: rate } = state.config;
  const currentMonth = new Date().toISOString().slice(0, 7);

  const filteredSales = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.sales.filter((s) => {
      if (monthFilter && !s.fecha.startsWith(monthFilter)) return false;
      if (metodoFilter !== 'ALL' && s.metodoPago !== metodoFilter) return false;
      if (estadoFilter !== 'ALL' && s.estadoPago !== estadoFilter) return false;
      if (!q) return true;
      const matchesHeader =
        s.numero.toLowerCase().includes(q) ||
        s.cliente.toLowerCase().includes(q) ||
        s.usuario.toLowerCase().includes(q);
      const matchesLine = s.lineas.some((l) => l.productoNombre.toLowerCase().includes(q));
      return matchesHeader || matchesLine;
    });
  }, [state.sales, search, monthFilter, metodoFilter, estadoFilter]);

  const totalMostradoNIO = useMemo(
    () => round2(filteredSales.reduce((acc, s) => acc + s.totalNIO, 0)),
    [filteredSales]
  );

  return (
    <div className="space-y-5">
      <div className="sticky top-[57px] sm:top-[61px] z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/95 backdrop-blur px-4 py-2.5 shadow-sm">
        <div>
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <History className="h-4 w-4 text-[#1E3A8A]" /> Historial de Ventas
          </h2>
          <p className="text-xs text-slate-500">
            Consulta, busca, edita o anula ventas registradas
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs">
            <span className="text-slate-500">
              {filteredSales.length} ventas{monthFilter ? ` (${monthFilter})` : ''} · Total:{' '}
            </span>
            <span className="font-bold text-[#1E3A8A]">
              {formatMoney(totalMostradoNIO, cur, rate)}
            </span>
          </div>
          {onNewSale && (
            <button
              type="button"
              onClick={onNewSale}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0F172A]"
            >
              <Plus className="h-4 w-4" /> Nueva Venta
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-12 text-xs">
        <div className="relative sm:col-span-4">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por No. venta, cliente, vendedor o producto..."
            className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 focus:border-[#1E3A8A] focus:outline-none"
          />
        </div>
        <div className="sm:col-span-4 flex items-center gap-1.5">
          <input
            type="month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="flex-1 rounded-lg border border-slate-200 px-2.5 py-2 bg-white"
            title="Filtrar por mes"
          />
          <button
            type="button"
            onClick={() => setMonthFilter(monthFilter === currentMonth ? '' : currentMonth)}
            className={`rounded-lg border px-2.5 py-2 font-medium whitespace-nowrap ${
              monthFilter === currentMonth
                ? 'border-[#1E3A8A] bg-blue-50 text-[#1E3A8A]'
                : 'border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            Este mes
          </button>
          {monthFilter && (
            <button
              type="button"
              onClick={() => setMonthFilter('')}
              className="rounded-lg border border-slate-200 px-2.5 py-2 text-slate-600 hover:bg-slate-50"
            >
              Todo
            </button>
          )}
        </div>
        <select
          value={metodoFilter}
          onChange={(e) => setMetodoFilter(e.target.value)}
          className="sm:col-span-2 rounded-lg border border-slate-200 px-3 py-2 bg-white"
        >
          <option value="ALL">Todos los métodos</option>
          <option value="Efectivo">Efectivo</option>
          <option value="Transferencia">Transferencia</option>
          <option value="Crédito">Crédito (CxC)</option>
        </select>
        <select
          value={estadoFilter}
          onChange={(e) => setEstadoFilter(e.target.value)}
          className="sm:col-span-2 rounded-lg border border-slate-200 px-3 py-2 bg-white"
        >
          <option value="ALL">Todos los estados</option>
          <option value="Pagada">Pagada</option>
          <option value="Parcial">Parcial</option>
          <option value="Pendiente">Pendiente</option>
        </select>
      </div>

      {/* Sales Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">No.</th>
                <th className="py-3 px-4">Fecha</th>
                <th className="py-3 px-4">Cliente</th>
                <th className="py-3 px-4">Detalle</th>
                <th className="py-3 px-4">Línea</th>
                <th className="py-3 px-4">Método</th>
                <th className="py-3 px-4">Estado Pago</th>
                <th className="py-3 px-4 text-right">Total</th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredSales.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-4 font-mono font-semibold text-slate-800">{s.numero}</td>
                  <td className="py-2.5 px-4 text-slate-600">{formatDateTimeNI(s.fecha)}</td>
                  <td className="py-2.5 px-4 font-medium text-slate-800">
                    {s.cliente}
                    <span className="block text-[10px] text-slate-400">Por: {s.usuario}</span>
                    {(s.deliveryNIO || s.deliveryDireccion) && (
                      <span className="block text-[10px] text-[#1E3A8A]">
                        Delivery{s.deliveryNIO ? `: ${formatMoney(s.deliveryNIO, cur, s.tasaCambio || rate)}` : ''}
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-slate-600 max-w-[220px]">
                    <span className="line-clamp-2">
                      {s.lineas.map((l) => `${l.cantidad}x ${l.productoNombre}`).join(', ')}
                    </span>
                  </td>
                  <td className="py-2.5 px-4">
                    <span className="inline-block rounded bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-[#1E3A8A]">
                      {getBusinessLineNamesForCategoryIds(
                        state,
                        s.lineas.map((l) => l.categoriaId)
                      ).join(', ') || 'General'}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-slate-600">
                    {s.metodoPago}
                    {s.moneda === 'USD' && (
                      <span className="block text-[10px] text-amber-700">
                        USD (T.C. {s.tasaCambio})
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-4">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        s.estadoPago === 'Pagada'
                          ? 'bg-emerald-50 text-emerald-700'
                          : s.estadoPago === 'Parcial'
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {s.estadoPago}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-right font-semibold text-slate-900">
                    {formatMoney(s.totalNIO, cur, s.tasaCambio || rate)}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setViewingSale(s)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-[#1E3A8A] hover:bg-blue-50"
                        title="Consultar detalle de venta"
                      >
                        <Eye className="h-3 w-3" /> Ver
                      </button>
                      <button
                        type="button"
                        onClick={() => setTicketSale(s)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                        title="Ver / imprimir ticket"
                      >
                        <Printer className="h-3 w-3" /> Ticket
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditSale(s)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                        title="Editar venta en POS"
                      >
                        <Edit2 className="h-3 w-3" /> Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            window.confirm(
                              `¿Anular la venta ${s.numero}? Se devolverá el stock y se revertirá el movimiento de caja/CxC.`
                            )
                          ) {
                            applyAction(
                              (prev) => cancelSale(prev, s.id),
                              `Venta ${s.numero} anulada.`
                            );
                          }
                        }}
                        className="rounded-md p-1.5 text-rose-500 hover:bg-rose-50"
                        title="Anular venta"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filteredSales.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-xs text-slate-400">
                    No hay ventas que coincidan con el filtro.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Sale Detail Modal */}
      <Modal
        open={Boolean(viewingSale)}
        onClose={() => setViewingSale(null)}
        title={viewingSale ? `Detalle de Venta ${viewingSale.numero}` : ''}
        subtitle={viewingSale ? formatDateTimeNI(viewingSale.fecha) : undefined}
        maxWidth="max-w-2xl"
      >
        {viewingSale && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-3">
              <div>
                <span className="text-[10px] uppercase text-slate-400">Cliente</span>
                <p className="font-semibold text-slate-900">{viewingSale.cliente}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Vendedor</span>
                <p className="font-medium text-slate-800">{viewingSale.usuario}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Estado Pago</span>
                <p className="font-semibold text-slate-900">{viewingSale.estadoPago}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Método de Pago</span>
                <p className="font-medium text-slate-800">{viewingSale.metodoPago}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Cuenta Destino</span>
                <p className="font-medium text-slate-800">
                  {viewingSale.cuentaId
                    ? state.accounts.find((a) => a.id === viewingSale.cuentaId)?.nombre || '—'
                    : 'Crédito (CxC)'}
                </p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Moneda / T.C.</span>
                <p className="font-medium text-slate-800">
                  {viewingSale.moneda} · C$ {viewingSale.tasaCambio.toFixed(4)}
                </p>
              </div>
              <div className="col-span-2 sm:col-span-3">
                <span className="text-[10px] uppercase text-slate-400">Línea de Negocio</span>
                <p className="font-semibold text-[#1E3A8A]">
                  {getBusinessLineNamesForCategoryIds(
                    state,
                    viewingSale.lineas.map((l) => l.categoriaId)
                  ).join(', ') || 'General'}
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                    <th className="py-2 px-3">Producto</th>
                    <th className="py-2 px-3 text-right">Cant.</th>
                    <th className="py-2 px-3 text-right">Precio Unit.</th>
                    <th className="py-2 px-3 text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {viewingSale.lineas.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2 px-3 font-medium text-slate-800">{l.productoNombre}</td>
                      <td className="py-2 px-3 text-right">{l.cantidad}</td>
                      <td className="py-2 px-3 text-right">
                        {formatMoney(l.precioUnitarioNIO, cur, viewingSale.tasaCambio || rate)}
                      </td>
                      <td className="py-2 px-3 text-right font-semibold text-slate-900">
                        {formatMoney(l.subtotalNIO, cur, viewingSale.tasaCambio || rate)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col items-end gap-1 border-t border-slate-200 pt-3">
              <p className="text-slate-600">
                Subtotal: {formatMoney(viewingSale.subtotalNIO, cur, viewingSale.tasaCambio || rate)}
              </p>
              {viewingSale.descuentoNIO > 0 && (
                <p className="text-rose-600">
                  Descuento: -
                  {formatMoney(viewingSale.descuentoNIO, cur, viewingSale.tasaCambio || rate)}
                </p>
              )}
              {viewingSale.deliveryNIO && viewingSale.deliveryNIO > 0 ? (
                <p className="text-[#1E3A8A] font-medium">
                  + Delivery:{' '}
                  {formatMoney(viewingSale.deliveryNIO, cur, viewingSale.tasaCambio || rate)}
                </p>
              ) : null}
              <p className="text-sm font-bold text-slate-900">
                Total: C$ {viewingSale.totalNIO.toFixed(2)} / $ {viewingSale.totalUSD.toFixed(2)}
              </p>
            </div>

            {viewingSale.deliveryDireccion && (
              <p className="rounded-lg bg-blue-50 p-2.5 text-[11px] text-[#1E3A8A]">
                <strong>Dirección Delivery:</strong> {viewingSale.deliveryDireccion}
              </p>
            )}

            {viewingSale.notas && (
              <p className="rounded-lg bg-slate-50 p-2.5 text-[11px] text-slate-600">
                <strong>Notas:</strong> {viewingSale.notas}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const s = viewingSale;
                  setViewingSale(null);
                  setTicketSale(s);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 font-semibold text-[#1E3A8A] hover:bg-blue-50"
              >
                <Printer className="h-3.5 w-3.5" /> Ver Ticket
              </button>
              <button
                type="button"
                onClick={() => setViewingSale(null)}
                className="rounded-lg bg-[#0F172A] px-4 py-2 font-semibold text-white"
              >
                Cerrar
              </button>
            </div>
          </div>
        )}
      </Modal>

      <SaleTicketModal
        sale={ticketSale}
        businessName={state.config.nombreNegocio}
        accounts={state.accounts}
        onClose={() => setTicketSale(null)}
      />
    </div>
  );
};
