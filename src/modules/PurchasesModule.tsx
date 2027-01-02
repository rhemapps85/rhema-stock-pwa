import React, { useEffect, useMemo, useState } from 'react';
import { Edit2, Eye, ImagePlus, Plus, Search, ShoppingBag, Trash2 } from 'lucide-react';
import { Modal } from '../components/ui/Modal';
import { SearchableSelect } from '../components/ui/SearchableSelect';
import { getBusinessLineNamesForCategoryIds } from '../store/accounting';
import {
  cancelPurchase,
  registerPurchase,
  updatePurchase,
  upsertCategory,
  upsertContact,
} from '../store/engine';
import type { ActionResult } from '../store/engine';
import type { AppState, CurrencyCode, PaymentMethod, Purchase } from '../types/domain';
import { formatDateTimeNI, formatMoney, round2 } from '../utils/formatters';
import { compressImageFile } from '../utils/imageUtils';

interface Props {
  state: AppState;
  applyAction: (fn: (prev: AppState) => ActionResult, msg?: string) => boolean;
  purchaseToEdit?: Purchase | null;
  onClearPurchaseToEdit?: () => void;
}

export const PurchasesModule: React.FC<Props> = ({
  state,
  applyAction,
  purchaseToEdit,
  onClearPurchaseToEdit,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPurchase, setEditingPurchase] = useState<Purchase | null>(null);
  const [viewingPurchase, setViewingPurchase] = useState<Purchase | null>(null);
  const [zoomSoporteOpen, setZoomSoporteOpen] = useState(false);
  const [soporteUrl, setSoporteUrl] = useState('');
  const [newSupplierOpen, setNewSupplierOpen] = useState(false);
  const [newSupplierForm, setNewSupplierForm] = useState({ nombre: '', telefono: '', direccion: '' });
  const [newCatOpen, setNewCatOpen] = useState(false);
  const [newCatForm, setNewCatForm] = useState({
    nombre: '',
    prefijoSku: '',
    stockMinimoDefault: 5,
    permitirVentaSinStock: false,
  });
  const [search, setSearch] = useState('');
  const [monthFilter, setMonthFilter] = useState<string>('');
  const [catFilter, setCatFilter] = useState('ALL');
  const [selectedProdId, setSelectedProdId] = useState('');
  const [qty, setQty] = useState(10);
  const [unitCost, setUnitCost] = useState(0);

  const [proveedor, setProveedor] = useState('');
  const [metodoPago, setMetodoPago] = useState<PaymentMethod>('Efectivo');
  const [cuentaId, setCuentaId] = useState(state.accounts[0]?.id || '');
  const [moneda, setMoneda] = useState<CurrencyCode>(state.config.monedaBaseReportes);
  const [tasaCambio, setTasaCambio] = useState<number>(state.config.tasaCambio);
  const [gastosAdicionalesNIO, setGastosAdicionalesNIO] = useState(0);
  const [fechaVencimiento, setFechaVencimiento] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 15);
    return d.toISOString().slice(0, 10);
  });
  const [lines, setLines] = useState<
    Array<{ productoId: string; nombre: string; cantidad: number; costoUnitarioNIO: number }>
  >([]);

  const { monedaBaseReportes: cur, tasaCambio: rate } = state.config;
  const currentMonth = new Date().toISOString().slice(0, 7);

  const filteredPurchases = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.purchases.filter((p) => {
      if (monthFilter && !p.fecha.startsWith(monthFilter)) return false;
      if (!q) return true;
      const matchesHeader =
        p.numero.toLowerCase().includes(q) ||
        p.proveedor.toLowerCase().includes(q) ||
        p.usuario.toLowerCase().includes(q);
      const matchesLine = p.lineas.some((l) => l.productoNombre.toLowerCase().includes(q));
      return matchesHeader || matchesLine;
    });
  }, [state.purchases, search, monthFilter]);

  const totalMostradoNIO = useMemo(
    () => round2(filteredPurchases.reduce((acc, p) => acc + p.totalNIO, 0)),
    [filteredPurchases]
  );

  const selectedAccount = state.accounts.find((a) => a.id === cuentaId);
  const usesDifferentCurrency =
    moneda !== 'NIO' || (metodoPago !== 'Crédito' && selectedAccount?.moneda === 'USD');
  const effectiveRate = tasaCambio > 0 ? tasaCambio : rate;

  const filteredProducts = useMemo(
    () =>
      state.products
        .filter((p) => p.activo && (catFilter === 'ALL' || p.categoriaId === catFilter))
        .slice()
        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' })),
    [state.products, catFilter]
  );

  const supplierOptions = useMemo(() => {
    return (state.contacts || [])
      .filter((c) => c.activo && c.tipo !== 'Cliente')
      .slice()
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }))
      .map((c) => ({
        value: c.nombre,
        label: c.nombre,
        sublabel: c.telefono || undefined,
      }));
  }, [state.contacts]);

  const productOptions = useMemo(() => {
    return filteredProducts.map((p) => ({
      value: p.id,
      label: `${p.sku} - ${p.nombre}`,
      sublabel: `Stock: ${p.stockActual} · Costo: ${formatMoney(p.costoUnitarioNIO, cur, rate)}`,
    }));
  }, [filteredProducts, cur, rate]);

  const addLine = () => {
    const prod = state.products.find((p) => p.id === selectedProdId);
    if (!prod || qty <= 0) return;
    const cost = unitCost > 0 ? unitCost : prod.costoUnitarioNIO;
    setLines((prev) => [
      ...prev,
      { productoId: prod.id, nombre: prod.nombre, cantidad: qty, costoUnitarioNIO: cost },
    ]);
    setSelectedProdId('');
    setQty(10);
    setUnitCost(0);
  };

  const subtotalProductosNIO = round2(
    lines.reduce((acc, l) => acc + l.cantidad * l.costoUnitarioNIO, 0)
  );
  const totalNIO = round2(subtotalProductosNIO + Math.max(0, gastosAdicionalesNIO || 0));

  const openNewPurchase = () => {
    setEditingPurchase(null);
    setProveedor('');
    setMetodoPago('Efectivo');
    setCuentaId(state.accounts.find((a) => a.activo)?.id || state.accounts[0]?.id || '');
    setMoneda(state.config.monedaBaseReportes);
    setTasaCambio(state.config.tasaCambio);
    setGastosAdicionalesNIO(0);
    setSoporteUrl('');
    setLines([]);
    setModalOpen(true);
  };

  const openEditPurchase = (p: Purchase) => {
    setEditingPurchase(p);
    setProveedor(p.proveedor);
    setMetodoPago(p.metodoPago);
    setCuentaId(p.cuentaId || state.accounts.find((a) => a.activo)?.id || '');
    setMoneda(p.moneda);
    setTasaCambio(p.tasaCambio || state.config.tasaCambio);
    setGastosAdicionalesNIO(p.gastosAdicionalesNIO || 0);
    setSoporteUrl(p.soporteUrl || '');
    setLines(
      p.lineas.map((l) => ({
        productoId: l.productoId,
        nombre: l.productoNombre,
        cantidad: l.cantidad,
        costoUnitarioNIO: l.costoRegistradoUnitarioNIO ?? l.costoUnitarioNIO,
      }))
    );
    setModalOpen(true);
  };

  useEffect(() => {
    if (purchaseToEdit) {
      openEditPurchase(purchaseToEdit);
      onClearPurchaseToEdit?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [purchaseToEdit]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      fecha: editingPurchase ? editingPurchase.fecha : new Date().toISOString(),
      proveedor,
      metodoPago,
      cuentaId: metodoPago === 'Crédito' ? undefined : cuentaId,
      moneda,
      tasaCambio: effectiveRate,
      fechaVencimiento: metodoPago === 'Crédito' ? fechaVencimiento : undefined,
      gastosAdicionalesNIO,
      soporteUrl: soporteUrl || undefined,
      lineas: lines.map((l) => ({
        productoId: l.productoId,
        cantidad: l.cantidad,
        costoUnitarioNIO: l.costoUnitarioNIO,
      })),
    };

    const ok = editingPurchase
      ? applyAction(
          (prev) => updatePurchase(prev, editingPurchase.id, payload),
          `Compra ${editingPurchase.numero} actualizada.`
        )
      : applyAction(
          (prev) => registerPurchase(prev, payload),
          'Compra registrada e inventario actualizado.'
        );

    if (ok) {
      setModalOpen(false);
      setEditingPurchase(null);
      setProveedor('');
      setGastosAdicionalesNIO(0);
      setSoporteUrl('');
      setLines([]);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Compras a Proveedores</h2>
          <p className="text-xs text-slate-500">
            Actualiza stock, Kardex, flujo de caja (contado) o Cuentas por Pagar (crédito)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs">
            <span className="text-slate-500">
              {filteredPurchases.length} compras{monthFilter ? ` (${monthFilter})` : ''} · Total:{' '}
            </span>
            <span className="font-bold text-[#1E3A8A]">
              {formatMoney(totalMostradoNIO, cur, rate)}
            </span>
          </div>
          <button
            type="button"
            onClick={openNewPurchase}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0F172A]"
          >
            <Plus className="h-4 w-4" /> Registrar Compra
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-12 text-xs">
        <div className="relative sm:col-span-7">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por No. compra, proveedor, usuario o producto..."
            className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 focus:border-[#1E3A8A] focus:outline-none"
          />
        </div>
        <div className="sm:col-span-5 flex items-center gap-1.5">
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
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">No.</th>
                <th className="py-3 px-4">Fecha</th>
                <th className="py-3 px-4">Proveedor</th>
                <th className="py-3 px-4">Línea</th>
                <th className="py-3 px-4">Método</th>
                <th className="py-3 px-4">Estado Pago</th>
                <th className="py-3 px-4 text-right">Total</th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredPurchases.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-4 font-mono font-semibold text-slate-800">{p.numero}</td>
                  <td className="py-2.5 px-4 text-slate-600">{formatDateTimeNI(p.fecha)}</td>
                  <td className="py-2.5 px-4 font-medium text-slate-900">
                    {p.proveedor}
                    {p.gastosAdicionalesNIO ? (
                      <span className="block text-[10px] text-amber-700">
                        Incl. envío/otros: {formatMoney(p.gastosAdicionalesNIO, cur, rate)}
                      </span>
                    ) : null}
                    {p.soporteUrl && (
                      <span className="block text-[10px] text-[#1E3A8A]">
                        Con foto de soporte
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-4">
                    <span className="inline-block rounded bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-[#1E3A8A]">
                      {getBusinessLineNamesForCategoryIds(
                        state,
                        p.lineas.map((l) => l.categoriaId)
                      ).join(', ') || 'General'}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-slate-600">{p.metodoPago}</td>
                  <td className="py-2.5 px-4">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        p.estadoPago === 'Pagada'
                          ? 'bg-emerald-50 text-emerald-700'
                          : p.estadoPago === 'Parcial'
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {p.estadoPago}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-right font-semibold text-slate-900">
                    {formatMoney(p.totalNIO, cur, rate)}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setViewingPurchase(p)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-[#1E3A8A] hover:bg-blue-50"
                        title="Consultar detalle de compra"
                      >
                        <Eye className="h-3 w-3" /> Ver
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditPurchase(p)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                        title="Editar compra"
                      >
                        <Edit2 className="h-3 w-3" /> Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            window.confirm(
                              `¿Anular la compra ${p.numero}? Se revertirá el stock, CPP y caja/CxP asociados.`
                            )
                          ) {
                            applyAction(
                              (prev) => cancelPurchase(prev, p.id),
                              `Compra ${p.numero} anulada.`
                            );
                          }
                        }}
                        className="rounded-md p-1.5 text-rose-500 hover:bg-rose-50"
                        title="Anular compra"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {state.purchases.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-xs text-slate-400">
                    No hay compras registradas.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingPurchase(null);
        }}
        title={
          editingPurchase
            ? `Editar Compra ${editingPurchase.numero}`
            : 'Nueva Compra a Proveedor'
        }
        subtitle={
          editingPurchase
            ? 'Al guardar, se revertirá el movimiento anterior y se recalcularán stock, CPP y caja/CxP'
            : 'Filtra por categoría para agregar líneas rápidamente'
        }
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="font-medium text-slate-700">Proveedor *</label>
                <div className="w-full sm:w-56">
                  <SearchableSelect
                    value=""
                    onChange={(val) => {
                      if (val) setProveedor(val);
                    }}
                    options={supplierOptions}
                    placeholder="Buscar o crear proveedor..."
                    searchPlaceholder="Buscar proveedor..."
                    emptyText="Sin proveedores coincidentes"
                    onCreateNew={() => {
                      setNewSupplierForm({
                        nombre: proveedor.trim(),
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
                required
                value={proveedor}
                onChange={(e) => setProveedor(e.target.value)}
                placeholder="Ej. Distribuidora Central S.A."
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Método de Pago</label>
              <select
                value={metodoPago}
                onChange={(e) => setMetodoPago(e.target.value as PaymentMethod)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              >
                <option value="Efectivo">Efectivo</option>
                <option value="Transferencia">Transferencia</option>
                <option value="Crédito">Crédito (CxP)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {metodoPago !== 'Crédito' ? (
              <div>
                <label className="block font-medium text-slate-700 mb-1">Cuenta Origen</label>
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
            ) : (
              <div>
                <label className="block font-medium text-slate-700 mb-1">Vencimiento CxP</label>
                <input
                  type="date"
                  value={fechaVencimiento}
                  onChange={(e) => setFechaVencimiento(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </div>
            )}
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

          {usesDifferentCurrency && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 grid grid-cols-1 gap-2 sm:grid-cols-2 items-center">
              <div>
                <label className="block font-semibold text-amber-900 mb-1">
                  Tipo de cambio pactado (C$ por $1)
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="0.0001"
                  value={tasaCambio}
                  onChange={(e) => setTasaCambio(Number(e.target.value))}
                  className="w-full rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-mono text-slate-900"
                />
              </div>
              <div className="text-[11px] text-amber-800 space-y-0.5">
                <p>Tasa base config: C$ {rate.toFixed(4)}</p>
                <p className="font-semibold">
                  Equivalente USD: {formatMoney(totalNIO, 'USD', effectiveRate)}
                </p>
              </div>
            </div>
          )}

          {/* Add Line Builder with Category Filter */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
            <p className="font-semibold text-slate-700 flex items-center gap-1.5">
              <ShoppingBag className="h-3.5 w-3.5 text-[#1E3A8A]" /> Agregar productos
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
              <select
                value={catFilter}
                onChange={(e) => {
                  if (e.target.value === '__NEW_CATEGORY__') {
                    setNewCatForm({
                      nombre: '',
                      prefijoSku: '',
                      stockMinimoDefault: 5,
                      permitirVentaSinStock: false,
                    });
                    setNewCatOpen(true);
                    return;
                  }
                  setCatFilter(e.target.value);
                  setSelectedProdId('');
                }}
                className="sm:col-span-3 rounded-lg border border-slate-200 bg-white px-2 py-1.5"
              >
                <option value="ALL">Todas las cat.</option>
                {state.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
                <option value="__NEW_CATEGORY__">+ Nueva categoría...</option>
              </select>
              <SearchableSelect
                value={selectedProdId}
                onChange={(val) => {
                  setSelectedProdId(val);
                  const pr = state.products.find((x) => x.id === val);
                  if (pr) setUnitCost(pr.costoUnitarioNIO);
                }}
                options={productOptions}
                placeholder="Buscar producto..."
                searchPlaceholder="Buscar por nombre o SKU..."
                emptyText="No se encontraron productos"
                className="sm:col-span-4"
              />
              <input
                type="number"
                min="1"
                value={qty}
                onChange={(e) => setQty(Number(e.target.value))}
                placeholder="Cant."
                className="sm:col-span-2 rounded-lg border border-slate-200 bg-white px-2 py-1.5"
              />
              <input
                type="number"
                min="0"
                step="0.01"
                value={unitCost}
                onChange={(e) => setUnitCost(Number(e.target.value))}
                placeholder="Costo C$"
                className="sm:col-span-2 rounded-lg border border-slate-200 bg-white px-2 py-1.5"
              />
              <button
                type="button"
                onClick={addLine}
                className="sm:col-span-1 rounded-lg bg-[#0F172A] px-2 py-1.5 font-semibold text-white"
              >
                +
              </button>
            </div>

            {lines.length > 0 && (
              <div className="space-y-1.5 pt-2">
                {lines.map((l, idx) => (
                  <div
                    key={`${l.productoId}-${idx}`}
                    className="flex items-center justify-between rounded bg-white px-3 py-1.5 border border-slate-200"
                  >
                    <span>
                      <strong>{l.cantidad}x</strong> {l.nombre} @{' '}
                      {formatMoney(l.costoUnitarioNIO, cur, rate)}
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="font-semibold">
                        {formatMoney(l.cantidad * l.costoUnitarioNIO, cur, rate)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-end border-t border-slate-200 pt-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Gastos de envío / flete / otros (C$)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={gastosAdicionalesNIO}
                onChange={(e) => setGastosAdicionalesNIO(Number(e.target.value))}
                placeholder="0.00 (se prorratea en el costo)"
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
              <p className="mt-1 text-[10px] text-slate-400">
                Se reparte proporcionalmente entre los productos para calcular su costo real (CPP).
              </p>
            </div>
            <div className="text-right space-y-1">
              <p className="text-[11px] text-slate-500">
                Subtotal productos: {formatMoney(subtotalProductosNIO, cur, effectiveRate)}
              </p>
              {gastosAdicionalesNIO > 0 && (
                <p className="text-[11px] text-amber-700">
                  + Envío / otros: {formatMoney(gastosAdicionalesNIO, cur, effectiveRate)}
                </p>
              )}
              <p className="text-sm font-bold text-slate-900">
                Total Compra: {formatMoney(totalNIO, cur, effectiveRate)}
              </p>
              {usesDifferentCurrency && (
                <p className="text-[11px] text-slate-600">
                  Equivalente ({cur === 'NIO' ? 'USD' : 'NIO'}):{' '}
                  {formatMoney(totalNIO, cur === 'NIO' ? 'USD' : 'NIO', effectiveRate)} (T.C.{' '}
                  {effectiveRate})
                </p>
              )}
              {metodoPago !== 'Crédito' && selectedAccount && (
                <p className="text-[11px] font-medium text-[#1E3A8A]">
                  Sale de {selectedAccount.nombre}:{' '}
                  {formatMoney(totalNIO, selectedAccount.moneda, effectiveRate)}
                </p>
              )}
            </div>
          </div>

          {/* Soporte / Factura adjunta */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <label className="block font-medium text-slate-700 mb-2">
              Fotografía del soporte / factura (opcional)
            </label>
            <div className="flex flex-wrap items-center gap-3">
              {soporteUrl ? (
                <img
                  src={soporteUrl}
                  alt="Soporte de compra"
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
                          setSoporteUrl(dataUrl);
                        } catch {
                          // ignore invalid image
                        }
                      }}
                    />
                  </label>
                  {soporteUrl && (
                    <button
                      type="button"
                      onClick={() => setSoporteUrl('')}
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

          <div className="flex justify-end gap-2 pt-1">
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
                Guardar Compra
              </button>
          </div>
        </form>
      </Modal>

      {/* Purchase Detail Modal */}
      <Modal
        open={Boolean(viewingPurchase)}
        onClose={() => setViewingPurchase(null)}
        title={viewingPurchase ? `Detalle de Compra ${viewingPurchase.numero}` : ''}
        subtitle={viewingPurchase ? formatDateTimeNI(viewingPurchase.fecha) : undefined}
        maxWidth="max-w-2xl"
      >
        {viewingPurchase && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-3">
              <div>
                <span className="text-[10px] uppercase text-slate-400">Proveedor</span>
                <p className="font-semibold text-slate-900">{viewingPurchase.proveedor}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Registrado por</span>
                <p className="font-medium text-slate-800">{viewingPurchase.usuario}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Estado Pago</span>
                <p className="font-semibold text-slate-900">{viewingPurchase.estadoPago}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Método de Pago</span>
                <p className="font-medium text-slate-800">{viewingPurchase.metodoPago}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Cuenta Origen</span>
                <p className="font-medium text-slate-800">
                  {viewingPurchase.cuentaId
                    ? state.accounts.find((a) => a.id === viewingPurchase.cuentaId)?.nombre || '—'
                    : 'Crédito (CxP)'}
                </p>
              </div>
              <div>
                <span className="text-[10px] uppercase text-slate-400">Moneda / T.C.</span>
                <p className="font-medium text-slate-800">
                  {viewingPurchase.moneda} · C$ {viewingPurchase.tasaCambio.toFixed(4)}
                </p>
              </div>
              <div className="col-span-2 sm:col-span-3">
                <span className="text-[10px] uppercase text-slate-400">Línea de Negocio</span>
                <p className="font-semibold text-[#1E3A8A]">
                  {getBusinessLineNamesForCategoryIds(
                    state,
                    viewingPurchase.lineas.map((l) => l.categoriaId)
                  ).join(', ') || 'General'}
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                    <th className="py-2 px-3">Producto</th>
                    <th className="py-2 px-3 text-right">Cant.</th>
                    <th className="py-2 px-3 text-right">Costo Registrado</th>
                    <th className="py-2 px-3 text-right">Otros Costos</th>
                    <th className="py-2 px-3 text-right">Costo Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(() => {
                    const totalLineas = viewingPurchase.lineas.reduce(
                      (acc, item) => acc + item.subtotalNIO,
                      0
                    );
                    const totalExtras = viewingPurchase.gastosAdicionalesNIO || 0;
                    const tc = viewingPurchase.tasaCambio || rate;

                    return viewingPurchase.lineas.map((l) => {
                      const otrosCostos =
                        l.otrosCostosNIO !== undefined
                          ? l.otrosCostosNIO
                          : totalExtras > 0 && totalLineas > 0
                            ? round2(totalExtras * (l.subtotalNIO / totalLineas))
                            : 0;
                      const costoRegistradoSub =
                        l.costoRegistradoSubtotalNIO !== undefined
                          ? l.costoRegistradoSubtotalNIO
                          : round2(l.subtotalNIO - otrosCostos);
                      const costoRegistradoUnit =
                        l.costoRegistradoUnitarioNIO !== undefined
                          ? l.costoRegistradoUnitarioNIO
                          : l.cantidad > 0
                            ? round2(costoRegistradoSub / l.cantidad)
                            : 0;

                      return (
                        <tr key={l.id}>
                          <td className="py-2 px-3 font-medium text-slate-800">
                            {l.productoNombre}
                          </td>
                          <td className="py-2 px-3 text-right">{l.cantidad}</td>
                          <td className="py-2 px-3 text-right">
                            <span className="font-medium text-slate-800">
                              {formatMoney(costoRegistradoSub, cur, tc)}
                            </span>
                            <span className="block text-[10px] text-slate-400">
                              {formatMoney(costoRegistradoUnit, cur, tc)} c/u
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right text-amber-700">
                            {formatMoney(otrosCostos, cur, tc)}
                          </td>
                          <td className="py-2 px-3 text-right">
                            <span className="font-semibold text-slate-900">
                              {formatMoney(l.subtotalNIO, cur, tc)}
                            </span>
                            <span className="block text-[10px] text-slate-400">
                              {formatMoney(l.costoUnitarioNIO, cur, tc)} c/u
                            </span>
                          </td>
                        </tr>
                      );
                    });
                  })()}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col items-end gap-1 border-t border-slate-200 pt-3">
              {viewingPurchase.gastosAdicionalesNIO ? (
                <p className="text-amber-700">
                  Incluye envío/flete/otros:{' '}
                  {formatMoney(
                    viewingPurchase.gastosAdicionalesNIO,
                    cur,
                    viewingPurchase.tasaCambio || rate
                  )}
                </p>
              ) : null}
              <p className="text-sm font-bold text-slate-900">
                Total: C$ {viewingPurchase.totalNIO.toFixed(2)} / ${' '}
                {viewingPurchase.totalUSD.toFixed(2)}
              </p>
            </div>

            {viewingPurchase.soporteUrl && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800">
                    Fotografía del soporte / factura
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
                    src={viewingPurchase.soporteUrl}
                    alt={`Soporte ${viewingPurchase.numero}`}
                    className="max-h-56 w-full object-contain"
                  />
                </button>
              </div>
            )}

            {viewingPurchase.notas && (
              <p className="rounded-lg bg-slate-50 p-2.5 text-[11px] text-slate-600">
                <strong>Notas:</strong> {viewingPurchase.notas}
              </p>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setViewingPurchase(null)}
                className="rounded-lg bg-[#0F172A] px-4 py-2 font-semibold text-white"
              >
                Cerrar
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Support Image Zoom Modal */}
      <Modal
        open={Boolean(zoomSoporteOpen && viewingPurchase?.soporteUrl)}
        onClose={() => setZoomSoporteOpen(false)}
        title={viewingPurchase ? `Soporte ${viewingPurchase.numero}` : 'Soporte de Compra'}
        maxWidth="max-w-3xl"
      >
        {viewingPurchase?.soporteUrl && (
          <div className="space-y-3">
            <img
              src={viewingPurchase.soporteUrl}
              alt={`Soporte ampliado ${viewingPurchase.numero}`}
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
        subtitle="Se guardará en el directorio y quedará seleccionado en la compra"
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const ok = applyAction(
              (prev) =>
                upsertContact(prev, {
                  tipo: 'Proveedor',
                  nombre: newSupplierForm.nombre,
                  telefono: newSupplierForm.telefono,
                  direccion: newSupplierForm.direccion,
                  activo: true,
                }),
              `Proveedor "${newSupplierForm.nombre.trim()}" creado.`
            );
            if (ok) {
              setProveedor(newSupplierForm.nombre.trim());
              setNewSupplierOpen(false);
            }
          }}
          className="space-y-3 text-xs"
        >
          <div>
            <label className="block font-medium text-slate-700 mb-1">Nombre *</label>
            <input
              required
              autoFocus
              value={newSupplierForm.nombre}
              onChange={(e) => setNewSupplierForm((f) => ({ ...f, nombre: e.target.value }))}
              placeholder="Ej. Distribuidora Central S.A."
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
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
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setNewSupplierOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white"
            >
              Guardar Proveedor
            </button>
          </div>
        </form>
      </Modal>

      {/* Quick Create Category Modal */}
      <Modal
        open={newCatOpen}
        onClose={() => setNewCatOpen(false)}
        title="Nueva Categoría"
        subtitle="Se agregará al catálogo sin salir de Compras"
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
              if (createdId) setCatFilter(createdId);
              setSelectedProdId('');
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
    </div>
  );
};
