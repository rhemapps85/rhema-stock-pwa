import React, { useMemo, useState } from 'react';
import { CheckCircle2, Edit2, Minus, Plus, Search, ShoppingCart, Trash2, X } from 'lucide-react';
import { cancelSale, registerSale, updateSale } from '../store/engine';
import type { ActionResult } from '../store/engine';
import type { AppState, CurrencyCode, PaymentMethod, Sale } from '../types/domain';
import {
  formatDateTimeNI,
  formatMoney,
  getAvailableStock,
  round2,
} from '../utils/formatters';

interface Props {
  state: AppState;
  applyAction: (fn: (prev: AppState) => ActionResult, msg?: string) => boolean;
}

interface CartLine {
  productoId: string;
  nombre: string;
  precioUnitarioNIO: number;
  cantidad: number;
}

export const SalesPosModule: React.FC<Props> = ({ state, applyAction }) => {
  const [editingSale, setEditingSale] = useState<Sale | null>(null);
  const [catTab, setCatTab] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [cliente, setCliente] = useState('Consumidor Final');
  const [metodoPago, setMetodoPago] = useState<PaymentMethod>('Efectivo');
  const [cuentaId, setCuentaId] = useState(state.accounts[0]?.id || '');
  const [moneda, setMoneda] = useState<CurrencyCode>(state.config.monedaBaseReportes);
  const [tasaCambio, setTasaCambio] = useState<number>(state.config.tasaCambio);
  const [descuentoNIO, setDescuentoNIO] = useState(0);
  const [fechaVencimiento, setFechaVencimiento] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 15);
    return d.toISOString().slice(0, 10);
  });
  const [allowNegativeOverride, setAllowNegativeOverride] = useState(false);

  const { monedaBaseReportes: cur, tasaCambio: rate } = state.config;
  const selectedAccount = state.accounts.find((a) => a.id === cuentaId);
  const usesDifferentCurrency =
    moneda !== 'NIO' || (metodoPago !== 'Crédito' && selectedAccount?.moneda === 'USD');
  const effectiveRate = tasaCambio > 0 ? tasaCambio : rate;
  const catMap = useMemo(() => new Map(state.categories.map((c) => [c.id, c])), [state.categories]);

  const activeProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.products.filter((p) => {
      if (!p.activo) return false;
      if (catTab !== 'ALL' && p.categoriaId !== catTab) return false;
      if (q && !p.nombre.toLowerCase().includes(q) && !p.sku.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [state.products, catTab, search]);

  const addToCart = (p: (typeof state.products)[number]) => {
    setCart((prev) => {
      const existing = prev.find((i) => i.productoId === p.id);
      if (existing) {
        return prev.map((i) =>
          i.productoId === p.id ? { ...i, cantidad: i.cantidad + 1 } : i
        );
      }
      return [
        ...prev,
        {
          productoId: p.id,
          nombre: p.nombre,
          precioUnitarioNIO: p.precioVentaNIO,
          cantidad: 1,
        },
      ];
    });
  };

  const updateQty = (productoId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) => (i.productoId === productoId ? { ...i, cantidad: i.cantidad + delta } : i))
        .filter((i) => i.cantidad > 0)
    );
  };

  const subtotalNIO = round2(
    cart.reduce((acc, l) => acc + l.cantidad * l.precioUnitarioNIO, 0)
  );
  const totalNIO = Math.max(0, round2(subtotalNIO - (descuentoNIO || 0)));

  const resetCart = () => {
    setEditingSale(null);
    setCart([]);
    setDescuentoNIO(0);
    setCliente('Consumidor Final');
    setTasaCambio(state.config.tasaCambio);
    setAllowNegativeOverride(false);
  };

  const openEditSale = (s: Sale) => {
    setEditingSale(s);
    setCliente(s.cliente);
    setMetodoPago(s.metodoPago);
    setCuentaId(s.cuentaId || state.accounts[0]?.id || '');
    setMoneda(s.moneda);
    setTasaCambio(s.tasaCambio || state.config.tasaCambio);
    setDescuentoNIO(s.descuentoNIO || 0);
    setCart(
      s.lineas.map((l) => ({
        productoId: l.productoId,
        nombre: l.productoNombre,
        precioUnitarioNIO: l.precioUnitarioNIO,
        cantidad: l.cantidad,
      }))
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCheckout = (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      fecha: editingSale ? editingSale.fecha : new Date().toISOString(),
      cliente,
      metodoPago,
      cuentaId: metodoPago === 'Crédito' ? undefined : cuentaId,
      moneda,
      tasaCambio: effectiveRate,
      descuentoNIO,
      fechaVencimiento: metodoPago === 'Crédito' ? fechaVencimiento : undefined,
      allowNegativeStockOverride: allowNegativeOverride,
      lineas: cart.map((c) => ({
        productoId: c.productoId,
        cantidad: c.cantidad,
        precioUnitarioNIO: c.precioUnitarioNIO,
      })),
    };

    const ok = editingSale
      ? applyAction(
          (prev) => updateSale(prev, editingSale.id, payload),
          `Venta ${editingSale.numero} actualizada.`
        )
      : applyAction(
          (prev) => registerSale(prev, payload),
          'Venta registrada correctamente.'
        );
    if (ok) resetCart();
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Product Picker */}
        <div className="space-y-4 lg:col-span-7">
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar producto en POS por nombre o SKU..."
                className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-xs focus:border-[#1E3A8A] focus:outline-none"
              />
            </div>
            {/* Category Chips */}
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setCatTab('ALL')}
                className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
                  catTab === 'ALL'
                    ? 'bg-[#0F172A] text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Todos
              </button>
              {state.categories
                .filter((c) => c.estado === 'Activa')
                .map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCatTab(c.id)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
                      catTab === c.id
                        ? 'bg-[#1E3A8A] text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: catTab === c.id ? '#fff' : c.color }}
                    />
                    {c.nombre}
                  </button>
                ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {activeProducts.map((p) => {
              const cat = catMap.get(p.categoriaId);
              const avail = getAvailableStock(p);
              const blocked = avail <= 0 && !cat?.permitirVentaSinStock;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => addToCart(p)}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3.5 text-left transition-all hover:border-[#1E3A8A] hover:shadow-sm active:scale-[0.99]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] text-slate-400">{p.sku}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          blocked
                            ? 'bg-rose-50 text-rose-700'
                            : avail <= p.stockMinimo
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        Disp: {avail}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center gap-2.5">
                      {p.imagenUrl && (
                        <img
                          src={p.imagenUrl}
                          alt={p.nombre}
                          className="h-11 w-11 shrink-0 rounded-lg border border-slate-200 object-cover"
                        />
                      )}
                      <p className="text-xs font-semibold text-slate-900 line-clamp-2">
                        {p.nombre}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2">
                    <span className="text-xs font-bold text-[#1E3A8A]">
                      {formatMoney(p.precioVentaNIO, cur, rate)}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                      <Plus className="h-3 w-3" /> Agregar
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Cart & Checkout */}
        <form
          onSubmit={handleCheckout}
          className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 lg:col-span-5 h-fit sticky top-20"
        >
          <div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <ShoppingCart className="h-4 w-4 text-[#1E3A8A]" />
                <h3 className="text-sm font-semibold text-slate-900">
                  {editingSale ? `Editando ${editingSale.numero}` : 'Carrito de Venta'}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                {editingSale && (
                  <button
                    type="button"
                    onClick={resetCart}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 hover:bg-amber-100"
                  >
                    <X className="h-3 w-3" /> Cancelar edición
                  </button>
                )}
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                  {cart.reduce((a, b) => a + b.cantidad, 0)} ítems
                </span>
              </div>
            </div>

            {cart.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">
                Selecciona productos de la izquierda para iniciar la venta.
              </p>
            ) : (
              <div className="my-3 max-h-60 space-y-2 overflow-y-auto pr-1">
                {cart.map((item) => (
                  <div
                    key={item.productoId}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-slate-800 truncate">{item.nombre}</p>
                      <p className="text-[11px] text-slate-500">
                        {formatMoney(item.precioUnitarioNIO, cur, rate)} c/u
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateQty(item.productoId, -1)}
                        className="rounded border border-slate-200 bg-white p-1 hover:bg-slate-100"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-6 text-center font-semibold">{item.cantidad}</span>
                      <button
                        type="button"
                        onClick={() => updateQty(item.productoId, 1)}
                        className="rounded border border-slate-200 bg-white p-1 hover:bg-slate-100"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setCart((prev) => prev.filter((x) => x.productoId !== item.productoId))
                        }
                        className="ml-1 text-rose-500 hover:text-rose-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-3 border-t border-slate-100 pt-3 text-xs">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-medium text-slate-700">Cliente</label>
                  {(state.contacts || []).some((c) => c.activo && c.tipo !== 'Proveedor') && (
                    <select
                      value=""
                      onChange={(e) => {
                        if (e.target.value) setCliente(e.target.value);
                      }}
                      className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-[#1E3A8A]"
                    >
                      <option value="">Elegir cliente guardado...</option>
                      <option value="Consumidor Final">Consumidor Final</option>
                      {(state.contacts || [])
                        .filter((c) => c.activo && c.tipo !== 'Proveedor')
                        .map((c) => (
                          <option key={c.id} value={c.nombre}>
                            {c.nombre}
                          </option>
                        ))}
                    </select>
                  )}
                </div>
                <input
                  value={cliente}
                  onChange={(e) => setCliente(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Método de Pago</label>
                  <select
                    value={metodoPago}
                    onChange={(e) => setMetodoPago(e.target.value as PaymentMethod)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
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
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                  >
                    <option value="NIO">Córdobas (C$)</option>
                    <option value="USD">Dólares ($)</option>
                  </select>
                </div>
              </div>

              {metodoPago !== 'Crédito' ? (
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Cuenta / Caja Destino</label>
                  <select
                    value={cuentaId}
                    onChange={(e) => setCuentaId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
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
              ) : (
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Fecha Vencimiento CxC
                  </label>
                  <input
                    type="date"
                    value={fechaVencimiento}
                    onChange={(e) => setFechaVencimiento(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                  />
                </div>
              )}

              {usesDifferentCurrency && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="font-semibold text-amber-900">
                      T.C. pactado (C$ por $1)
                    </label>
                    <span className="text-[10px] text-amber-700">
                      Base: C$ {rate.toFixed(4)}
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
                <label className="block font-medium text-slate-700 mb-1">Descuento (C$)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={descuentoNIO}
                  onChange={(e) => setDescuentoNIO(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                />
              </div>

              {state.config.rolActual === 'Administrador' && (
                <label className="flex items-center gap-2 text-[11px] text-amber-800">
                  <input
                    type="checkbox"
                    checked={allowNegativeOverride}
                    onChange={(e) => setAllowNegativeOverride(e.target.checked)}
                  />
                  Permitir stock negativo (permiso Administrador)
                </label>
              )}
            </div>
          </div>

          <div className="mt-4 border-t border-slate-200 pt-3 space-y-2">
            <div className="flex justify-between text-xs text-slate-600">
              <span>Subtotal</span>
              <span>{formatMoney(subtotalNIO, cur, effectiveRate)}</span>
            </div>
            <div className="flex justify-between text-base font-bold text-slate-900">
              <span>Total a Cobrar</span>
              <span>{formatMoney(totalNIO, cur, effectiveRate)}</span>
            </div>
            <p className="text-right text-[11px] text-slate-500">
              Equivalente: {formatMoney(totalNIO, cur === 'NIO' ? 'USD' : 'NIO', effectiveRate)}
              {usesDifferentCurrency ? ` (T.C. ${effectiveRate})` : ''}
            </p>
            {metodoPago !== 'Crédito' && selectedAccount && usesDifferentCurrency && (
              <p className="text-right text-[11px] font-medium text-[#1E3A8A]">
                Entra a {selectedAccount.nombre}:{' '}
                {formatMoney(totalNIO, selectedAccount.moneda, effectiveRate)}
              </p>
            )}
            <button
              type="submit"
              disabled={cart.length === 0}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#1E3A8A] py-2.5 text-xs font-semibold text-white hover:bg-[#0F172A] disabled:opacity-40 transition-colors"
            >
              <CheckCircle2 className="h-4 w-4" />{' '}
              {editingSale ? `Guardar Cambios (${editingSale.numero})` : 'Confirmar Venta'}
            </button>
          </div>
        </form>
      </div>

      {/* Recent Sales Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold text-slate-900 mb-3">Historial Reciente de Ventas</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-2.5 pr-3">No.</th>
                <th className="py-2.5 px-3">Fecha</th>
                <th className="py-2.5 px-3">Cliente</th>
                <th className="py-2.5 px-3">Método</th>
                <th className="py-2.5 px-3">Estado Pago</th>
                <th className="py-2.5 px-3 text-right">Total</th>
                <th className="py-2.5 pl-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {state.sales.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 pr-3 font-mono font-semibold text-slate-800">{s.numero}</td>
                  <td className="py-2.5 px-3 text-slate-600">{formatDateTimeNI(s.fecha)}</td>
                  <td className="py-2.5 px-3 font-medium text-slate-800">{s.cliente}</td>
                  <td className="py-2.5 px-3 text-slate-600">{s.metodoPago}</td>
                  <td className="py-2.5 px-3">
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
                  <td className="py-2.5 px-3 text-right font-semibold text-slate-900">
                    {formatMoney(s.totalNIO, cur, rate)}
                  </td>
                  <td className="py-2.5 pl-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditSale(s)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                        title="Editar venta"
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
                            if (editingSale?.id === s.id) resetCart();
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
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
