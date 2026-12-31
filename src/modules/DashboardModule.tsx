import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  Boxes,
  CreditCard,
  DollarSign,
  ShoppingBag,
  SlidersHorizontal,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { KpiCard } from '../components/ui/KpiCard';
import { Modal } from '../components/ui/Modal';
import type { AppState } from '../types/domain';
import {
  computeCashFlowByPeriod,
  computeCategoryPerformance,
  computeDashboardKPIs,
  computeExpensesByRubro,
  computeTopPurchasedProducts,
  computeTopSoldProducts,
  isPayableOverdue,
  isReceivableOverdue,
} from '../utils/analytics';
import { formatMoney, formatNumber, getStockStatus } from '../utils/formatters';

interface Props {
  state: AppState;
  onNavigate: (tab: string) => void;
}

type WidgetId =
  | 'alerts'
  | 'kpi_ingresos'
  | 'kpi_utilidad_bruta'
  | 'kpi_gastos_op'
  | 'kpi_utilidad_neta'
  | 'kpi_liquidez'
  | 'kpi_inventario'
  | 'kpi_cxc'
  | 'kpi_cxp'
  | 'chart_flujo'
  | 'chart_gastos_rubro'
  | 'chart_top_vendidos'
  | 'chart_top_comprados'
  | 'table_categorias';

const DASHBOARD_STORAGE_KEY = 'rhema_dashboard_widgets_v1';

const WIDGET_GROUPS: Array<{
  group: string;
  items: Array<{ id: WidgetId; label: string; desc: string }>;
}> = [
  {
    group: 'Alertas',
    items: [
      { id: 'alerts', label: 'Alertas operativas', desc: 'Stock bajo/agotado, CxC y CxP vencidas' },
    ],
  },
  {
    group: 'Tarjetas KPI',
    items: [
      { id: 'kpi_ingresos', label: 'Ingresos por Ventas', desc: 'Total facturado y cobrado en caja' },
      { id: 'kpi_utilidad_bruta', label: 'Utilidad Bruta', desc: 'Ventas menos costo de ventas' },
      { id: 'kpi_gastos_op', label: 'Gastos Operativos', desc: 'Gastos fuera de compras de inventario' },
      { id: 'kpi_utilidad_neta', label: 'Utilidad Neta Estimada', desc: 'Utilidad bruta + extra - gastos op.' },
      { id: 'kpi_liquidez', label: 'Liquidez en Caja/Bancos', desc: 'Saldo total disponible en cuentas' },
      { id: 'kpi_inventario', label: 'Valor de Inventario', desc: 'Valor al costo CPP y potencial venta' },
      { id: 'kpi_cxc', label: 'Saldo por Cobrar (CxC)', desc: 'Créditos pendientes de clientes' },
      { id: 'kpi_cxp', label: 'Saldo por Pagar (CxP)', desc: 'Facturas pendientes a proveedores' },
    ],
  },
  {
    group: 'Gráficos y Tablas',
    items: [
      { id: 'chart_flujo', label: 'Flujo de Ingresos vs. Egresos', desc: 'Comparativo mensual de caja' },
      { id: 'chart_gastos_rubro', label: 'Desglose de Gastos por Rubro', desc: 'Distribución por categoría de gasto' },
      { id: 'chart_top_vendidos', label: 'Top Productos Más Vendidos', desc: 'Unidades e ingresos generados' },
      { id: 'chart_top_comprados', label: 'Top Productos Más Comprados', desc: 'Unidades adquiridas y monto' },
      { id: 'table_categorias', label: 'Consolidado por Categoría', desc: 'Stock, valorización, ventas y margen' },
    ],
  },
];

const DEFAULT_VISIBLE: Record<WidgetId, boolean> = {
  alerts: true,
  kpi_ingresos: true,
  kpi_utilidad_bruta: true,
  kpi_gastos_op: true,
  kpi_utilidad_neta: true,
  kpi_liquidez: true,
  kpi_inventario: true,
  kpi_cxc: true,
  kpi_cxp: true,
  chart_flujo: true,
  chart_gastos_rubro: true,
  chart_top_vendidos: true,
  chart_top_comprados: true,
  table_categorias: true,
};

function loadVisibleWidgets(): Record<WidgetId, boolean> {
  try {
    const raw = localStorage.getItem(DASHBOARD_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Record<WidgetId, boolean>>;
      return { ...DEFAULT_VISIBLE, ...parsed };
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_VISIBLE };
}

export const DashboardModule: React.FC<Props> = ({ state, onNavigate }) => {
  const { monedaBaseReportes: cur, tasaCambio: rate } = state.config;
  const [visible, setVisible] = useState<Record<WidgetId, boolean>>(() => loadVisibleWidgets());
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [periodMonth, setPeriodMonth] = useState<string>('');
  const currentMonth = new Date().toISOString().slice(0, 7);

  const periodSales = useMemo(
    () => (periodMonth ? state.sales.filter((s) => s.fecha.startsWith(periodMonth)) : state.sales),
    [state.sales, periodMonth]
  );
  const periodPurchases = useMemo(
    () =>
      periodMonth
        ? state.purchases.filter((p) => p.fecha.startsWith(periodMonth))
        : state.purchases,
    [state.purchases, periodMonth]
  );
  const periodCashFlow = useMemo(
    () =>
      periodMonth ? state.cashFlow.filter((c) => c.fecha.startsWith(periodMonth)) : state.cashFlow,
    [state.cashFlow, periodMonth]
  );

  const updateVisible = (next: Record<WidgetId, boolean>) => {
    setVisible(next);
    try {
      localStorage.setItem(DASHBOARD_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const toggleWidget = (id: WidgetId) => {
    updateVisible({ ...visible, [id]: !visible[id] });
  };

  const kpis = useMemo(
    () =>
      computeDashboardKPIs({
        sales: periodSales,
        purchases: periodPurchases,
        cashFlow: periodCashFlow,
        receivables: state.receivables,
        payables: state.payables,
        accounts: state.accounts,
        products: state.products,
        tasaCambio: rate,
      }),
    [periodSales, periodPurchases, periodCashFlow, state.receivables, state.payables, state.accounts, state.products, rate]
  );

  const topSold = useMemo(
    () => computeTopSoldProducts(periodSales, state.categories, 5),
    [periodSales, state.categories]
  );
  const topPurchased = useMemo(
    () => computeTopPurchasedProducts(periodPurchases, state.categories, 5),
    [periodPurchases, state.categories]
  );
  const catPerf = useMemo(
    () => computeCategoryPerformance(state.categories, state.products, periodSales),
    [state.categories, state.products, periodSales]
  );
  const periodFlow = useMemo(() => computeCashFlowByPeriod(state.cashFlow), [state.cashFlow]);
  const expensesByRubro = useMemo(() => computeExpensesByRubro(periodCashFlow), [periodCashFlow]);

  const lowStockProducts = state.products.filter(
    (p) => p.activo && getStockStatus(p) !== 'Normal'
  );
  const overdueCxC = state.receivables.filter((r) => isReceivableOverdue(r));
  const overdueCxP = state.payables.filter((p) => isPayableOverdue(p));

  const maxSoldAmount = Math.max(1, ...topSold.map((t) => t.montoNIO));
  const maxPurchasedAmount = Math.max(1, ...topPurchased.map((t) => t.montoNIO));
  const maxFlowAmount = Math.max(
    1,
    ...periodFlow.map((p) =>
      Math.max(p.ingresosOperativosNIO + p.ingresosExtraordinariosNIO, p.gastosOperativosNIO + p.costoComprasNIO)
    )
  );

  const hasAnyKpi =
    visible.kpi_ingresos ||
    visible.kpi_utilidad_bruta ||
    visible.kpi_gastos_op ||
    visible.kpi_utilidad_neta ||
    visible.kpi_liquidez ||
    visible.kpi_inventario ||
    visible.kpi_cxc ||
    visible.kpi_cxp;

  return (
    <div className="space-y-6">
      {/* Header + Period Filter + Customize Button */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Resumen Ejecutivo {periodMonth ? `· ${periodMonth}` : ''}
          </h2>
          <p className="text-xs text-slate-500">
            Indicadores en tiempo real en {cur === 'NIO' ? 'Córdobas (C$)' : 'Dólares ($)'}
            {periodMonth ? ` · Filtrado al mes ${periodMonth}` : ' · Todo el historial'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 text-xs">
            <button
              type="button"
              onClick={() => setPeriodMonth('')}
              className={`rounded-md px-2.5 py-1 font-medium ${
                !periodMonth ? 'bg-[#1E3A8A] text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              Todo
            </button>
            <button
              type="button"
              onClick={() => setPeriodMonth(currentMonth)}
              className={`rounded-md px-2.5 py-1 font-medium ${
                periodMonth === currentMonth
                  ? 'bg-[#1E3A8A] text-white'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              Este mes
            </button>
            <input
              type="month"
              value={periodMonth}
              onChange={(e) => setPeriodMonth(e.target.value)}
              className="rounded-md border border-slate-200 px-2 py-0.5 text-xs text-slate-700"
              title="Seleccionar mes específico"
            />
          </div>
          <button
            type="button"
            onClick={() => setCustomizeOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#1E3A8A]" />
            Personalizar Dashboard
          </button>
        </div>
      </div>

      {/* Alerts Banner if any */}
      {visible.alerts &&
        (lowStockProducts.length > 0 || overdueCxC.length > 0 || overdueCxP.length > 0) && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {lowStockProducts.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-left transition-colors hover:bg-amber-100/70"
            >
              <div className="flex items-center gap-3">
                <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0" />
                <div>
                  <p className="text-xs font-semibold text-amber-900">
                    {lowStockProducts.length} producto(s) en stock bajo o agotado
                  </p>
                  <p className="text-[11px] text-amber-700">Revisar catálogo e inventario</p>
                </div>
              </div>
              <ArrowUpRight className="h-4 w-4 text-amber-700" />
            </button>
          )}
          {overdueCxC.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('cxc')}
              className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50/80 px-4 py-3 text-left transition-colors hover:bg-rose-100/70"
            >
              <div className="flex items-center gap-3">
                <CreditCard className="h-5 w-5 text-rose-600 shrink-0" />
                <div>
                  <p className="text-xs font-semibold text-rose-900">
                    {overdueCxC.length} cuenta(s) por cobrar vencida(s)
                  </p>
                  <p className="text-[11px] text-rose-700">Gestionar cobros pendientes</p>
                </div>
              </div>
              <ArrowUpRight className="h-4 w-4 text-rose-700" />
            </button>
          )}
          {overdueCxP.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('cxp')}
              className="flex items-center justify-between rounded-xl border border-slate-300 bg-slate-100 px-4 py-3 text-left transition-colors hover:bg-slate-200/70"
            >
              <div className="flex items-center gap-3">
                <Banknote className="h-5 w-5 text-[#1E3A8A] shrink-0" />
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    {overdueCxP.length} factura(s) por pagar vencida(s)
                  </p>
                  <p className="text-[11px] text-slate-600">Programar pago a proveedores</p>
                </div>
              </div>
              <ArrowUpRight className="h-4 w-4 text-slate-700" />
            </button>
          )}
        </div>
      )}

      {/* KPIs Grid */}
      {hasAnyKpi && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {visible.kpi_ingresos && (
            <KpiCard
              title="Ingresos por Ventas"
              amountNIO={kpis.ingresosVentasTotalNIO}
              currency={cur}
              tasaCambio={rate}
              icon={<TrendingUp className="h-5 w-5" />}
              tone="positive"
              subtitle={`Cobrado en caja: ${formatMoney(kpis.ingresosOperativosCajaNIO, cur, rate)}`}
            />
          )}
          {visible.kpi_utilidad_bruta && (
            <KpiCard
              title="Utilidad Bruta"
              amountNIO={kpis.utilidadBrutaNIO}
              currency={cur}
              tasaCambio={rate}
              icon={<DollarSign className="h-5 w-5" />}
              tone={kpis.utilidadBrutaNIO >= 0 ? 'positive' : 'danger'}
              subtitle={`Costo de ventas: ${formatMoney(kpis.costoVentasNIO, cur, rate)}`}
            />
          )}
          {visible.kpi_gastos_op && (
            <KpiCard
              title="Gastos Operativos"
              amountNIO={kpis.gastosOperativosNIO}
              currency={cur}
              tasaCambio={rate}
              icon={<ArrowDownRight className="h-5 w-5" />}
              tone="warning"
              subtitle="Excluye compras de inventario (sin doble conteo)"
            />
          )}
          {visible.kpi_utilidad_neta && (
            <KpiCard
              title="Utilidad Neta Estimada"
              amountNIO={kpis.utilidadNetaEstimadaNIO}
              currency={cur}
              tasaCambio={rate}
              icon={<Wallet className="h-5 w-5" />}
              tone={kpis.utilidadNetaEstimadaNIO >= 0 ? 'positive' : 'danger'}
              subtitle={`Incluye ${formatMoney(kpis.ingresosExtraordinariosNIO, cur, rate)} ing. extra`}
            />
          )}
          {visible.kpi_liquidez && (
            <KpiCard
              title="Liquidez en Caja/Bancos"
              amountNIO={kpis.liquidezTotalNIO}
              currency={cur}
              tasaCambio={rate}
              icon={<Banknote className="h-5 w-5" />}
              subtitle={`${state.accounts.filter((a) => a.activo).length} cuentas activas`}
            />
          )}
          {visible.kpi_inventario && (
            <KpiCard
              title="Valor de Inventario (Costo)"
              amountNIO={kpis.valorInventarioCostoNIO}
              currency={cur}
              tasaCambio={rate}
              icon={<Boxes className="h-5 w-5" />}
              subtitle={`Potencial venta: ${formatMoney(kpis.valorInventarioVentaNIO, cur, rate)}`}
            />
          )}
          {visible.kpi_cxc && (
            <KpiCard
              title="Saldo por Cobrar (CxC)"
              amountNIO={kpis.saldoPorCobrarNIO}
              currency={cur}
              tasaCambio={rate}
              icon={<CreditCard className="h-5 w-5" />}
              tone={kpis.saldoPorCobrarNIO > 0 ? 'warning' : 'default'}
              subtitle={`${state.receivables.filter((r) => r.estado !== 'Pagada').length} documentos activos`}
            />
          )}
          {visible.kpi_cxp && (
            <KpiCard
              title="Saldo por Pagar (CxP)"
              amountNIO={kpis.saldoPorPagarNIO}
              currency={cur}
              tasaCambio={rate}
              icon={<ShoppingBag className="h-5 w-5" />}
              subtitle={`Compras totales: ${formatMoney(kpis.comprasTotalesNIO, cur, rate)}`}
            />
          )}
        </div>
      )}

      {/* Charts Row 1: Cash Flow vs Expenses + Expenses by Rubro */}
      {(visible.chart_flujo || visible.chart_gastos_rubro) && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          {visible.chart_flujo && (
            <div
              className={`rounded-xl border border-slate-200 bg-white p-5 ${
                visible.chart_gastos_rubro ? 'lg:col-span-2' : 'lg:col-span-3'
              }`}
            >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Flujo de Ingresos vs. Egresos por Periodo
              </h3>
              <p className="text-xs text-slate-500">
                Conciliación separada: Ingresos Operativos/Extra vs. Compras y Gastos Operativos
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-600">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#1E3A8A]" /> Ingresos
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" /> Compras
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" /> Gastos Op.
              </span>
            </div>
          </div>

          {periodFlow.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-400">Sin movimientos de caja registrados.</p>
          ) : (
            <div className="space-y-4">
              {periodFlow.map((p) => {
                const totalIn = p.ingresosOperativosNIO + p.ingresosExtraordinariosNIO;
                const inPct = Math.round((totalIn / maxFlowAmount) * 100);
                const buyPct = Math.round((p.costoComprasNIO / maxFlowAmount) * 100);
                const expPct = Math.round((p.gastosOperativosNIO / maxFlowAmount) * 100);
                return (
                  <div key={p.periodo} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-700">{p.periodo}</span>
                      <span
                        className={`font-semibold ${
                          p.flujoNetoNIO >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        Flujo neto: {formatMoney(p.flujoNetoNIO, cur, rate)}
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <div className="h-3 flex-1 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#1E3A8A] transition-all"
                            style={{ width: `${inPct}%` }}
                          />
                        </div>
                        <span className="w-28 text-right text-[11px] font-medium text-slate-700">
                          {formatMoney(totalIn, cur, rate)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="h-3 flex-1 rounded-full bg-slate-100 overflow-hidden flex">
                          <div
                            className="h-full bg-amber-500 transition-all"
                            style={{ width: `${buyPct}%` }}
                            title="Costo de Compras"
                          />
                          <div
                            className="h-full bg-rose-500 transition-all"
                            style={{ width: `${expPct}%` }}
                            title="Gastos Operativos"
                          />
                        </div>
                        <span className="w-28 text-right text-[11px] font-medium text-slate-500">
                          {formatMoney(p.costoComprasNIO + p.gastosOperativosNIO, cur, rate)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
            </div>
          )}

          {/* Expenses by Rubro */}
          {visible.chart_gastos_rubro && (
            <div
              className={`rounded-xl border border-slate-200 bg-white p-5 ${
                visible.chart_flujo ? '' : 'lg:col-span-3'
              }`}
            >
              <h3 className="text-sm font-semibold text-slate-900">Desglose de Gastos por Rubro</h3>
              <p className="text-xs text-slate-500 mb-4">Solo gastos operativos registrados</p>
              {expensesByRubro.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-400">Sin gastos operativos.</p>
              ) : (
                <div className="space-y-3">
                  {expensesByRubro.map((item) => (
                    <div key={item.rubro} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-700 truncate">{item.rubro}</span>
                        <span className="font-semibold text-slate-900">
                          {formatMoney(item.montoNIO, cur, rate)} ({item.porcentaje}%)
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#0F172A]"
                          style={{ width: `${item.porcentaje}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Charts Row 2: Top Sold & Top Purchased */}
      {(visible.chart_top_vendidos || visible.chart_top_comprados) && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {visible.chart_top_vendidos && (
            <div
              className={`rounded-xl border border-slate-200 bg-white p-5 ${
                visible.chart_top_comprados ? '' : 'lg:col-span-2'
              }`}
            >
          <h3 className="text-sm font-semibold text-slate-900">Top Productos Más Vendidos</h3>
          <p className="text-xs text-slate-500 mb-4">Unidades e ingresos generados</p>
          {topSold.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-400">Sin ventas registradas.</p>
          ) : (
            <div className="space-y-3">
              {topSold.map((item, idx) => (
                <div key={item.productoId} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-slate-100 text-[10px] font-bold text-[#1E3A8A]">
                        {idx + 1}
                      </span>
                      <span className="font-medium text-slate-800 truncate">{item.productoNombre}</span>
                      <span className="text-[11px] text-slate-400 shrink-0">
                        ({formatNumber(item.unidades)} u.)
                      </span>
                    </div>
                    <span className="font-semibold text-slate-900 shrink-0">
                      {formatMoney(item.montoNIO, cur, rate)}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#1E3A8A]"
                      style={{ width: `${Math.round((item.montoNIO / maxSoldAmount) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
            </div>
          )}

          {visible.chart_top_comprados && (
            <div
              className={`rounded-xl border border-slate-200 bg-white p-5 ${
                visible.chart_top_vendidos ? '' : 'lg:col-span-2'
              }`}
            >
              <h3 className="text-sm font-semibold text-slate-900">Top Productos Más Comprados</h3>
              <p className="text-xs text-slate-500 mb-4">Unidades adquiridas y monto invertido</p>
              {topPurchased.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-400">Sin compras registradas.</p>
              ) : (
                <div className="space-y-3">
                  {topPurchased.map((item, idx) => (
                    <div key={item.productoId} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-slate-100 text-[10px] font-bold text-slate-700">
                            {idx + 1}
                          </span>
                          <span className="font-medium text-slate-800 truncate">{item.productoNombre}</span>
                          <span className="text-[11px] text-slate-400 shrink-0">
                            ({formatNumber(item.unidades)} u.)
                          </span>
                        </div>
                        <span className="font-semibold text-slate-900 shrink-0">
                          {formatMoney(item.montoNIO, cur, rate)}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-slate-600"
                          style={{ width: `${Math.round((item.montoNIO / maxPurchasedAmount) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Category Performance Table */}
      {visible.table_categorias && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Ventas, Valorización y Margen por Categoría
            </h3>
            <p className="text-xs text-slate-500">
              Consolidado en tiempo real según catálogo e historial de ventas
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-2.5 pr-4 font-semibold">Categoría</th>
                <th className="py-2.5 px-3 font-semibold text-right">Productos</th>
                <th className="py-2.5 px-3 font-semibold text-right">Stock (u.)</th>
                <th className="py-2.5 px-3 font-semibold text-right">Valor Inv.</th>
                <th className="py-2.5 px-3 font-semibold text-right">Ventas (u.)</th>
                <th className="py-2.5 px-3 font-semibold text-right">Ventas ({cur})</th>
                <th className="py-2.5 pl-3 font-semibold text-right">Margen Bruto</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {catPerf.map((c) => (
                <tr key={c.categoriaId} className="hover:bg-slate-50/80">
                  <td className="py-2.5 pr-4 font-medium text-slate-800">
                    <span className="inline-flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: c.color }}
                      />
                      {c.categoriaNombre}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-600">{c.productosCount}</td>
                  <td className="py-2.5 px-3 text-right text-slate-600">
                    {formatNumber(c.unidadesStock)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-medium text-slate-800">
                    {formatMoney(c.valorInventarioNIO, cur, rate)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-600">
                    {formatNumber(c.ventasUnidades)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-semibold text-slate-900">
                    {formatMoney(c.ventasMontoNIO, cur, rate)}
                  </td>
                  <td className="py-2.5 pl-3 text-right font-semibold text-emerald-700">
                    {formatMoney(c.margenBrutoNIO, cur, rate)} ({c.margenPorcentaje}%)
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </div>
      )}

      {/* Customize Dashboard Modal */}
      <Modal
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        title="Personalizar Dashboard"
        subtitle="Elige qué tarjetas y gráficos quieres ver en este dispositivo"
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4 text-xs">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => updateVisible({ ...DEFAULT_VISIBLE })}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
            >
              Mostrar todo
            </button>
            <button
              type="button"
              onClick={() =>
                updateVisible({
                  ...DEFAULT_VISIBLE,
                  alerts: true,
                  kpi_ingresos: true,
                  kpi_utilidad_bruta: true,
                  kpi_gastos_op: true,
                  kpi_utilidad_neta: true,
                  kpi_liquidez: true,
                  kpi_inventario: false,
                  kpi_cxc: true,
                  kpi_cxp: true,
                  chart_flujo: true,
                  chart_gastos_rubro: false,
                  chart_top_vendidos: true,
                  chart_top_comprados: false,
                  table_categorias: false,
                })
              }
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
            >
              Solo resumen esencial
            </button>
          </div>

          <div className="space-y-4 max-h-[55vh] overflow-y-auto pr-1">
            {WIDGET_GROUPS.map((grp) => (
              <div key={grp.group} className="space-y-2">
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {grp.group}
                </h4>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {grp.items.map((item) => (
                    <label
                      key={item.id}
                      className={`flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer transition-colors ${
                        visible[item.id]
                          ? 'border-[#1E3A8A]/40 bg-blue-50/40'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={visible[item.id]}
                        onChange={() => toggleWidget(item.id)}
                        className="mt-0.5"
                      />
                      <div>
                        <p className="font-semibold text-slate-900">{item.label}</p>
                        <p className="text-[11px] text-slate-500">{item.desc}</p>
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setCustomizeOpen(false)}
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white hover:bg-[#0F172A]"
            >
              Listo
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
