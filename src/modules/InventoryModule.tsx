import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ClipboardList,
  Edit2,
  Eye,
  FolderTree,
  ImagePlus,
  Layers,
  Package,
  Plus,
  Search,
  SlidersHorizontal,
  Table2,
  Trash2,
} from 'lucide-react';
import { AvailableStockModal } from '../components/AvailableStockModal';
import { Modal } from '../components/ui/Modal';
import { SearchableSelect } from '../components/ui/SearchableSelect';
import { ensureBusinessLines, getBusinessLineNamesForCategoryIds } from '../store/accounting';
import {
  adjustStock,
  deleteCategory,
  reassignCategoryProducts,
  upsertCategory,
  upsertProduct,
} from '../store/engine';
import type { ActionResult } from '../store/engine';
import type {
  AppState,
  Category,
  InventoryMovement,
  Product,
  StockStatus,
} from '../types/domain';
import {
  formatDateTimeNI,
  formatMoney,
  formatNumber,
  getAvailableStock,
  getStockStatus,
  round2,
} from '../utils/formatters';
import { compressImageFile } from '../utils/imageUtils';

interface Props {
  state: AppState;
  applyAction: (fn: (prev: AppState) => ActionResult, msg?: string) => boolean;
}

type SubTab = 'productos' | 'categorias' | 'kardex' | 'kardex_clasico';

export const InventoryModule: React.FC<Props> = ({ state, applyAction }) => {
  const [subTab, setSubTab] = useState<SubTab>('productos');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<string>('ALL');
  const [stockFilter, setStockFilter] = useState<'ALL' | StockStatus>('ALL');
  const [groupedView, setGroupedView] = useState(false);
  const [availableModalOpen, setAvailableModalOpen] = useState(false);
  const [kardexProdFilter, setKardexProdFilter] = useState<string>('ALL');
  const [kardexTypeFilter, setKardexTypeFilter] = useState<string>('ALL');
  const [kardexSearch, setKardexSearch] = useState<string>('');
  const [classicProdId, setClassicProdId] = useState<string>(() => state.products[0]?.id || '');
  const [viewingMovement, setViewingMovement] = useState<InventoryMovement | null>(null);

  // Product modal
  const [prodModalOpen, setProdModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [prodForm, setProdForm] = useState({
    sku: '',
    nombre: '',
    categoriaId: state.categories[0]?.id || '',
    unidad: 'Unidad',
    costoUnitarioNIO: 0,
    precioVentaNIO: 0,
    stockActual: 0,
    stockMinimo: 10,
    activo: true,
    imagenUrl: '',
  });

  // Category modal
  const businessLines = useMemo(() => ensureBusinessLines(state), [state]);
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [catForm, setCatForm] = useState({
    nombre: '',
    prefijoSku: '',
    descripcion: '',
    categoriaPadreId: '',
    lineaNegocioId: '',
    color: '#1E3A8A',
    stockMinimoDefault: 10,
    permitirVentaSinStock: false,
    estado: 'Activa' as 'Activa' | 'Inactiva',
    cuentaIngresoId: 'ACC-4101',
    cuentaCostoId: 'ACC-5101',
    cuentaInventarioId: 'ACC-1103',
    cuentaGastoId: '',
  });

  // Reassign modal
  const [reassignSource, setReassignSource] = useState<Category | null>(null);
  const [reassignTargetId, setReassignTargetId] = useState('');

  // Adjust Stock modal
  const [adjustProd, setAdjustProd] = useState<Product | null>(null);
  const [adjustForm, setAdjustForm] = useState({
    tipo: 'AJUSTE_POSITIVO' as
      | 'AJUSTE_POSITIVO'
      | 'AJUSTE_NEGATIVO'
      | 'DEVOLUCION_VENTA'
      | 'DEVOLUCION_COMPRA',
    cantidad: 1,
    notas: '',
  });

  const { monedaBaseReportes: cur, tasaCambio: rate } = state.config;
  const catMap = useMemo(() => new Map(state.categories.map((c) => [c.id, c])), [state.categories]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.products.filter((p) => {
      if (catFilter !== 'ALL' && p.categoriaId !== catFilter) return false;
      if (stockFilter !== 'ALL' && getStockStatus(p) !== stockFilter) return false;
      if (q && !p.nombre.toLowerCase().includes(q) && !p.sku.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [state.products, catFilter, stockFilter, search]);

  const groupedByCategory = useMemo(() => {
    const map = new Map<string, Product[]>();
    for (const p of filteredProducts) {
      const list = map.get(p.categoriaId) || [];
      list.push(p);
      map.set(p.categoriaId, list);
    }
    return Array.from(map.entries());
  }, [filteredProducts]);

  const generalSummary = useMemo(() => {
    let totalUnits = 0;
    let totalCostNIO = 0;
    let totalSaleNIO = 0;
    for (const p of state.products) {
      totalUnits += p.stockActual;
      totalCostNIO += p.stockActual * p.costoUnitarioNIO;
      totalSaleNIO += p.stockActual * p.precioVentaNIO;
    }
    return {
      totalItems: state.products.length,
      activeItems: state.products.filter((p) => p.activo).length,
      totalUnits: round2(totalUnits),
      totalCostNIO: round2(totalCostNIO),
      totalSaleNIO: round2(totalSaleNIO),
    };
  }, [state.products]);

  const filteredSummary = useMemo(() => {
    let totalUnits = 0;
    let totalCostNIO = 0;
    for (const p of filteredProducts) {
      totalUnits += p.stockActual;
      totalCostNIO += p.stockActual * p.costoUnitarioNIO;
    }
    return {
      totalItems: filteredProducts.length,
      totalUnits: round2(totalUnits),
      totalCostNIO: round2(totalCostNIO),
    };
  }, [filteredProducts]);

  const filteredMovements = useMemo(() => {
    const q = kardexSearch.trim().toLowerCase();
    return state.movements.filter((m) => {
      if (kardexProdFilter !== 'ALL' && m.productoId !== kardexProdFilter) return false;
      if (kardexTypeFilter !== 'ALL' && m.tipo !== kardexTypeFilter) return false;
      if (q) {
        const hay =
          `${m.productoNombre} ${m.tipo} ${m.referenciaTipo} ${m.referenciaId} ${m.notas || ''} ${m.usuario}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [state.movements, kardexProdFilter, kardexTypeFilter, kardexSearch]);

  const effectiveClassicProdId = useMemo(() => {
    if (classicProdId && state.products.some((p) => p.id === classicProdId)) {
      return classicProdId;
    }
    return state.products[0]?.id || '';
  }, [classicProdId, state.products]);

  const classicKardexData = useMemo(() => {
    const product = state.products.find((p) => p.id === effectiveClassicProdId) || null;
    if (!product) {
      return { product: null, initialUnits: 0, initialMonto: 0, rows: [] };
    }
    const chronological = [...state.movements]
      .filter((m) => m.productoId === product.id)
      .reverse();

    const first = chronological[0];
    const initialUnits = first ? first.stockAnterior : product.stockActual;
    let runningMonto =
      initialUnits > 0
        ? round2(initialUnits * (first?.costoUnitarioNIO || product.costoUnitarioNIO))
        : 0;
    const initialMonto = runningMonto;

    const rows = chronological.map((m) => {
      const entradaUnits = m.cantidad > 0 ? m.cantidad : 0;
      const salidaUnits = m.cantidad < 0 ? Math.abs(m.cantidad) : 0;
      const saldoUnits = m.stockNuevo;
      const costoUnit = m.costoUnitarioNIO;
      const entradaMonto = entradaUnits > 0 ? round2(entradaUnits * costoUnit) : 0;
      const salidaMonto = salidaUnits > 0 ? round2(salidaUnits * costoUnit) : 0;
      runningMonto = round2(Math.max(0, runningMonto + entradaMonto - salidaMonto));
      const costoPromedio = saldoUnits > 0 ? round2(runningMonto / saldoUnits) : costoUnit;

      return {
        movement: m,
        entradaUnits,
        salidaUnits,
        saldoUnits,
        costoPromedio,
        entradaMonto,
        salidaMonto,
        saldoMonto: runningMonto,
      };
    });

    return { product, initialUnits, initialMonto, rows };
  }, [state.products, state.movements, effectiveClassicProdId]);

  const buildNextSkuForCategory = (cat: Category | undefined) => {
    const prefix = (cat?.prefijoSku || 'PRD').trim().toUpperCase();
    let maxNum = 0;
    for (const p of state.products) {
      const upper = p.sku.toUpperCase();
      if (upper.startsWith(`${prefix}-`)) {
        const tail = Number(upper.slice(prefix.length + 1));
        if (Number.isFinite(tail) && tail > maxNum) maxNum = tail;
      }
    }
    return `${prefix}-${String(maxNum + 1).padStart(3, '0')}`;
  };

  const openNewProduct = () => {
    const defaultCat = state.categories[0];
    setEditingProduct(null);
    setProdForm({
      sku: buildNextSkuForCategory(defaultCat),
      nombre: '',
      categoriaId: defaultCat?.id || '',
      unidad: 'Unidad',
      costoUnitarioNIO: 0,
      precioVentaNIO: 0,
      stockActual: 0,
      stockMinimo: defaultCat?.stockMinimoDefault ?? 10,
      activo: true,
      imagenUrl: '',
    });
    setProdModalOpen(true);
  };

  const openEditProduct = (p: Product) => {
    setEditingProduct(p);
    setProdForm({
      sku: p.sku,
      nombre: p.nombre,
      categoriaId: p.categoriaId,
      unidad: p.unidad,
      costoUnitarioNIO: p.costoUnitarioNIO,
      precioVentaNIO: p.precioVentaNIO,
      stockActual: p.stockActual,
      stockMinimo: p.stockMinimo,
      activo: p.activo,
      imagenUrl: p.imagenUrl || '',
    });
    setProdModalOpen(true);
  };

  const handleSaveProduct = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = applyAction(
      (prev) =>
        upsertProduct(prev, {
          id: editingProduct?.id,
          ...prodForm,
        }),
      editingProduct ? 'Producto actualizado.' : 'Producto creado.'
    );
    if (ok) setProdModalOpen(false);
  };

  const openNewCategory = () => {
    setEditingCategory(null);
    setCatForm({
      nombre: '',
      prefijoSku: '',
      descripcion: '',
      categoriaPadreId: '',
      lineaNegocioId: businessLines[0]?.id || '',
      color: '#1E3A8A',
      stockMinimoDefault: 10,
      permitirVentaSinStock: false,
      estado: 'Activa',
      cuentaIngresoId: 'ACC-4101',
      cuentaCostoId: 'ACC-5101',
      cuentaInventarioId: 'ACC-1103',
      cuentaGastoId: '',
    });
    setCatModalOpen(true);
  };

  const openEditCategory = (c: Category) => {
    setEditingCategory(c);
    setCatForm({
      nombre: c.nombre,
      prefijoSku: c.prefijoSku,
      descripcion: c.descripcion,
      categoriaPadreId: c.categoriaPadreId || '',
      lineaNegocioId: c.lineaNegocioId || c.categoriaPadreId || businessLines[0]?.id || '',
      color: c.color,
      stockMinimoDefault: c.stockMinimoDefault,
      permitirVentaSinStock: c.permitirVentaSinStock,
      estado: c.estado,
      cuentaIngresoId: c.cuentaIngresoId || 'ACC-4101',
      cuentaCostoId: c.cuentaCostoId || 'ACC-5101',
      cuentaInventarioId: c.cuentaInventarioId || 'ACC-1103',
      cuentaGastoId: c.cuentaGastoId || '',
    });
    setCatModalOpen(true);
  };

  const handleSaveCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = applyAction(
      (prev) =>
        upsertCategory(prev, {
          id: editingCategory?.id,
          ...catForm,
          categoriaPadreId: catForm.categoriaPadreId || null,
        }),
      editingCategory ? 'Categoría actualizada.' : 'Categoría creada.'
    );
    if (ok) setCatModalOpen(false);
  };

  const handleAdjustSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustProd) return;
    const isNegative =
      adjustForm.tipo === 'AJUSTE_NEGATIVO' || adjustForm.tipo === 'DEVOLUCION_COMPRA';
    const delta = isNegative ? -Math.abs(adjustForm.cantidad) : Math.abs(adjustForm.cantidad);
    const ok = applyAction(
      (prev) =>
        adjustStock(prev, {
          productoId: adjustProd.id,
          cantidadDelta: delta,
          tipo: adjustForm.tipo,
          notas: adjustForm.notas || 'Ajuste manual de inventario',
        }),
      'Movimiento de Kardex registrado.'
    );
    if (ok) setAdjustProd(null);
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setSubTab('productos')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              subTab === 'productos'
                ? 'bg-[#0F172A] text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Package className="h-3.5 w-3.5" /> Productos ({state.products.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('categorias')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              subTab === 'categorias'
                ? 'bg-[#0F172A] text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <FolderTree className="h-3.5 w-3.5" /> Categorías ({state.categories.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('kardex')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              subTab === 'kardex'
                ? 'bg-[#0F172A] text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Layers className="h-3.5 w-3.5" /> Kardex ({state.movements.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('kardex_clasico')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              subTab === 'kardex_clasico'
                ? 'bg-[#0F172A] text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Table2 className="h-3.5 w-3.5" /> Kardex Clásico
          </button>
        </div>

        {subTab === 'productos' && (
          <button
            type="button"
            onClick={openNewProduct}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0F172A] transition-colors"
          >
            <Plus className="h-4 w-4" /> Nuevo Producto
          </button>
        )}
        {subTab === 'categorias' && (
          <button
            type="button"
            onClick={openNewCategory}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0F172A] transition-colors"
          >
            <Plus className="h-4 w-4" /> Nueva Categoría
          </button>
        )}
      </div>

      {/* TAB 1: PRODUCTOS */}
      {subTab === 'productos' && (
        <div className="space-y-4">
          {/* Resumen General de Inventario (Comprobable con Contabilidad 1103) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <p className="text-[11px] font-medium text-slate-500">Ítems en Catálogo (General)</p>
              <p className="mt-1 text-lg font-bold text-slate-900">
                {generalSummary.totalItems} ítem(s)
              </p>
              <p className="text-[11px] text-slate-500">
                {generalSummary.activeItems} activos · {formatNumber(generalSummary.totalUnits)} uds. en stock
                {filteredSummary.totalItems !== generalSummary.totalItems &&
                  ` · Mostrando ${filteredSummary.totalItems}`}
              </p>
            </div>
            <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3.5">
              <p className="text-[11px] font-medium text-[#1E3A8A]">Costo Total de Inventario (CPP)</p>
              <p className="mt-1 text-lg font-bold text-[#1E3A8A]">
                {formatMoney(generalSummary.totalCostNIO, cur, rate)}
              </p>
              <p className="text-[11px] text-slate-600">
                Comprobable con cuenta 1103
                {filteredSummary.totalItems !== generalSummary.totalItems &&
                  ` · Filtrado: ${formatMoney(filteredSummary.totalCostNIO, cur, rate)}`}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <p className="text-[11px] font-medium text-slate-500">Valor Potencial de Venta</p>
              <p className="mt-1 text-lg font-bold text-emerald-700">
                {formatMoney(generalSummary.totalSaleNIO, cur, rate)}
              </p>
              <p className="text-[11px] text-slate-500">
                Margen bruto potencial:{' '}
                {formatMoney(round2(generalSummary.totalSaleNIO - generalSummary.totalCostNIO), cur, rate)}
              </p>
            </div>
          </div>

          {/* Chained Filters */}
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nombre o SKU..."
                className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-1.5 text-xs focus:border-[#1E3A8A] focus:outline-none"
              />
            </div>
            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 focus:border-[#1E3A8A] focus:outline-none"
            >
              <option value="ALL">Todas las categorías</option>
              {state.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre} ({c.prefijoSku})
                </option>
              ))}
            </select>
            <select
              value={stockFilter}
              onChange={(e) => setStockFilter(e.target.value as 'ALL' | StockStatus)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 focus:border-[#1E3A8A] focus:outline-none"
            >
              <option value="ALL">Todos los estados de stock</option>
              <option value="Normal">Stock Normal</option>
              <option value="Bajo">Stock Bajo</option>
              <option value="Agotado">Agotado</option>
            </select>
            <button
              type="button"
              onClick={() => setGroupedView((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                groupedView
                  ? 'border-[#1E3A8A] bg-blue-50 text-[#1E3A8A]'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              {groupedView ? 'Vista agrupada' : 'Agrupar por categoría'}
            </button>
            <button
              type="button"
              onClick={() => setAvailableModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 transition-colors"
              title="Ver reporte de productos disponibles en stock según la categoría seleccionada"
            >
              <ClipboardList className="h-3.5 w-3.5" /> Disponibles
            </button>
          </div>

          {!groupedView ? (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-4 font-semibold">SKU</th>
                      <th className="py-3 px-4 font-semibold">Producto</th>
                      <th className="py-3 px-4 font-semibold">Categoría</th>
                      <th className="py-3 px-4 font-semibold text-right">Costo</th>
                      <th className="py-3 px-4 font-semibold text-right">Precio Venta</th>
                      <th className="py-3 px-4 font-semibold text-right">Stock / Disp.</th>
                      <th className="py-3 px-4 font-semibold text-right">Costo Total</th>
                      <th className="py-3 px-4 font-semibold text-center">Estado</th>
                      <th className="py-3 px-4 font-semibold text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredProducts.map((p) => {
                      const cat = catMap.get(p.categoriaId);
                      const status = getStockStatus(p);
                      const avail = getAvailableStock(p);
                      const totalItemCost = round2(p.stockActual * p.costoUnitarioNIO);
                      return (
                        <tr key={p.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600">
                            {p.sku}
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="flex items-center gap-2.5">
                              {p.imagenUrl ? (
                                <img
                                  src={p.imagenUrl}
                                  alt={p.nombre}
                                  className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 object-cover"
                                />
                              ) : (
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-400">
                                  <Package className="h-4 w-4" />
                                </div>
                              )}
                              <div>
                                <p className="font-medium text-slate-900">{p.nombre}</p>
                                <p className="text-[11px] text-slate-400">{p.unidad}</p>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-4">
                            {cat && (
                              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                                <span
                                  className="h-2 w-2 rounded-full"
                                  style={{ backgroundColor: cat.color }}
                                />
                                {cat.nombre}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right text-slate-600">
                            {formatMoney(p.costoUnitarioNIO, cur, rate)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-semibold text-slate-900">
                            {formatMoney(p.precioVentaNIO, cur, rate)}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <span className="font-semibold text-slate-900">
                              {formatNumber(p.stockActual)}
                            </span>
                            {p.stockReservado > 0 && (
                              <span className="block text-[10px] text-amber-700">
                                Disp: {avail} (Res: {p.stockReservado})
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right font-semibold text-[#1E3A8A]">
                            {formatMoney(totalItemCost, cur, rate)}
                          </td>
                          <td className="py-2.5 px-4 text-center">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                status === 'Normal'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : status === 'Bajo'
                                    ? 'bg-amber-50 text-amber-700'
                                    : 'bg-rose-50 text-rose-700'
                              }`}
                            >
                              {status}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setAdjustProd(p);
                                  setAdjustForm({ tipo: 'AJUSTE_POSITIVO', cantidad: 1, notas: '' });
                                }}
                                className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                                title="Ajustar stock / Kardex"
                              >
                                Ajustar
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditProduct(p)}
                                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                                title="Editar producto"
                              >
                                <Edit2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredProducts.length === 0 && (
                      <tr>
                        <td colSpan={9} className="py-10 text-center text-xs text-slate-400">
                          No hay productos que coincidan con los filtros.
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {filteredProducts.length > 0 && (
                    <tfoot>
                      <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-900">
                        <td colSpan={5} className="py-3 px-4 text-right">
                          Total ({filteredSummary.totalItems} ítem(s)):
                        </td>
                        <td className="py-3 px-4 text-right">
                          {formatNumber(filteredSummary.totalUnits)}
                        </td>
                        <td className="py-3 px-4 text-right text-[#1E3A8A]">
                          {formatMoney(filteredSummary.totalCostNIO, cur, rate)}
                        </td>
                        <td colSpan={2} />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {groupedByCategory.map(([catId, prods]) => {
                const cat = catMap.get(catId);
                const valNIO = prods.reduce(
                  (acc, p) => acc + Math.max(0, p.stockActual) * p.costoUnitarioNIO,
                  0
                );
                return (
                  <div key={catId} className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-3 w-3 rounded-full"
                          style={{ backgroundColor: cat?.color || '#1E3A8A' }}
                        />
                        <h4 className="text-sm font-semibold text-slate-900">
                          {cat?.nombre || 'Sin categoría'}
                        </h4>
                        <span className="text-xs text-slate-400">({prods.length} ítems)</span>
                      </div>
                      <p className="text-xs font-semibold text-slate-700">
                        Valorización: {formatMoney(valNIO, cur, rate)}
                      </p>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {prods.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/50 p-3"
                        >
                          <div>
                            <p className="text-xs font-semibold text-slate-800">{p.nombre}</p>
                            <p className="text-[11px] text-slate-500">
                              {p.sku} · Venta: {formatMoney(p.precioVentaNIO, cur, rate)}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-sm font-bold text-slate-900">{p.stockActual}</p>
                            <p className="text-[10px] text-slate-500">{p.unidad}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: CATEGORÍAS */}
      {subTab === 'categorias' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {state.categories.map((c) => {
            const count = state.products.filter((p) => p.categoriaId === c.id).length;
            return (
              <div
                key={c.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="h-3.5 w-3.5 rounded-full shrink-0"
                        style={{ backgroundColor: c.color }}
                      />
                      <div>
                        <h4 className="text-sm font-semibold text-slate-900">{c.nombre}</h4>
                        <p className="text-[11px] font-mono text-slate-500">
                          {c.id} · Prefijo: {c.prefijoSku}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        c.estado === 'Activa'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {c.estado}
                    </span>
                  </div>
                  <p className="mt-2.5 text-xs text-slate-600">
                    {c.descripcion || 'Sin descripción.'}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-slate-500">
                    {(() => {
                      const bl = businessLines.find(
                        (b) => b.id === (c.lineaNegocioId || c.categoriaPadreId || c.id)
                      );
                      return bl ? (
                        <span className="rounded bg-blue-50 px-2 py-0.5 font-medium text-[#1E3A8A]">
                          Línea: {bl.nombre}
                        </span>
                      ) : null;
                    })()}
                    <span className="rounded bg-slate-100 px-2 py-0.5">
                      {count} producto(s)
                    </span>
                    <span className="rounded bg-slate-100 px-2 py-0.5">
                      Stock mín. default: {c.stockMinimoDefault}
                    </span>
                    <span className="rounded bg-slate-100 px-2 py-0.5">
                      {c.permitirVentaSinStock ? 'Permite venta sin stock' : 'Bloquea stock negativo'}
                    </span>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                  {count > 0 && state.categories.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setReassignSource(c);
                        const other = state.categories.find((x) => x.id !== c.id);
                        setReassignTargetId(other?.id || '');
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                    >
                      <ArrowLeftRight className="h-3 w-3" /> Reasignar
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditCategory(c)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Edit2 className="h-3 w-3" /> Editar
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      applyAction((prev) => deleteCategory(prev, c.id), 'Categoría eliminada.')
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2.5 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3 w-3" /> Eliminar
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 3: KARDEX */}
      {subTab === 'kardex' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-12 text-xs">
            <div className="relative sm:col-span-5">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={kardexSearch}
                onChange={(e) => setKardexSearch(e.target.value)}
                placeholder="Buscar por producto, referencia, usuario o notas..."
                className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 focus:border-[#1E3A8A] focus:outline-none"
              />
            </div>
            <SearchableSelect
              value={kardexProdFilter}
              onChange={(val) => setKardexProdFilter(val)}
              options={[
                { value: 'ALL', label: `Todos los productos (${state.products.length})` },
                ...state.products
                  .slice()
                  .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }))
                  .map((p) => ({
                    value: p.id,
                    label: `${p.sku} · ${p.nombre}`,
                    sublabel: `Stock: ${p.stockActual}`,
                  })),
              ]}
              placeholder="Filtrar por producto..."
              searchPlaceholder="Buscar por nombre o SKU..."
              className="sm:col-span-4"
            />
            <select
              value={kardexTypeFilter}
              onChange={(e) => setKardexTypeFilter(e.target.value)}
              className="sm:col-span-3 rounded-lg border border-slate-200 px-3 py-2 bg-white"
            >
              <option value="ALL">Todos los tipos</option>
              <option value="ENTRADA_COMPRA">ENTRADA_COMPRA</option>
              <option value="SALIDA_VENTA">SALIDA_VENTA</option>
              <option value="AJUSTE_POSITIVO">AJUSTE_POSITIVO</option>
              <option value="AJUSTE_NEGATIVO">AJUSTE_NEGATIVO</option>
              <option value="DEVOLUCION_VENTA">DEVOLUCION_VENTA</option>
              <option value="DEVOLUCION_COMPRA">DEVOLUCION_COMPRA</option>
            </select>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4 font-semibold">Fecha</th>
                    <th className="py-3 px-4 font-semibold">Producto</th>
                    <th className="py-3 px-4 font-semibold">Línea</th>
                    <th className="py-3 px-4 font-semibold">Tipo</th>
                    <th className="py-3 px-4 font-semibold text-right">Cantidad</th>
                    <th className="py-3 px-4 font-semibold text-right">Anterior → Nuevo</th>
                    <th className="py-3 px-4 font-semibold">Referencia / Notas</th>
                    <th className="py-3 px-4 font-semibold text-right">Detalle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredMovements.map((m) => {
                    const prod = state.products.find((p) => p.id === m.productoId);
                    const lineLabel =
                      getBusinessLineNamesForCategoryIds(state, [prod?.categoriaId]).join(', ') ||
                      'General';
                    return (
                    <tr
                      key={m.id}
                      onClick={() => setViewingMovement(m)}
                      className="cursor-pointer hover:bg-blue-50/40 transition-colors"
                    >
                      <td className="py-2.5 px-4 text-slate-600">{formatDateTimeNI(m.fecha)}</td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{m.productoNombre}</td>
                      <td className="py-2.5 px-4">
                        <span className="inline-block rounded bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-[#1E3A8A]">
                          {lineLabel}
                        </span>
                      </td>
                      <td className="py-2.5 px-4">
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                          {m.tipo}
                        </span>
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-semibold ${
                          m.cantidad > 0
                            ? 'text-emerald-700'
                            : m.cantidad < 0
                              ? 'text-rose-700'
                              : 'text-amber-700'
                        }`}
                      >
                        {m.cantidad > 0 ? `+${m.cantidad}` : m.cantidad}
                      </td>
                      <td className="py-2.5 px-4 text-right text-slate-600">
                        {m.stockAnterior} → <strong className="text-slate-900">{m.stockNuevo}</strong>
                      </td>
                      <td className="py-2.5 px-4 text-slate-500">
                        {m.referenciaTipo} {m.referenciaId} {m.notas ? `· ${m.notas}` : ''}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setViewingMovement(m);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-[#1E3A8A] hover:bg-blue-50"
                        >
                          <Eye className="h-3 w-3" /> Ver
                        </button>
                      </td>
                    </tr>
                    );
                  })}
                  {filteredMovements.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-xs text-slate-400">
                        No hay movimientos que coincidan con el filtro.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: KARDEX CLÁSICO POR PRODUCTO */}
      {subTab === 'kardex_clasico' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 grid grid-cols-1 gap-3 sm:grid-cols-12 items-center text-xs">
            <div className="sm:col-span-6">
              <label className="block font-medium text-slate-700 mb-1">
                Producto para Kardex Clásico
              </label>
              <SearchableSelect
                value={effectiveClassicProdId}
                onChange={(val) => setClassicProdId(val)}
                options={state.products
                  .slice()
                  .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }))
                  .map((p) => ({
                    value: p.id,
                    label: `${p.sku} · ${p.nombre} (Stock: ${p.stockActual})`,
                  }))}
                placeholder="Seleccionar producto..."
                searchPlaceholder="Buscar por nombre o SKU..."
              />
            </div>
            {classicKardexData.product && (
              <div className="sm:col-span-6 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                  <span className="block text-[10px] uppercase text-slate-400">Stock Actual</span>
                  <span className="text-sm font-bold text-slate-900">
                    {formatNumber(classicKardexData.product.stockActual)}
                  </span>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                  <span className="block text-[10px] uppercase text-slate-400">Costo Prom.</span>
                  <span className="text-sm font-bold text-[#1E3A8A]">
                    {formatMoney(classicKardexData.product.costoUnitarioNIO, cur, rate)}
                  </span>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                  <span className="block text-[10px] uppercase text-slate-400">Saldo Monetario</span>
                  <span className="text-sm font-bold text-emerald-700">
                    {formatMoney(
                      classicKardexData.product.stockActual *
                        classicKardexData.product.costoUnitarioNIO,
                      cur,
                      rate
                    )}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-[#0F172A] text-white text-[11px] uppercase tracking-wider">
                    <th rowSpan={2} className="py-2.5 px-3 border border-slate-700">
                      Fecha
                    </th>
                    <th rowSpan={2} className="py-2.5 px-3 border border-slate-700">
                      Tipo Movimiento
                    </th>
                    <th colSpan={3} className="py-2 px-3 text-center border border-slate-700">
                      Control Unitario
                    </th>
                    <th colSpan={1} className="py-2 px-3 text-center border border-slate-700">
                      Costo
                    </th>
                    <th colSpan={3} className="py-2 px-3 text-center border border-slate-700">
                      Control Monetario
                    </th>
                  </tr>
                  <tr className="bg-[#1E3A8A] text-white text-[10px] uppercase tracking-wider">
                    <th className="py-2 px-3 text-right border border-blue-800">Entradas</th>
                    <th className="py-2 px-3 text-right border border-blue-800">Salidas</th>
                    <th className="py-2 px-3 text-right border border-blue-800">Saldo</th>
                    <th className="py-2 px-3 text-right border border-blue-800">Promedio</th>
                    <th className="py-2 px-3 text-right border border-blue-800">Entradas</th>
                    <th className="py-2 px-3 text-right border border-blue-800">Salidas</th>
                    <th className="py-2 px-3 text-right border border-blue-800">Saldo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {classicKardexData.initialUnits > 0 && (
                    <tr className="bg-slate-50/80 text-slate-600">
                      <td className="py-2 px-3 border-r border-slate-100">—</td>
                      <td className="py-2 px-3 border-r border-slate-100 font-medium">
                        Saldo Inicial
                      </td>
                      <td className="py-2 px-3 text-right border-r border-slate-100">—</td>
                      <td className="py-2 px-3 text-right border-r border-slate-100">—</td>
                      <td className="py-2 px-3 text-right font-semibold border-r border-slate-100">
                        {formatNumber(classicKardexData.initialUnits)}
                      </td>
                      <td className="py-2 px-3 text-right border-r border-slate-100">
                        {formatMoney(
                          classicKardexData.initialUnits > 0
                            ? classicKardexData.initialMonto / classicKardexData.initialUnits
                            : 0,
                          cur,
                          rate
                        )}
                      </td>
                      <td className="py-2 px-3 text-right border-r border-slate-100">—</td>
                      <td className="py-2 px-3 text-right border-r border-slate-100">—</td>
                      <td className="py-2 px-3 text-right font-semibold">
                        {formatMoney(classicKardexData.initialMonto, cur, rate)}
                      </td>
                    </tr>
                  )}
                  {classicKardexData.rows.map((r) => (
                    <tr
                      key={r.movement.id}
                      onClick={() => setViewingMovement(r.movement)}
                      className="cursor-pointer hover:bg-blue-50/50 transition-colors"
                      title="Clic para ver información completa del movimiento"
                    >
                      <td className="py-2 px-3 border-r border-slate-100 text-slate-600 whitespace-nowrap">
                        {formatDateTimeNI(r.movement.fecha)}
                      </td>
                      <td className="py-2 px-3 border-r border-slate-100">
                        <span className="font-medium text-slate-800">{r.movement.tipo}</span>
                        {r.movement.referenciaId && (
                          <span className="block text-[10px] text-slate-400">
                            {r.movement.referenciaTipo} {r.movement.referenciaId}
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-right border-r border-slate-100 text-emerald-700 font-medium">
                        {r.entradaUnits > 0 ? formatNumber(r.entradaUnits) : '—'}
                      </td>
                      <td className="py-2 px-3 text-right border-r border-slate-100 text-rose-700 font-medium">
                        {r.salidaUnits > 0 ? formatNumber(r.salidaUnits) : '—'}
                      </td>
                      <td className="py-2 px-3 text-right border-r border-slate-100 font-bold text-slate-900">
                        {formatNumber(r.saldoUnits)}
                      </td>
                      <td className="py-2 px-3 text-right border-r border-slate-100 text-slate-700">
                        {formatMoney(r.costoPromedio, cur, rate)}
                      </td>
                      <td className="py-2 px-3 text-right border-r border-slate-100 text-emerald-700">
                        {r.entradaMonto > 0 ? formatMoney(r.entradaMonto, cur, rate) : '—'}
                      </td>
                      <td className="py-2 px-3 text-right border-r border-slate-100 text-rose-700">
                        {r.salidaMonto > 0 ? formatMoney(r.salidaMonto, cur, rate) : '—'}
                      </td>
                      <td className="py-2 px-3 text-right font-bold text-slate-900">
                        {formatMoney(r.saldoMonto, cur, rate)}
                      </td>
                    </tr>
                  ))}
                  {classicKardexData.rows.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-xs text-slate-400">
                        Este producto aún no tiene movimientos registrados en Kardex.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Product Modal */}
      <Modal
        open={prodModalOpen}
        onClose={() => setProdModalOpen(false)}
        title={editingProduct ? 'Editar Producto' : 'Nuevo Producto'}
        subtitle="Todo producto debe estar vinculado a una categoría activa"
      >
        <form onSubmit={handleSaveProduct} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Categoría *</label>
              <select
                required
                value={prodForm.categoriaId}
                onChange={(e) => {
                  const cat = catMap.get(e.target.value);
                  setProdForm((f) => ({
                    ...f,
                    categoriaId: e.target.value,
                    sku: !editingProduct ? buildNextSkuForCategory(cat) : f.sku,
                    stockMinimo: !editingProduct && cat ? cat.stockMinimoDefault : f.stockMinimo,
                  }));
                }}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              >
                {state.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre} ({c.prefijoSku})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">SKU *</label>
              <input
                required
                value={prodForm.sku}
                onChange={(e) => setProdForm((f) => ({ ...f, sku: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono uppercase"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Nombre del producto *</label>
              <input
                required
                value={prodForm.nombre}
                onChange={(e) => setProdForm((f) => ({ ...f, nombre: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Unidad</label>
              <input
                value={prodForm.unidad}
                onChange={(e) => setProdForm((f) => ({ ...f, unidad: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Costo (C$)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={prodForm.costoUnitarioNIO}
                onChange={(e) =>
                  setProdForm((f) => ({ ...f, costoUnitarioNIO: Number(e.target.value) }))
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Precio Venta (C$)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={prodForm.precioVentaNIO}
                onChange={(e) =>
                  setProdForm((f) => ({ ...f, precioVentaNIO: Number(e.target.value) }))
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Stock Actual</label>
              <input
                type="number"
                min="0"
                disabled={Boolean(editingProduct)}
                value={prodForm.stockActual}
                onChange={(e) =>
                  setProdForm((f) => ({ ...f, stockActual: Number(e.target.value) }))
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Stock Mínimo</label>
              <input
                type="number"
                min="0"
                value={prodForm.stockMinimo}
                onChange={(e) =>
                  setProdForm((f) => ({ ...f, stockMinimo: Number(e.target.value) }))
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2">
            <label className="block font-medium text-slate-700">
              Imagen del producto (opcional)
            </label>
            <div className="flex flex-wrap items-center gap-3">
              {prodForm.imagenUrl ? (
                <img
                  src={prodForm.imagenUrl}
                  alt="Vista previa"
                  className="h-14 w-14 rounded-lg border border-slate-200 object-cover bg-white"
                />
              ) : (
                <div className="flex h-14 w-14 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white text-slate-400">
                  <ImagePlus className="h-5 w-5" />
                </div>
              )}
              <div className="flex-1 min-w-[180px] space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100">
                    <ImagePlus className="h-3.5 w-3.5 text-[#1E3A8A]" />
                    Subir foto (PC / Celular)
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        try {
                          const dataUrl = await compressImageFile(file, 240, 0.75);
                          setProdForm((f) => ({ ...f, imagenUrl: dataUrl }));
                        } catch {
                          // ignore invalid image
                        }
                      }}
                    />
                  </label>
                  {prodForm.imagenUrl && (
                    <button
                      type="button"
                      onClick={() => setProdForm((f) => ({ ...f, imagenUrl: '' }))}
                      className="rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-rose-600 hover:bg-rose-50"
                    >
                      Quitar
                    </button>
                  )}
                </div>
                <input
                  type="url"
                  value={prodForm.imagenUrl.startsWith('data:') ? '' : prodForm.imagenUrl}
                  onChange={(e) => setProdForm((f) => ({ ...f, imagenUrl: e.target.value }))}
                  placeholder="O pega una URL de imagen (https://...)"
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]"
                />
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2 text-slate-700">
            <input
              type="checkbox"
              checked={prodForm.activo}
              onChange={(e) => setProdForm((f) => ({ ...f, activo: e.target.checked }))}
            />
            Producto activo para ventas y compras
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setProdModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-600"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white hover:bg-[#0F172A]"
            >
              Guardar Producto
            </button>
          </div>
        </form>
      </Modal>

      {/* Category Modal */}
      <Modal
        open={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        title={editingCategory ? 'Editar Categoría' : 'Nueva Categoría'}
        subtitle="Configura prefijo SKU, stock mínimo por defecto y regla de venta sin stock"
      >
        <form onSubmit={handleSaveCategory} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Nombre *</label>
              <input
                required
                value={catForm.nombre}
                onChange={(e) => setCatForm((f) => ({ ...f, nombre: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Prefijo SKU *</label>
              <input
                required
                value={catForm.prefijoSku}
                onChange={(e) => setCatForm((f) => ({ ...f, prefijoSku: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 uppercase font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Descripción</label>
            <input
              value={catForm.descripcion}
              onChange={(e) => setCatForm((f) => ({ ...f, descripcion: e.target.value }))}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Color visual</label>
              <input
                type="color"
                value={catForm.color}
                onChange={(e) => setCatForm((f) => ({ ...f, color: e.target.value }))}
                className="h-9 w-full rounded-lg border border-slate-200 p-1"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Stock mín. defecto</label>
              <input
                type="number"
                min="0"
                value={catForm.stockMinimoDefault}
                onChange={(e) =>
                  setCatForm((f) => ({ ...f, stockMinimoDefault: Number(e.target.value) }))
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Estado</label>
              <select
                value={catForm.estado}
                onChange={(e) =>
                  setCatForm((f) => ({ ...f, estado: e.target.value as 'Activa' | 'Inactiva' }))
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              >
                <option value="Activa">Activa</option>
                <option value="Inactiva">Inactiva</option>
              </select>
            </div>
          </div>
          <label className="flex items-center gap-2 text-slate-700">
            <input
              type="checkbox"
              checked={catForm.permitirVentaSinStock}
              onChange={(e) =>
                setCatForm((f) => ({ ...f, permitirVentaSinStock: e.target.checked }))
              }
            />
            Permitir venta sin stock (heredable por sus productos)
          </label>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
            <div>
              <label className="block text-[11px] font-semibold text-slate-800 mb-1">
                Línea de Negocio a la que pertenece esta Categoría
              </label>
              <select
                value={catForm.lineaNegocioId}
                onChange={(e) =>
                  setCatForm((f) => ({ ...f, lineaNegocioId: e.target.value }))
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2"
              >
                {businessLines
                  .filter((b) => b.activo || b.id === catForm.lineaNegocioId)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.nombre}
                    </option>
                  ))}
              </select>
              <p className="mt-1 text-[11px] text-slate-500">
                La cuenta de inventario y los reportes financieros se parametrizan en{' '}
                <span className="font-medium text-slate-700">Parametrización → Líneas de Negocio</span>.
              </p>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCatModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-600"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white hover:bg-[#0F172A]"
            >
              Guardar Categoría
            </button>
          </div>
        </form>
      </Modal>

      {/* Reassign Category Products Modal */}
      <Modal
        open={Boolean(reassignSource)}
        onClose={() => setReassignSource(null)}
        title="Reasignar Productos de Categoría"
        subtitle={`Mover productos desde "${reassignSource?.nombre}" hacia otra categoría`}
        maxWidth="max-w-md"
      >
        <div className="space-y-4 text-xs">
          <select
            value={reassignTargetId}
            onChange={(e) => setReassignTargetId(e.target.value)}
            className="w-full rounded-lg border border-slate-200 px-3 py-2"
          >
            {state.categories
              .filter((c) => c.id !== reassignSource?.id)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
          </select>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReassignSource(null)}
              className="rounded-lg border border-slate-200 px-4 py-2"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                if (!reassignSource) return;
                const ok = applyAction(
                  (prev) => reassignCategoryProducts(prev, reassignSource.id, reassignTargetId),
                  'Productos reasignados.'
                );
                if (ok) setReassignSource(null);
              }}
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white"
            >
              Confirmar Reasignación
            </button>
          </div>
        </div>
      </Modal>

      {/* Adjust Stock Modal */}
      <Modal
        open={Boolean(adjustProd)}
        onClose={() => setAdjustProd(null)}
        title={`Ajuste de Stock: ${adjustProd?.nombre || ''}`}
        subtitle={`Stock actual: ${adjustProd?.stockActual ?? 0} ${adjustProd?.unidad || ''}`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleAdjustSubmit} className="space-y-4 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Tipo de movimiento</label>
            <select
              value={adjustForm.tipo}
              onChange={(e) =>
                setAdjustForm((f) => ({
                  ...f,
                  tipo: e.target.value as typeof adjustForm.tipo,
                }))
              }
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            >
              <option value="AJUSTE_POSITIVO">Ajuste Positivo (+)</option>
              <option value="AJUSTE_NEGATIVO">Ajuste Negativo (-)</option>
              <option value="DEVOLUCION_VENTA">Devolución de Venta (+)</option>
              <option value="DEVOLUCION_COMPRA">Devolución a Proveedor (-)</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Cantidad</label>
            <input
              type="number"
              min="1"
              required
              value={adjustForm.cantidad}
              onChange={(e) => setAdjustForm((f) => ({ ...f, cantidad: Number(e.target.value) }))}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Motivo / Notas</label>
            <input
              required
              value={adjustForm.notas}
              onChange={(e) => setAdjustForm((f) => ({ ...f, notas: e.target.value }))}
              placeholder="Ej. Conteo físico, merma, devolución..."
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAdjustProd(null)}
              className="rounded-lg border border-slate-200 px-4 py-2"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white"
            >
              Registrar Movimiento
            </button>
          </div>
        </form>
      </Modal>

      {/* Movement Detail Modal */}
      <Modal
        open={Boolean(viewingMovement)}
        onClose={() => setViewingMovement(null)}
        title={viewingMovement ? `Detalle de Movimiento ${viewingMovement.id}` : ''}
        subtitle={viewingMovement ? formatDateTimeNI(viewingMovement.fecha) : undefined}
        maxWidth="max-w-2xl"
      >
        {viewingMovement && (() => {
          const linkedPurchase =
            viewingMovement.referenciaTipo === 'Compra' && viewingMovement.referenciaId
              ? state.purchases.find((p) => p.id === viewingMovement.referenciaId)
              : undefined;
          const linkedSale =
            viewingMovement.referenciaTipo === 'Venta' && viewingMovement.referenciaId
              ? state.sales.find((s) => s.id === viewingMovement.referenciaId)
              : undefined;
          const movValorNIO = round2(
            Math.abs(viewingMovement.cantidad) * viewingMovement.costoUnitarioNIO
          );

          return (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-3">
                <div>
                  <span className="text-[10px] uppercase text-slate-400">Producto</span>
                  <p className="font-semibold text-slate-900">{viewingMovement.productoNombre}</p>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-400">Tipo de Movimiento</span>
                  <p className="font-semibold text-[#1E3A8A]">{viewingMovement.tipo}</p>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-400">Usuario</span>
                  <p className="font-medium text-slate-800">{viewingMovement.usuario}</p>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-400">Línea de Negocio</span>
                  <p className="font-semibold text-[#1E3A8A]">
                    {(() => {
                      const prod = state.products.find((p) => p.id === viewingMovement.productoId);
                      return (
                        getBusinessLineNamesForCategoryIds(state, [prod?.categoriaId]).join(', ') ||
                        'General'
                      );
                    })()}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-400">Cantidad</span>
                  <p
                    className={`font-bold ${
                      viewingMovement.cantidad > 0
                        ? 'text-emerald-700'
                        : viewingMovement.cantidad < 0
                          ? 'text-rose-700'
                          : 'text-amber-700'
                    }`}
                  >
                    {viewingMovement.cantidad > 0
                      ? `+${viewingMovement.cantidad}`
                      : viewingMovement.cantidad}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-400">Stock Anterior → Nuevo</span>
                  <p className="font-semibold text-slate-900">
                    {viewingMovement.stockAnterior} → {viewingMovement.stockNuevo}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-400">Costo Unit. / Valor</span>
                  <p className="font-semibold text-slate-900">
                    {formatMoney(viewingMovement.costoUnitarioNIO, cur, rate)} ·{' '}
                    {formatMoney(movValorNIO, cur, rate)}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-400">Referencia</span>
                  <p className="font-medium text-slate-800">
                    {viewingMovement.referenciaTipo}{' '}
                    {viewingMovement.referenciaId ? `(${viewingMovement.referenciaId})` : ''}
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <span className="text-[10px] uppercase text-slate-400">Notas / Detalle</span>
                  <p className="font-medium text-slate-800">{viewingMovement.notas || '—'}</p>
                </div>
              </div>

              {linkedPurchase && (
                <div className="rounded-lg border border-blue-200 bg-blue-50/40 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-[#1E3A8A]">
                      Documento Vinculado: Compra {linkedPurchase.numero}
                    </p>
                    <span className="font-semibold text-slate-900">
                      Total: {formatMoney(linkedPurchase.totalNIO, cur, linkedPurchase.tasaCambio || rate)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-700">
                    Proveedor: <strong>{linkedPurchase.proveedor}</strong> · Pago:{' '}
                    {linkedPurchase.metodoPago} ({linkedPurchase.estadoPago})
                  </p>
                  <div className="rounded border border-slate-200 bg-white overflow-hidden">
                    <table className="w-full text-left text-[11px]">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                          <th className="py-1.5 px-2.5">Producto</th>
                          <th className="py-1.5 px-2.5 text-right">Cant.</th>
                          <th className="py-1.5 px-2.5 text-right">Subtotal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {linkedPurchase.lineas.map((l) => (
                          <tr key={l.id}>
                            <td className="py-1.5 px-2.5 font-medium">{l.productoNombre}</td>
                            <td className="py-1.5 px-2.5 text-right">{l.cantidad}</td>
                            <td className="py-1.5 px-2.5 text-right font-semibold">
                              {formatMoney(l.subtotalNIO, cur, linkedPurchase.tasaCambio || rate)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {linkedSale && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-emerald-800">
                      Documento Vinculado: Venta {linkedSale.numero}
                    </p>
                    <span className="font-semibold text-slate-900">
                      Total: {formatMoney(linkedSale.totalNIO, cur, linkedSale.tasaCambio || rate)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-700">
                    Cliente: <strong>{linkedSale.cliente}</strong> · Pago:{' '}
                    {linkedSale.metodoPago} ({linkedSale.estadoPago})
                  </p>
                  <div className="rounded border border-slate-200 bg-white overflow-hidden">
                    <table className="w-full text-left text-[11px]">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                          <th className="py-1.5 px-2.5">Producto</th>
                          <th className="py-1.5 px-2.5 text-right">Cant.</th>
                          <th className="py-1.5 px-2.5 text-right">Subtotal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {linkedSale.lineas.map((l) => (
                          <tr key={l.id}>
                            <td className="py-1.5 px-2.5 font-medium">{l.productoNombre}</td>
                            <td className="py-1.5 px-2.5 text-right">{l.cantidad}</td>
                            <td className="py-1.5 px-2.5 text-right font-semibold">
                              {formatMoney(l.subtotalNIO, cur, linkedSale.tasaCambio || rate)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setViewingMovement(null)}
                  className="rounded-lg bg-[#0F172A] px-4 py-2 font-semibold text-white"
                >
                  Cerrar
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <AvailableStockModal
        open={availableModalOpen}
        onClose={() => setAvailableModalOpen(false)}
        state={state}
        initialCategoryId={catFilter}
      />
    </div>
  );
};
