import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  Boxes,
  CreditCard,
  DollarSign,
  ShoppingBag,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { KpiCard } from '../components/ui/KpiCard';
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

export const DashboardModule: React.FC<Props> = ({ state, onNavigate }) => {
  const { monedaBaseReportes: cur, tasaCambio: rate } = state.config;

  const kpis = useMemo(
    () =>
      computeDashboardKPIs({
        sales: state.sales,
        purchases: state.purchases,
        cashFlow: state.cashFlow,
        receivables: state.receivables,
        payables: state.payables,
        accounts: state.accounts,
        products: state.products,
        tasaCambio: rate,
      }),
    [state, rate]
  );

  const topSold = useMemo(
    () => computeTopSoldProducts(state.sales, state.categories, 5),
    [state.sales, state.categories]
  );
  const topPurchased = useMemo(
    () => computeTopPurchasedProducts(state.purchases, state.categories, 5),
    [state.purchases, state.categories]
  );
  const catPerf = useMemo(
    () => computeCategoryPerformance(state.categories, state.products, state.sales),
    [state.categories, state.products, state.sales]
  );
  const periodFlow = useMemo(() => computeCashFlowByPeriod(state.cashFlow), [state.cashFlow]);
  const expensesByRubro = useMemo(() => computeExpensesByRubro(state.cashFlow), [state.cashFlow]);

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

  return (
    <div className="space-y-6">
      {/* Alerts Banner if any */}
      {(lowStockProducts.length > 0 || overdueCxC.length > 0 || overdueCxP.length > 0) && (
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

      {/* Primary KPIs Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          title="Ingresos por Ventas"
          amountNIO={kpis.ingresosVentasTotalNIO}
          currency={cur}
          tasaCambio={rate}
          icon={<TrendingUp className="h-5 w-5" />}
          tone="positive"
          subtitle={`Cobrado en caja: ${formatMoney(kpis.ingresosOperativosCajaNIO, cur, rate)}`}
        />
        <KpiCard
          title="Utilidad Bruta"
          amountNIO={kpis.utilidadBrutaNIO}
          currency={cur}
          tasaCambio={rate}
          icon={<DollarSign className="h-5 w-5" />}
          tone={kpis.utilidadBrutaNIO >= 0 ? 'positive' : 'danger'}
          subtitle={`Costo de ventas: ${formatMoney(kpis.costoVentasNIO, cur, rate)}`}
        />
        <KpiCard
          title="Gastos Operativos"
          amountNIO={kpis.gastosOperativosNIO}
          currency={cur}
          tasaCambio={rate}
          icon={<ArrowDownRight className="h-5 w-5" />}
          tone="warning"
          subtitle="Excluye compras de inventario (sin doble conteo)"
        />
        <KpiCard
          title="Utilidad Neta Estimada"
          amountNIO={kpis.utilidadNetaEstimadaNIO}
          currency={cur}
          tasaCambio={rate}
          icon={<Wallet className="h-5 w-5" />}
          tone={kpis.utilidadNetaEstimadaNIO >= 0 ? 'positive' : 'danger'}
          subtitle={`Incluye ${formatMoney(kpis.ingresosExtraordinariosNIO, cur, rate)} ing. extra`}
        />
      </div>

      {/* Secondary KPIs Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          title="Liquidez en Caja/Bancos"
          amountNIO={kpis.liquidezTotalNIO}
          currency={cur}
          tasaCambio={rate}
          icon={<Banknote className="h-5 w-5" />}
          subtitle={`${state.accounts.filter((a) => a.activo).length} cuentas activas`}
        />
        <KpiCard
          title="Valor de Inventario (Costo)"
          amountNIO={kpis.valorInventarioCostoNIO}
          currency={cur}
          tasaCambio={rate}
          icon={<Boxes className="h-5 w-5" />}
          subtitle={`Potencial venta: ${formatMoney(kpis.valorInventarioVentaNIO, cur, rate)}`}
        />
        <KpiCard
          title="Saldo por Cobrar (CxC)"
          amountNIO={kpis.saldoPorCobrarNIO}
          currency={cur}
          tasaCambio={rate}
          icon={<CreditCard className="h-5 w-5" />}
          tone={kpis.saldoPorCobrarNIO > 0 ? 'warning' : 'default'}
          subtitle={`${state.receivables.filter((r) => r.estado !== 'Pagada').length} documentos activos`}
        />
        <KpiCard
          title="Saldo por Pagar (CxP)"
          amountNIO={kpis.saldoPorPagarNIO}
          currency={cur}
          tasaCambio={rate}
          icon={<ShoppingBag className="h-5 w-5" />}
          subtitle={`Compras totales: ${formatMoney(kpis.comprasTotalesNIO, cur, rate)}`}
        />
      </div>

      {/* Charts Row 1: Cash Flow vs Expenses + Expenses by Rubro */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-2">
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

        {/* Expenses by Rubro */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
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
      </div>

      {/* Charts Row 2: Top Sold & Top Purchased */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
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

        <div className="rounded-xl border border-slate-200 bg-white p-5">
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
      </div>

      {/* Category Performance Table */}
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
    </div>
  );
};
