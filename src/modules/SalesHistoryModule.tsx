import React, { useMemo, useState } from 'react';
import { Edit2, History, Search, Trash2 } from 'lucide-react';
import { cancelSale } from '../store/engine';
import type { ActionResult } from '../store/engine';
import type { AppState, Sale } from '../types/domain';
import { formatDateTimeNI, formatMoney, round2 } from '../utils/formatters';

interface Props {
  state: AppState;
  applyAction: (fn: (prev: AppState) => ActionResult, msg?: string) => boolean;
  onEditSale: (sale: Sale) => void;
}

export const SalesHistoryModule: React.FC<Props> = ({ state, applyAction, onEditSale }) => {
  const [search, setSearch] = useState('');
  const [metodoFilter, setMetodoFilter] = useState<string>('ALL');
  const [estadoFilter, setEstadoFilter] = useState<string>('ALL');

  const { monedaBaseReportes: cur, tasaCambio: rate } = state.config;

  const filteredSales = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.sales.filter((s) => {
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
  }, [state.sales, search, metodoFilter, estadoFilter]);

  const totalMostradoNIO = useMemo(
    () => round2(filteredSales.reduce((acc, s) => acc + s.totalNIO, 0)),
    [filteredSales]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <History className="h-4 w-4 text-[#1E3A8A]" /> Historial de Ventas
          </h2>
          <p className="text-xs text-slate-500">
            Consulta, busca, edita o anula ventas registradas
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs">
          <span className="text-slate-500">{filteredSales.length} ventas · Total: </span>
          <span className="font-bold text-[#1E3A8A]">
            {formatMoney(totalMostradoNIO, cur, rate)}
          </span>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-12 text-xs">
        <div className="relative sm:col-span-6">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por No. venta, cliente, vendedor o producto..."
            className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 focus:border-[#1E3A8A] focus:outline-none"
          />
        </div>
        <select
          value={metodoFilter}
          onChange={(e) => setMetodoFilter(e.target.value)}
          className="sm:col-span-3 rounded-lg border border-slate-200 px-3 py-2 bg-white"
        >
          <option value="ALL">Todos los métodos</option>
          <option value="Efectivo">Efectivo</option>
          <option value="Transferencia">Transferencia</option>
          <option value="Crédito">Crédito (CxC)</option>
        </select>
        <select
          value={estadoFilter}
          onChange={(e) => setEstadoFilter(e.target.value)}
          className="sm:col-span-3 rounded-lg border border-slate-200 px-3 py-2 bg-white"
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
                  </td>
                  <td className="py-2.5 px-4 text-slate-600 max-w-[220px]">
                    <span className="line-clamp-2">
                      {s.lineas.map((l) => `${l.cantidad}x ${l.productoNombre}`).join(', ')}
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
                  <td colSpan={8} className="py-10 text-center text-xs text-slate-400">
                    No hay ventas que coincidan con el filtro.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
