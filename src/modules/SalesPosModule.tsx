import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Minus,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  Truck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AvailableStockModal } from '../components/AvailableStockModal';
import { SaleTicketModal } from '../components/SaleTicketModal';
import { Modal } from '../components/ui/Modal';
import { SearchableSelect } from '../components/ui/SearchableSelect';
import { registerSale, updateSale, upsertCategory, upsertContact } from '../store/engine';
import type { ActionResult } from '../store/engine';
import type { AppState, CurrencyCode, PaymentMethod, Sale } from '../types/domain';
import { formatMoney, getAvailableStock, round2 } from '../utils/formatters';

interface Props {
  state: AppState;
  applyAction: (fn: (prev: AppState) => ActionResult, msg?: string) => boolean;
  saleToEdit?: Sale | null;
  onClearSaleToEdit?: () => void;
}

interface CartLine {
  productoId: string;
  nombre: string;
  precioUnitarioNIO: number;
  cantidad: number;
}

export const SalesPosModule: React.FC<Props> = ({
  state,
  applyAction,
  saleToEdit,
  onClearSaleToEdit,
}) => {
  const [editingSale, setEditingSale] = useState<Sale | null>(null);
  const [ticketSale, setTicketSale] = useState<Sale | null>(null);
  const [newClientOpen, setNewClientOpen] = useState(false);
  const [newClientForm, setNewClientForm] = useState({ nombre: '', telefono: '', direccion: '' });
  const [newCatOpen, setNewCatOpen] = useState(false);
  const [newCatForm, setNewCatForm] = useState({
    nombre: '',
    prefijoSku: '',
    stockMinimoDefault: 5,
    permitirVentaSinStock: false,
  });
  const [availableModalOpen, setAvailableModalOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [catTab, setCatTab] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [cliente, setCliente] = useState('Consumidor Final');
  const [metodoPago, setMetodoPago] = useState<PaymentMethod>('Efectivo');
  const [cuentaId, setCuentaId] = useState(state.accounts[0]?.id || '');
  const [moneda, setMoneda] = useState<CurrencyCode>(state.config.monedaBaseReportes);
  const [tasaCambio, setTasaCambio] = useState<number>(state.config.tasaCambio);
  const [descuentoNIO, setDescuentoNIO] = useState(0);
  const [hasDelivery, setHasDelivery] = useState(false);
  const [deliveryNIO, setDeliveryNIO] = useState(0);
  const [deliveryDireccion, setDeliveryDireccion] = useState('');
  const [deliveryCuentaId, setDeliveryCuentaId] = useState('');
  const [fechaVencimiento, setFechaVencimiento] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 15);
    return d.toISOString().slice(0, 10);
  });
  const [allowNegativeOverride, setAllowNegativeOverride] = useState(false);
  const [posMuted, setPosMuted] = useState<boolean>(() => {
    try {
      return localStorage.getItem('rhema_pos_muted') === '1';
    } catch {
      return false;
    }
  });
  const audioCtxRef = useRef<AudioContext | null>(null);

  const togglePosMuted = () => {
    setPosMuted((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('rhema_pos_muted', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const playPosFeedback = () => {
    if (posMuted) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(20);
      }
    } catch {
      // ignore vibration errors
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(1174.66, now + 0.045);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.08);
    } catch {
      // ignore audio errors
    }
  };

  const playPosWarning = () => {
    if (posMuted) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([40, 40, 40]);
      }
    } catch {
      // ignore vibration errors
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(210, now + 0.14);
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.17);
    } catch {
      // ignore audio errors
    }
  };

  const { monedaBaseReportes: cur, tasaCambio: rate } = state.config;
  const selectedAccount = state.accounts.find((a) => a.id === cuentaId);
  const usesDifferentCurrency =
    moneda !== 'NIO' || (metodoPago !== 'Crédito' && selectedAccount?.moneda === 'USD');
  const effectiveRate = tasaCambio > 0 ? tasaCambio : rate;
  const catMap = useMemo(() => new Map(state.categories.map((c) => [c.id, c])), [state.categories]);
  const cartQtyMap = useMemo(() => new Map(cart.map((c) => [c.productoId, c.cantidad])), [cart]);
  const productMap = useMemo(
    () => new Map(state.products.map((p) => [p.id, p])),
    [state.products]
  );
  const editingSaleQtyMap = useMemo(() => {
    const m = new Map<string, number>();
    if (editingSale) {
      for (const l of editingSale.lineas) {
        m.set(l.productoId, (m.get(l.productoId) || 0) + l.cantidad);
      }
    }
    return m;
  }, [editingSale]);

  const getMaxQtyForProduct = (p: (typeof state.products)[number]): number => {
    const cat = catMap.get(p.categoriaId);
    if (cat?.permitirVentaSinStock || allowNegativeOverride) return Infinity;
    return Math.max(0, getAvailableStock(p) + (editingSaleQtyMap.get(p.id) || 0));
  };

  const clientOptions = useMemo(() => {
    const sorted = (state.contacts || [])
      .filter((c) => c.activo && c.tipo !== 'Proveedor')
      .slice()
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }))
      .map((c) => ({
        value: c.nombre,
        label: c.nombre,
        sublabel: c.telefono || undefined,
      }));
    return [{ value: 'Consumidor Final', label: 'Consumidor Final' }, ...sorted];
  }, [state.contacts]);

  const activeProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.products
      .filter((p) => {
        if (!p.activo) return false;
        const cat = catMap.get(p.categoriaId);
        if (getAvailableStock(p) <= 0 && !cat?.permitirVentaSinStock) return false;
        if (catTab !== 'ALL' && p.categoriaId !== catTab) return false;
        if (q && !p.nombre.toLowerCase().includes(q) && !p.sku.toLowerCase().includes(q)) return false;
        return true;
      })
      .slice()
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));
  }, [state.products, catMap, catTab, search]);

  const addToCart = (p: (typeof state.products)[number]) => {
    const currentQty = cartQtyMap.get(p.id) || 0;
    const maxQty = getMaxQtyForProduct(p);
    if (currentQty >= maxQty) {
      playPosWarning();
      return;
    }
    playPosFeedback();
    setCart((prev) => {
      const existing = prev.find((i) => i.productoId === p.id);
      if (existing) {
        if (existing.cantidad >= maxQty) return prev;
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
    if (delta > 0) {
      const prod = productMap.get(productoId);
      const currentQty = cartQtyMap.get(productoId) || 0;
      if (prod && currentQty >= getMaxQtyForProduct(prod)) {
        playPosWarning();
        return;
      }
    }
    setCart((prev) =>
      prev
        .map((i) => (i.productoId === productoId ? { ...i, cantidad: i.cantidad + delta } : i))
        .filter((i) => i.cantidad > 0)
    );
  };

  const subtotalNIO = round2(
    cart.reduce((acc, l) => acc + l.cantidad * l.precioUnitarioNIO, 0)
  );
  const appliedDelivery = hasDelivery ? Math.max(0, deliveryNIO || 0) : 0;
  const totalNIO = Math.max(0, round2(subtotalNIO - (descuentoNIO || 0) + appliedDelivery));

  const resetCart = () => {
    setEditingSale(null);
    setCart([]);
    setDescuentoNIO(0);
    setHasDelivery(false);
    setDeliveryNIO(0);
    setDeliveryDireccion('');
    setDeliveryCuentaId('');
    setCliente('Consumidor Final');
    setTasaCambio(state.config.tasaCambio);
    setAllowNegativeOverride(false);
    onClearSaleToEdit?.();
  };

  const openEditSale = (s: Sale) => {
    setEditingSale(s);
    setCliente(s.cliente);
    setMetodoPago(s.metodoPago);
    setCuentaId(s.cuentaId || state.accounts[0]?.id || '');
    setMoneda(s.moneda);
    setTasaCambio(s.tasaCambio || state.config.tasaCambio);
    setDescuentoNIO(s.descuentoNIO || 0);
    const hasDel = Boolean((s.deliveryNIO && s.deliveryNIO > 0) || s.deliveryDireccion);
    setHasDelivery(hasDel);
    setDeliveryNIO(s.deliveryNIO || 0);
    setDeliveryDireccion(s.deliveryDireccion || '');
    setDeliveryCuentaId(s.deliveryCuentaId || '');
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

  useEffect(() => {
    if (saleToEdit) {
      openEditSale(saleToEdit);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saleToEdit]);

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
      deliveryNIO: appliedDelivery,
      deliveryDireccion: hasDelivery ? deliveryDireccion : undefined,
      deliveryCuentaId:
        hasDelivery && metodoPago !== 'Crédito' ? deliveryCuentaId || cuentaId : undefined,
      fechaVencimiento: metodoPago === 'Crédito' ? fechaVencimiento : undefined,
      allowNegativeStockOverride: allowNegativeOverride,
      lineas: cart.map((c) => ({
        productoId: c.productoId,
        cantidad: c.cantidad,
        precioUnitarioNIO: c.precioUnitarioNIO,
      })),
    };

    let savedSale: Sale | null = null;
    const ok = editingSale
      ? applyAction((prev) => {
          const res = updateSale(prev, editingSale.id, payload);
          if (res.ok) {
            savedSale = res.state.sales.find((s) => s.id === editingSale.id) || null;
          }
          return res;
        }, `Venta ${editingSale.numero} actualizada.`)
      : applyAction((prev) => {
          const res = registerSale(prev, payload);
          if (res.ok) {
            savedSale = res.state.sales[0] || null;
          }
          return res;
        }, 'Venta registrada correctamente.');
    if (ok) {
      resetCart();
      setMobileCartOpen(false);
      if (savedSale) setTicketSale(savedSale);
    }
  };

  const totalCartItems = cart.reduce((a, b) => a + b.cantidad, 0);

  const cartFormContent = (
    <>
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
                onClick={() => {
                  resetCart();
                  setMobileCartOpen(false);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 hover:bg-amber-100"
              >
                <X className="h-3 w-3" /> Cancelar edición
              </button>
            )}
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
              {totalCartItems} ítems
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
                    title={(() => {
                      const prod = productMap.get(item.productoId);
                      const atLimit = prod
                        ? Number.isFinite(getMaxQtyForProduct(prod)) &&
                          item.cantidad >= getMaxQtyForProduct(prod)
                        : false;
                      return atLimit ? 'Disponibilidad máxima alcanzada' : 'Sumar 1';
                    })()}
                    className={`rounded border p-1 ${(() => {
                      const prod = productMap.get(item.productoId);
                      const atLimit = prod
                        ? Number.isFinite(getMaxQtyForProduct(prod)) &&
                          item.cantidad >= getMaxQtyForProduct(prod)
                        : false;
                      return atLimit
                        ? 'border-amber-300 bg-amber-50 text-amber-700'
                        : 'border-slate-200 bg-white hover:bg-slate-100';
                    })()}`}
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
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <label className="font-medium text-slate-700">Cliente</label>
              <div className="w-full sm:w-52">
                <SearchableSelect
                  value=""
                  onChange={(val) => {
                    if (val) setCliente(val);
                  }}
                  options={clientOptions}
                  placeholder="Buscar o crear cliente..."
                  searchPlaceholder="Buscar cliente..."
                  emptyText="Sin clientes coincidentes"
                  onCreateNew={() => {
                    setNewClientForm({
                      nombre: cliente === 'Consumidor Final' ? '' : cliente.trim(),
                      telefono: '',
                      direccion: '',
                    });
                    setNewClientOpen(true);
                  }}
                  createNewLabel="+ Nuevo cliente..."
                />
              </div>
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

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
            <label className="flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={hasDelivery}
                onChange={(e) => setHasDelivery(e.target.checked)}
              />
              <Truck className="h-3.5 w-3.5 text-[#1E3A8A]" />
              <span>Agregar Delivery / Envío a domicilio</span>
            </label>
            {hasDelivery && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 pt-1">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Costo Delivery (C$)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={deliveryNIO}
                    onChange={(e) => setDeliveryNIO(Number(e.target.value))}
                    placeholder="0.00"
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Dirección / Referencia
                  </label>
                  <input
                    type="text"
                    value={deliveryDireccion}
                    onChange={(e) => setDeliveryDireccion(e.target.value)}
                    placeholder="Ej. Reparto San Juan..."
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                  />
                </div>
                {metodoPago !== 'Crédito' && (
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Cuenta destino Delivery (se registra aparte como Ingresos por Delivery)
                    </label>
                    <select
                      value={deliveryCuentaId}
                      onChange={(e) => setDeliveryCuentaId(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                    >
                      <option value="">Misma cuenta de la venta</option>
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
              </div>
            )}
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
        {appliedDelivery > 0 && (
          <div className="flex justify-between text-xs text-[#1E3A8A] font-medium">
            <span>+ Delivery</span>
            <span>{formatMoney(appliedDelivery, cur, effectiveRate)}</span>
          </div>
        )}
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
    </>
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Product Picker */}
        <div className={`space-y-4 lg:col-span-7 ${cart.length > 0 ? 'pb-24 lg:pb-0' : ''}`}>
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar producto en POS por nombre o SKU..."
                  className="w-full rounded-lg border border-slate-200 pl-9 pr-8 py-2 text-xs focus:border-[#1E3A8A] focus:outline-none"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Limpiar búsqueda"
                    className="absolute right-2 top-2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={togglePosMuted}
                title={
                  posMuted
                    ? 'Activar sonido y vibración al agregar'
                    : 'Silenciar sonido y vibración al agregar'
                }
                aria-label={posMuted ? 'Activar sonido' : 'Silenciar sonido'}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors shrink-0 ${
                  posMuted
                    ? 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100'
                    : 'border-blue-200 bg-blue-50 text-[#1E3A8A] hover:bg-blue-100'
                }`}
              >
                {posMuted ? (
                  <VolumeX className="h-4 w-4" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
                <span className="hidden sm:inline">{posMuted ? 'Silencio' : 'Sonido'}</span>
              </button>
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
              <button
                type="button"
                onClick={() => {
                  setNewCatForm({
                    nombre: '',
                    prefijoSku: '',
                    stockMinimoDefault: 5,
                    permitirVentaSinStock: false,
                  });
                  setNewCatOpen(true);
                }}
                className="inline-flex items-center gap-1 rounded-full border border-dashed border-[#1E3A8A]/40 bg-blue-50/50 px-3 py-1 text-[11px] font-semibold text-[#1E3A8A] hover:bg-blue-100/70 transition-colors"
              >
                <Plus className="h-3 w-3" /> Nueva cat.
              </button>
              <button
                type="button"
                onClick={() => setAvailableModalOpen(true)}
                className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 transition-colors"
                title="Ver reporte de productos disponibles en stock según la categoría seleccionada"
              >
                <ClipboardList className="h-3 w-3" /> Disponibles
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {activeProducts.map((p) => {
              const cat = catMap.get(p.categoriaId);
              const avail = getAvailableStock(p);
              const blocked = avail <= 0 && !cat?.permitirVentaSinStock;
              const inCartQty = cartQtyMap.get(p.id) || 0;
              const maxQty = getMaxQtyForProduct(p);
              const atMax = Number.isFinite(maxQty) && inCartQty >= maxQty;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => addToCart(p)}
                  className={`flex flex-col justify-between rounded-xl border p-3.5 text-left transition-all hover:shadow-sm active:scale-[0.98] ${
                    atMax
                      ? 'border-amber-400 bg-amber-50/40 ring-1 ring-amber-300/60'
                      : inCartQty > 0
                        ? 'border-[#1E3A8A] bg-blue-50/30 ring-1 ring-[#1E3A8A]/20 hover:border-[#1E3A8A]'
                        : 'border-slate-200 bg-white hover:border-[#1E3A8A]'
                  }`}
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
                    <div className="flex items-center gap-1.5">
                      {inCartQty > 0 && (
                        <span
                          className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold text-white ${
                            atMax ? 'bg-amber-600' : 'bg-[#1E3A8A]'
                          }`}
                        >
                          ×{inCartQty}
                        </span>
                      )}
                      {atMax ? (
                        <span className="inline-flex items-center rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          Tope máx.
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                          <Plus className="h-3 w-3" /> Agregar
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Cart & Checkout (Desktop) */}
        <form
          onSubmit={handleCheckout}
          className="hidden lg:flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 lg:col-span-5 h-fit sticky top-20"
        >
          {cartFormContent}
        </form>
      </div>

      {/* Mobile Floating Checkout Bar */}
      {cart.length > 0 && !mobileCartOpen && (
        <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-slate-800/30 bg-[#0F172A] px-4 py-3 text-white shadow-2xl">
          <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-bold">
                <ShoppingCart className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>
                  {totalCartItems} {totalCartItems === 1 ? 'ítem' : 'ítems'} ·{' '}
                  {formatMoney(totalNIO, cur, effectiveRate)}
                </span>
              </div>
              {editingSale && (
                <p className="text-[10px] text-amber-300 truncate">
                  Editando {editingSale.numero}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setMobileCartOpen(true)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-xs font-bold text-[#0F172A] shadow hover:bg-slate-100 active:scale-[0.98]"
            >
              Ver Carrito / Cobrar <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Mobile Cart & Checkout Modal */}
      <Modal
        open={mobileCartOpen}
        onClose={() => setMobileCartOpen(false)}
        title={editingSale ? `Editando ${editingSale.numero}` : 'Carrito de Venta'}
        subtitle={`${totalCartItems} ${totalCartItems === 1 ? 'ítem' : 'ítems'} · Total: ${formatMoney(totalNIO, cur, effectiveRate)}`}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleCheckout} className="flex flex-col justify-between">
          {cartFormContent}
        </form>
      </Modal>

      {/* Quick Create Client Modal */}
      <Modal
        open={newClientOpen}
        onClose={() => setNewClientOpen(false)}
        title="Nuevo Cliente"
        subtitle="Se guardará en el directorio y quedará seleccionado en la venta"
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
              `Cliente "${newClientForm.nombre.trim()}" creado.`
            );
            if (ok) {
              setCliente(newClientForm.nombre.trim());
              if (hasDelivery && !deliveryDireccion.trim() && newClientForm.direccion.trim()) {
                setDeliveryDireccion(newClientForm.direccion.trim());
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
              autoFocus
              value={newClientForm.nombre}
              onChange={(e) => setNewClientForm((f) => ({ ...f, nombre: e.target.value }))}
              placeholder="Ej. María José López"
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
              placeholder="Opcional"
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
              Guardar Cliente
            </button>
          </div>
        </form>
      </Modal>

      {/* Quick Create Category Modal */}
      <Modal
        open={newCatOpen}
        onClose={() => setNewCatOpen(false)}
        title="Nueva Categoría"
        subtitle="Se agregará al catálogo sin salir del POS"
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const prefix =
              newCatForm.prefijoSku.trim() ||
              newCatForm.nombre.trim().replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase() ||
              'CAT';
            let createdId = '';
            const ok = applyAction((prev) => {
              const res = upsertCategory(prev, {
                nombre: newCatForm.nombre,
                prefijoSku: prefix,
                descripcion: '',
                categoriaPadreId: null,
                color: '#1E3A8A',
                stockMinimoDefault: newCatForm.stockMinimoDefault,
                permitirVentaSinStock: newCatForm.permitirVentaSinStock,
                estado: 'Activa',
              });
              if (res.ok) {
                const last = res.state.categories[res.state.categories.length - 1];
                if (last) createdId = last.id;
              }
              return res;
            }, `Categoría "${newCatForm.nombre.trim()}" creada.`);
            if (ok) {
              if (createdId) setCatTab(createdId);
              setNewCatOpen(false);
            }
          }}
          className="space-y-3 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Nombre *</label>
              <input
                required
                autoFocus
                value={newCatForm.nombre}
                onChange={(e) => setNewCatForm((f) => ({ ...f, nombre: e.target.value }))}
                placeholder="Ej. Bebidas Frías"
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Prefijo SKU *</label>
              <input
                value={newCatForm.prefijoSku}
                onChange={(e) =>
                  setNewCatForm((f) => ({ ...f, prefijoSku: e.target.value.toUpperCase() }))
                }
                placeholder="BEB"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 uppercase"
              />
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Stock mínimo por defecto</label>
            <input
              type="number"
              min="0"
              value={newCatForm.stockMinimoDefault}
              onChange={(e) =>
                setNewCatForm((f) => ({ ...f, stockMinimoDefault: Number(e.target.value) }))
              }
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <label className="flex items-center gap-2 text-slate-700">
            <input
              type="checkbox"
              checked={newCatForm.permitirVentaSinStock}
              onChange={(e) =>
                setNewCatForm((f) => ({ ...f, permitirVentaSinStock: e.target.checked }))
              }
            />
            Permitir venta sin stock en esta categoría
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setNewCatOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white"
            >
              Guardar Categoría
            </button>
          </div>
        </form>
      </Modal>

      <SaleTicketModal
        sale={ticketSale}
        businessName={state.config.nombreNegocio}
        accounts={state.accounts}
        onClose={() => setTicketSale(null)}
      />

      <AvailableStockModal
        open={availableModalOpen}
        onClose={() => setAvailableModalOpen(false)}
        state={state}
        initialCategoryId={catTab}
      />
    </div>
  );
};
