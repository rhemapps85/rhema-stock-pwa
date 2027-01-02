import React, { useMemo, useState } from 'react';
import { ArrowRightCircle, Edit2, Eye, Plus, Search, Trash2 } from 'lucide-react';
import { Modal } from '../components/ui/Modal';
import { SearchableSelect } from '../components/ui/SearchableSelect';
import { getBusinessLineNamesForCategoryIds } from '../store/accounting';
import {
  createOrder,
  deleteOrder,
  registerSale,
  updateOrder,
  updateOrderStatus,
  upsertContact,
} from '../store/engine';
import type { ActionResult } from '../store/engine';
import type { AppState, CurrencyCode, Order, OrderStatus, PaymentMethod } from '../types/domain';
import { formatDateNI, formatDateTimeNI, formatMoney, round2 } from '../utils/formatters';

interface Props {
  state: AppState;
  applyAction: (fn: (prev: AppState) => ActionResult, msg?: string) => boolean;
}

const ORDER_STATUSES: OrderStatus[] = [
  'Borrador',
  'Confirmado',
  'En preparación',
  'Listo/Entregado',
  'Cancelado',
];

export const OrdersModule: React.FC<Props> = ({ state, applyAction }) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [viewingOrder, setViewingOrder] = useState<Order | null>(null);
  const [convertOrder, setConvertOrder] = useState<Order | null>(null);
  const [convertDescuentoNIO, setConvertDescuentoNIO] = useState<number>(0);
  const [newClientOpen, setNewClientOpen] = useState(false);
  const [newClientForm, setNewClientForm] = useState({ nombre: '', telefono: '', direccion: '' });
  const [metodoPago, setMetodoPago] = useState<PaymentMethod>('Efectivo');
  const [cuentaId, setCuentaId] = useState(state.accounts[0]?.id || '');
  const [moneda, setMoneda] = useState<CurrencyCode>(state.config.monedaBaseReportes);
  const [tasaCambio, setTasaCambio] = useState<number>(state.config.tasaCambio);

  const [cliente, setCliente] = useState('');
  const [telefono, setTelefono] = useState('');
  const [fechaEntrega, setFechaEntrega] = useState('');
  const [reservarStock, setReservarStock] = useState(true);
  const [selectedProdId, setSelectedProdId] = useState('');
  const [qty, setQty] = useState(1);
  const [lines, setLines] = useState<
    Array<{ productoId: string; nombre: string; cantidad: number; precioUnitarioNIO: number }>
  >([]);

  const { monedaBaseReportes: cur, tasaCambio: rate } = state.config;
  const selectedAccount = state.accounts.find((a) => a.id === cuentaId);
  const usesDifferentCurrency =
    moneda !== 'NIO' || (metodoPago !== 'Crédito' && selectedAccount?.moneda === 'USD');
  const effectiveRate = tasaCambio > 0 ? tasaCambio : rate;
  const convertSubtotalNIO = convertOrder
    ? round2(convertOrder.lineas.reduce((acc, l) => acc + l.subtotalNIO, 0))
    : 0;
  const convertTotalNIO = Math.max(0, round2(convertSubtotalNIO - (convertDescuentoNIO || 0)));

  const clientOptions = useMemo(() => {
    return (state.contacts || [])
      .filter((c) => c.activo && c.tipo !== 'Proveedor')
      .slice()
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }))
      .map((c) => ({
        value: c.nombre,
        label: c.nombre,
        sublabel: c.telefono || undefined,
      }));
  }, [state.contacts]);

  const productOptions = useMemo(() => {
    return state.products
      .filter((p) => p.activo)
      .slice()
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }))
      .map((p) => ({
        value: p.id,
        label: `${p.nombre} (${formatMoney(p.precioVentaNIO, cur, rate)})`,
        sublabel: `${p.sku} · Stock: ${p.stockActual}`,
      }));
  }, [state.products, cur, rate]);

  const addLine = () => {
    const prod = state.products.find((p) => p.id === selectedProdId);
    if (!prod || qty <= 0) return;
    setLines((prev) => [
      ...prev,
      {
        productoId: prod.id,
        nombre: prod.nombre,
        cantidad: qty,
        precioUnitarioNIO: prod.precioVentaNIO,
      },
    ]);
    setSelectedProdId('');
    setQty(1);
  };

  const openNewOrder = () => {
    setEditingOrder(null);
    setCliente('');
    setTelefono('');
    setFechaEntrega('');
    setReservarStock(true);
    setLines([]);
    setModalOpen(true);
  };

  const openEditOrder = (o: Order) => {
    setEditingOrder(o);
    setCliente(o.cliente);
    setTelefono(o.telefono || '');
    setFechaEntrega(o.fechaEntrega || '');
    setReservarStock(o.reservarStock);
    setLines(
      o.lineas.map((l) => ({
        productoId: l.productoId,
        nombre: l.productoNombre,
        cantidad: l.cantidad,
        precioUnitarioNIO: l.precioUnitarioNIO,
      }))
    );
    setModalOpen(true);
  };

  const handleCreateOrder = (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      fecha: editingOrder ? editingOrder.fecha : new Date().toISOString(),
      fechaEntrega: fechaEntrega || undefined,
      cliente,
      telefono,
      reservarStock,
      descuentoNIO: editingOrder ? editingOrder.descuentoNIO : 0,
      lineas: lines.map((l) => ({
        productoId: l.productoId,
        cantidad: l.cantidad,
        precioUnitarioNIO: l.precioUnitarioNIO,
      })),
    };

    const ok = editingOrder
      ? applyAction(
          (prev) => updateOrder(prev, editingOrder.id, payload),
          `Pedido ${editingOrder.numero} actualizado.`
        )
      : applyAction((prev) => createOrder(prev, payload), 'Pedido registrado correctamente.');

    if (ok) {
      setModalOpen(false);
      setEditingOrder(null);
      setCliente('');
      setTelefono('');
      setLines([]);
    }
  };

  const handleConvertToSale = (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertOrder) return;
    const ok = applyAction(
      (prev) =>
        registerSale(prev, {
          fecha: new Date().toISOString(),
          cliente: convertOrder.cliente,
          metodoPago,
          cuentaId: metodoPago === 'Crédito' ? undefined : cuentaId,
          moneda,
          tasaCambio: effectiveRate,
          descuentoNIO: Math.max(0, round2(convertDescuentoNIO || 0)),
          pedidoOrigenId: convertOrder.id,
          lineas: convertOrder.lineas.map((l) => ({
            productoId: l.productoId,
            cantidad: l.cantidad,
            precioUnitarioNIO: l.precioUnitarioNIO,
          })),
        }),
      `Pedido ${convertOrder.numero} convertido a Venta.`
    );
    if (ok) setConvertOrder(null);
  };

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.orders.filter((o) => {
      if (statusFilter !== 'ALL' && o.estado !== statusFilter) return false;
      if (!q) return true;
      return (
        o.numero.toLowerCase().includes(q) ||
        o.cliente.toLowerCase().includes(q) ||
        (o.telefono || '').toLowerCase().includes(q) ||
        o.lineas.some((l) => l.productoNombre.toLowerCase().includes(q))
      );
    });
  }, [state.orders, search, statusFilter]);

  return (
    <div className="space-y-5">
      <div className="sticky top-[57px] sm:top-[61px] z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white/95 backdrop-blur px-4 py-2.5 shadow-sm">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Pedidos / Preventas / Encargos</h2>
          <p className="text-xs text-slate-500">
            Reserva stock opcional y convierte a Venta/Factura con 1 clic
          </p>
        </div>
        <button
          type="button"
          onClick={openNewOrder}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0F172A]"
        >
          <Plus className="h-4 w-4" /> Nuevo Pedido
        </button>
      </div>

      {/* Buscador y filtro de estado */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-12 text-xs">
        <div className="relative sm:col-span-8">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar pedido por No., cliente, teléfono o producto..."
            className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 focus:border-[#1E3A8A] focus:outline-none"
          />
        </div>
        <div className="sm:col-span-4 flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2"
          >
            <option value="ALL">Todos los estados</option>
            {ORDER_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">No.</th>
                <th className="py-3 px-4">Cliente</th>
                <th className="py-3 px-4">Línea</th>
                <th className="py-3 px-4">Entrega</th>
                <th className="py-3 px-4">Reserva</th>
                <th className="py-3 px-4">Estado</th>
                <th className="py-3 px-4 text-right">Total</th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    No se encontraron pedidos con el filtro actual.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((o) => (
                <tr key={o.id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-4 font-mono font-semibold text-slate-800">{o.numero}</td>
                  <td className="py-2.5 px-4">
                    <p className="font-medium text-slate-900">{o.cliente}</p>
                    {o.telefono && <p className="text-[11px] text-slate-400">{o.telefono}</p>}
                  </td>
                  <td className="py-2.5 px-4">
                    <span className="inline-block rounded bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-[#1E3A8A]">
                      {getBusinessLineNamesForCategoryIds(
                        state,
                        o.lineas.map((l) => l.categoriaId)
                      ).join(', ') || 'General'}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-slate-600">
                    {o.fechaEntrega ? formatDateNI(o.fechaEntrega) : '—'}
                  </td>
                  <td className="py-2.5 px-4">
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                      {o.reservarStock ? 'Stock reservado' : 'Sin reserva'}
                    </span>
                  </td>
                  <td className="py-2.5 px-4">
                    <select
                      disabled={Boolean(o.ventaIdGenerada)}
                      value={o.estado}
                      onChange={(e) =>
                        applyAction(
                          (prev) => updateOrderStatus(prev, o.id, e.target.value as OrderStatus),
                          'Estado actualizado.'
                        )
                      }
                      className="rounded-md border border-slate-200 px-2 py-1 text-[11px] disabled:bg-slate-100"
                    >
                      {ORDER_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2.5 px-4 text-right font-semibold text-slate-900">
                    {formatMoney(o.totalNIO, cur, rate)}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setViewingOrder(o)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-[#1E3A8A] hover:bg-blue-50"
                        title="Consultar detalle del pedido"
                      >
                        <Eye className="h-3 w-3" /> Ver
                      </button>
                      {o.ventaIdGenerada ? (
                        <span className="text-[11px] font-semibold text-emerald-700 ml-1">
                          Facturado ({o.ventaIdGenerada})
                        </span>
                      ) : (
                        <>
                          {o.estado !== 'Cancelado' && (
                            <button
                              type="button"
                              onClick={() => {
                                setConvertOrder(o);
                                setConvertDescuentoNIO(o.descuentoNIO || 0);
                                setTasaCambio(rate);
                              }}
                              className="inline-flex items-center gap-1 rounded-md bg-[#1E3A8A] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0F172A]"
                            >
                              <ArrowRightCircle className="h-3.5 w-3.5" /> Facturar
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditOrder(o)}
                            className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                            title="Editar pedido"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm(`¿Eliminar el pedido ${o.numero}? Se liberará cualquier stock reservado.`)) {
                                applyAction((prev) => deleteOrder(prev, o.id), `Pedido ${o.numero} eliminado.`);
                              }
                            }}
                            className="rounded-md p-1.5 text-rose-500 hover:bg-rose-50"
                            title="Eliminar pedido"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      </div>

      {/* New / Edit Order Modal */}
      <Modal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingOrder(null);
        }}
        title={editingOrder ? `Editar Pedido ${editingOrder.numero}` : 'Nuevo Pedido / Preventa'}
      >
        <form onSubmit={handleCreateOrder} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="font-medium text-slate-700">Cliente *</label>
                <div className="w-full sm:w-56">
                  <SearchableSelect
                    value=""
                    onChange={(val) => {
                      const chosen = (state.contacts || []).find((c) => c.nombre === val);
                      if (chosen) {
                        setCliente(chosen.nombre);
                        if (chosen.telefono) setTelefono(chosen.telefono);
                      }
                    }}
                    options={clientOptions}
                    placeholder="Buscar o crear cliente..."
                    searchPlaceholder="Buscar cliente..."
                    emptyText="Sin clientes coincidentes"
                    onCreateNew={() => {
                      setNewClientForm({ nombre: '', telefono: '', direccion: '' });
                      setNewClientOpen(true);
                    }}
                    createNewLabel="+ Nuevo cliente..."
                  />
                </div>
              </div>
              <input
                required
                value={cliente}
                onChange={(e) => setCliente(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Teléfono</label>
              <input
                value={telefono}
                onChange={(e) => setTelefono(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Fecha de entrega</label>
              <input
                type="date"
                value={fechaEntrega}
                onChange={(e) => setFechaEntrega(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <label className="flex items-center gap-2 pt-1 sm:pt-5 text-slate-700">
              <input
                type="checkbox"
                checked={reservarStock}
                onChange={(e) => setReservarStock(e.target.checked)}
              />
              Reservar stock inmediatamente
            </label>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
            <div className="flex flex-col sm:flex-row gap-2">
              <SearchableSelect
                value={selectedProdId}
                onChange={(val) => setSelectedProdId(val)}
                options={productOptions}
                placeholder="Buscar y seleccionar producto..."
                searchPlaceholder="Buscar por nombre o SKU..."
                emptyText="No se encontraron productos"
                className="w-full sm:flex-1 sm:min-w-0"
              />
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="1"
                  value={qty}
                  onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
                  className="flex-1 sm:w-20 sm:flex-none rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-center"
                  aria-label="Cantidad"
                />
                <button
                  type="button"
                  onClick={addLine}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#0F172A] px-3.5 py-2 font-semibold text-white whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" /> Agregar
                </button>
              </div>
            </div>
            {lines.map((l, idx) => (
              <div
                key={`${l.productoId}-${idx}`}
                className="rounded-lg bg-white p-2.5 border border-slate-200 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium text-slate-900 leading-snug">{l.nombre}</span>
                  <button
                    type="button"
                    onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                    className="shrink-0 rounded p-1 text-rose-500 hover:bg-rose-50"
                    title="Quitar ítem"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setLines((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, cantidad: Math.max(1, item.cantidad - 1) } : item
                          )
                        )
                      }
                      className="h-7 w-7 rounded border border-slate-200 bg-slate-50 font-bold text-slate-700 hover:bg-slate-100"
                    >
                      -
                    </button>
                    <input
                      type="number"
                      min="1"
                      value={l.cantidad}
                      onChange={(e) => {
                        const val = Math.max(1, Number(e.target.value) || 1);
                        setLines((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, cantidad: val } : item))
                        );
                      }}
                      className="h-7 w-14 rounded border border-slate-200 px-1.5 text-center font-mono"
                      aria-label="Cantidad de línea"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setLines((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, cantidad: item.cantidad + 1 } : item
                          )
                        )
                      }
                      className="h-7 w-7 rounded border border-slate-200 bg-slate-50 font-bold text-slate-700 hover:bg-slate-100"
                    >
                      +
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-[11px] text-slate-500">Precio:</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={l.precioUnitarioNIO}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        setLines((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, precioUnitarioNIO: val } : item
                          )
                        );
                      }}
                      className="h-7 w-20 rounded border border-slate-200 px-2 text-right font-mono"
                      aria-label="Precio unitario"
                    />
                    <span className="font-mono font-semibold text-slate-800">
                      {formatMoney(round2(l.cantidad * l.precioUnitarioNIO), cur, rate)}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={lines.length === 0}
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white disabled:opacity-40"
            >
              Crear Pedido
            </button>
          </div>
        </form>
      </Modal>

      {/* Convert Order to Sale Modal */}
      <Modal
        open={Boolean(convertOrder)}
        onClose={() => setConvertOrder(null)}
        title={`Convertir Pedido ${convertOrder?.numero || ''} a Venta`}
        subtitle={`Cliente: ${convertOrder?.cliente || ''} · Total: ${
          convertOrder ? formatMoney(convertTotalNIO, cur, effectiveRate) : ''
        }`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleConvertToSale} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Método de Pago</label>
              <select
                value={metodoPago}
                onChange={(e) => setMetodoPago(e.target.value as PaymentMethod)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              >
                <option value="Efectivo">Efectivo</option>
                <option value="Transferencia">Transferencia</option>
                <option value="Crédito">Crédito (CxC)</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Moneda Doc.</label>
              <select
                value={moneda}
                onChange={(e) => setMoneda(e.target.value as CurrencyCode)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              >
                <option value="NIO">Córdobas (C$)</option>
                <option value="USD">Dólares ($)</option>
              </select>
            </div>
          </div>
          {metodoPago !== 'Crédito' && (
            <div>
              <label className="block font-medium text-slate-700 mb-1">Cuenta Destino</label>
              <select
                value={cuentaId}
                onChange={(e) => setCuentaId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              >
                {state.accounts
                  .filter((a) => a.activo)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.nombre} ({a.moneda})
                    </option>
                  ))}
              </select>
            </div>
          )}
          <div>
            <label className="block font-medium text-slate-700 mb-1">Descuento (C$)</label>
            <input
              type="number"
              min="0"
              max={convertSubtotalNIO}
              step="0.01"
              value={convertDescuentoNIO}
              onChange={(e) => setConvertDescuentoNIO(Math.max(0, Number(e.target.value) || 0))}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono"
            />
          </div>
          {convertOrder && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 space-y-1">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal pedido:</span>
                <span>{formatMoney(convertSubtotalNIO, cur, effectiveRate)}</span>
              </div>
              {convertDescuentoNIO > 0 && (
                <div className="flex justify-between text-rose-600">
                  <span>Descuento:</span>
                  <span>-{formatMoney(convertDescuentoNIO, cur, effectiveRate)}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-slate-900 border-t border-slate-200 pt-1">
                <span>Total a facturar:</span>
                <span>{formatMoney(convertTotalNIO, cur, effectiveRate)}</span>
              </div>
            </div>
          )}
          {usesDifferentCurrency && convertOrder && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 space-y-1">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-amber-900">
                  T.C. pactado (C$ por $1)
                </label>
                <span className="text-[10px] text-amber-700">
                  Equiv: {formatMoney(convertTotalNIO, 'USD', effectiveRate)}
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
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setConvertOrder(null)}
              className="rounded-lg border border-slate-200 px-4 py-2"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white"
            >
              Facturar Ahora
            </button>
          </div>
        </form>
      </Modal>

      {/* Order Detail Modal */}
      <Modal
        open={Boolean(viewingOrder)}
        onClose={() => setViewingOrder(null)}
        title={viewingOrder ? `Detalle de Pedido ${viewingOrder.numero}` : ''}
        subtitle={viewingOrder ? formatDateTimeNI(viewingOrder.fecha) : undefined}
        maxWidth="max-w-2xl"
      >
        {viewingOrder && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-3">
              <div>
                <span className="text-[10px] uppercase text-slate-400">Cliente</span>
                <p className="font-semibold text-slate-900">{viewingOrder.cliente}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Teléfono</span>
                <p className="font-medium text-slate-800">{viewingOrder.telefono || '—'}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Estado</span>
                <p className="font-semibold text-slate-900">{viewingOrder.estado}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Fecha Entrega</span>
                <p className="font-medium text-slate-800">
                  {viewingOrder.fechaEntrega ? formatDateNI(viewingOrder.fechaEntrega) : '—'}
                </p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Inventario</span>
                <p className="font-medium text-slate-800">
                  {viewingOrder.reservarStock ? 'Stock reservado' : 'Sin reserva'}
                </p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Venta Generada</span>
                <p className="font-medium text-slate-800">
                  {viewingOrder.ventaIdGenerada || 'Pendiente'}
                </p>
              </div>
              <div className="col-span-2 sm:col-span-3">
                <span className="text-[10px] uppercase text-slate-400">Línea de Negocio</span>
                <p className="font-semibold text-[#1E3A8A]">
                  {getBusinessLineNamesForCategoryIds(
                    state,
                    viewingOrder.lineas.map((l) => l.categoriaId)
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
                  {viewingOrder.lineas.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2 px-3 font-medium text-slate-800">{l.productoNombre}</td>
                      <td className="py-2 px-3 text-right">{l.cantidad}</td>
                      <td className="py-2 px-3 text-right">
                        {formatMoney(l.precioUnitarioNIO, cur, rate)}
                      </td>
                      <td className="py-2 px-3 text-right font-semibold text-slate-900">
                        {formatMoney(l.subtotalNIO, cur, rate)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col items-end gap-1 border-t border-slate-200 pt-3">
              {viewingOrder.descuentoNIO > 0 && (
                <>
                  <p className="text-slate-600">
                    Subtotal:{' '}
                    {formatMoney(viewingOrder.totalNIO + viewingOrder.descuentoNIO, cur, rate)}
                  </p>
                  <p className="text-rose-600">
                    Descuento: -{formatMoney(viewingOrder.descuentoNIO, cur, rate)}
                  </p>
                </>
              )}
              <p className="text-sm font-bold text-slate-900">
                Total: C$ {viewingOrder.totalNIO.toFixed(2)} / $ {viewingOrder.totalUSD.toFixed(2)}
              </p>
            </div>

            {viewingOrder.notas && (
              <p className="rounded-lg bg-slate-50 p-2.5 text-[11px] text-slate-600">
                <strong>Notas:</strong> {viewingOrder.notas}
              </p>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setViewingOrder(null)}
                className="rounded-lg bg-[#0F172A] px-4 py-2 font-semibold text-white"
              >
                Cerrar
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Nuevo Cliente Modal */}
      <Modal
        open={newClientOpen}
        onClose={() => setNewClientOpen(false)}
        title="Nuevo Cliente"
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const ok = applyAction(
              (prev) =>
                upsertContact(prev, {
                  tipo: 'Cliente',
                  nombre: newClientForm.nombre,
                  telefono: newClientForm.telefono,
                  direccion: newClientForm.direccion,
                  activo: true,
                }),
              'Cliente creado y seleccionado.'
            );
            if (ok) {
              setCliente(newClientForm.nombre.trim());
              if (newClientForm.telefono.trim()) {
                setTelefono(newClientForm.telefono.trim());
              }
              setNewClientOpen(false);
            }
          }}
          className="space-y-3 text-xs"
        >
          <div>
            <label className="block font-medium text-slate-700 mb-1">Nombre *</label>
            <input
              required
              value={newClientForm.nombre}
              onChange={(e) => setNewClientForm((f) => ({ ...f, nombre: e.target.value }))}
              placeholder="Ej. María López"
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Teléfono</label>
            <input
              value={newClientForm.telefono}
              onChange={(e) => setNewClientForm((f) => ({ ...f, telefono: e.target.value }))}
              placeholder="Ej. 8888-0000"
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Dirección</label>
            <input
              value={newClientForm.direccion}
              onChange={(e) => setNewClientForm((f) => ({ ...f, direccion: e.target.value }))}
              placeholder="Dirección del cliente..."
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setNewClientOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white"
            >
              Guardar y Seleccionar
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
