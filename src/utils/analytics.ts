import {
  isCreditCardAccountType,
  type AccountFund,
  type CashFlowEntry,
  type Category,
  type Payable,
  type Product,
  type Purchase,
  type Receivable,
  type Sale,
} from '../types/domain';
import { round2 } from './formatters';

export interface DashboardKPIs {
  ingresosVentasTotalNIO: number; // Devengado (total ventas facturadas)
  ingresosOperativosCajaNIO: number; // Flujo real (ventas contado + abonos CxC)
  ingresosExtraordinariosNIO: number;
  comprasTotalesNIO: number;
  costoVentasNIO: number;
  gastosOperativosNIO: number;
  utilidadBrutaNIO: number; // Ventas - Costo de Ventas
  utilidadNetaEstimadaNIO: number; // Utilidad Bruta + Ingresos Extraordinarios - Gastos Operativos (sin doble conteo)
  saldoPorCobrarNIO: number;
  saldoPorPagarNIO: number;
  liquidezTotalNIO: number;
  valorInventarioCostoNIO: number;
  valorInventarioVentaNIO: number;
}

export interface TopProductStat {
  productoId: string;
  productoNombre: string;
  categoriaId: string;
  categoriaNombre: string;
  unidades: number;
  montoNIO: number;
}

export interface CategoryPerformance {
  categoriaId: string;
  categoriaNombre: string;
  color: string;
  productosCount: number;
  unidadesStock: number;
  valorInventarioNIO: number;
  ventasUnidades: number;
  ventasMontoNIO: number;
  costoVentasNIO: number;
  margenBrutoNIO: number;
  margenPorcentaje: number;
}

export interface PeriodCashFlowStat {
  periodo: string; // YYYY-MM
  ingresosOperativosNIO: number;
  ingresosExtraordinariosNIO: number;
  costoComprasNIO: number;
  gastosOperativosNIO: number;
  flujoNetoNIO: number;
}

export interface ExpenseByRubroStat {
  rubro: string;
  montoNIO: number;
  porcentaje: number;
}

/**
 * Computes consolidated business KPIs without double counting.
 * - Ingresos por Ventas (devengado): sum of all sales totalNIO
 * - Costo de Ventas: sum of all sales costoTotalNIO
 * - Utilidad Bruta: ingresosVentasTotalNIO - costoVentasNIO
 * - Gastos Operativos: only CashFlowEntry where naturaleza === 'GASTO_OPERATIVO'
 *   (excludes COSTO_COMPRAS and TRANSFERENCIA_INTERNA to prevent double counting inventory cost)
 * - Ingresos Extraordinarios: only CashFlowEntry where naturaleza === 'INGRESO_EXTRAORDINARIO'
 * - Utilidad Neta Estimada: Utilidad Bruta + Ingresos Extraordinarios - Gastos Operativos
 */
export function computeDashboardKPIs(params: {
  sales: Sale[];
  purchases: Purchase[];
  cashFlow: CashFlowEntry[];
  receivables: Receivable[];
  payables: Payable[];
  accounts: AccountFund[];
  products: Product[];
  tasaCambio: number;
}): DashboardKPIs {
  const { sales, purchases, cashFlow, receivables, payables, accounts, products, tasaCambio } = params;
  const safeRate = tasaCambio > 0 ? tasaCambio : 36.62;

  const ingresosVentasTotalNIO = round2(sales.reduce((acc, s) => acc + s.totalNIO, 0));
  const costoVentasNIO = round2(sales.reduce((acc, s) => acc + s.costoTotalNIO, 0));
  const comprasTotalesNIO = round2(purchases.reduce((acc, p) => acc + p.totalNIO, 0));

  const ingresosOperativosCajaNIO = round2(
    cashFlow
      .filter((c) => c.naturaleza === 'INGRESO_OPERATIVO')
      .reduce((acc, c) => acc + c.montoNIO, 0)
  );

  const ingresosExtraordinariosNIO = round2(
    cashFlow
      .filter((c) => c.naturaleza === 'INGRESO_EXTRAORDINARIO')
      .reduce((acc, c) => acc + c.montoNIO, 0)
  );

  const gastosOperativosNIO = round2(
    cashFlow
      .filter((c) => c.naturaleza === 'GASTO_OPERATIVO')
      .reduce((acc, c) => acc + c.montoNIO, 0)
  );

  const utilidadBrutaNIO = round2(ingresosVentasTotalNIO - costoVentasNIO);
  const utilidadNetaEstimadaNIO = round2(
    utilidadBrutaNIO + ingresosExtraordinariosNIO - gastosOperativosNIO
  );

  const saldoPorCobrarNIO = round2(
    receivables
      .filter((r) => r.estado !== 'Pagada')
      .reduce((acc, r) => acc + r.saldoPendienteNIO, 0)
  );

  const saldoPorPagarNIO = round2(
    payables
      .filter((p) => p.estado !== 'Pagada')
      .reduce((acc, p) => acc + p.saldoPendienteNIO, 0)
  );

  const liquidezTotalNIO = round2(
    accounts
      .filter((a) => a.activo && !isCreditCardAccountType(a.tipo))
      .reduce((acc, a) => acc + (a.moneda === 'NIO' ? a.saldoActual : a.saldoActual * safeRate), 0)
  );

  const valorInventarioCostoNIO = round2(
    products.reduce((acc, p) => acc + Math.max(0, p.stockActual) * p.costoUnitarioNIO, 0)
  );

  const valorInventarioVentaNIO = round2(
    products.reduce((acc, p) => acc + Math.max(0, p.stockActual) * p.precioVentaNIO, 0)
  );

  return {
    ingresosVentasTotalNIO,
    ingresosOperativosCajaNIO,
    ingresosExtraordinariosNIO,
    comprasTotalesNIO,
    costoVentasNIO,
    gastosOperativosNIO,
    utilidadBrutaNIO,
    utilidadNetaEstimadaNIO,
    saldoPorCobrarNIO,
    saldoPorPagarNIO,
    liquidezTotalNIO,
    valorInventarioCostoNIO,
    valorInventarioVentaNIO,
  };
}

export function computeTopSoldProducts(
  sales: Sale[],
  categories: Category[],
  limit = 5
): TopProductStat[] {
  const catMap = new Map(categories.map((c) => [c.id, c.nombre]));
  const map = new Map<string, TopProductStat>();

  for (const sale of sales) {
    for (const line of sale.lineas) {
      const existing = map.get(line.productoId);
      if (existing) {
        existing.unidades += line.cantidad;
        existing.montoNIO = round2(existing.montoNIO + line.subtotalNIO);
      } else {
        map.set(line.productoId, {
          productoId: line.productoId,
          productoNombre: line.productoNombre,
          categoriaId: line.categoriaId,
          categoriaNombre: catMap.get(line.categoriaId) || 'Sin categoría',
          unidades: line.cantidad,
          montoNIO: round2(line.subtotalNIO),
        });
      }
    }
  }

  return Array.from(map.values())
    .sort((a, b) => b.montoNIO - a.montoNIO)
    .slice(0, limit);
}

export function computeTopPurchasedProducts(
  purchases: Purchase[],
  categories: Category[],
  limit = 5
): TopProductStat[] {
  const catMap = new Map(categories.map((c) => [c.id, c.nombre]));
  const map = new Map<string, TopProductStat>();

  for (const purchase of purchases) {
    for (const line of purchase.lineas) {
      const existing = map.get(line.productoId);
      if (existing) {
        existing.unidades += line.cantidad;
        existing.montoNIO = round2(existing.montoNIO + line.subtotalNIO);
      } else {
        map.set(line.productoId, {
          productoId: line.productoId,
          productoNombre: line.productoNombre,
          categoriaId: line.categoriaId,
          categoriaNombre: catMap.get(line.categoriaId) || 'Sin categoría',
          unidades: line.cantidad,
          montoNIO: round2(line.subtotalNIO),
        });
      }
    }
  }

  return Array.from(map.values())
    .sort((a, b) => b.montoNIO - a.montoNIO)
    .slice(0, limit);
}

export function computeCategoryPerformance(
  categories: Category[],
  products: Product[],
  sales: Sale[]
): CategoryPerformance[] {
  const result = new Map<string, CategoryPerformance>();

  for (const cat of categories) {
    result.set(cat.id, {
      categoriaId: cat.id,
      categoriaNombre: cat.nombre,
      color: cat.color,
      productosCount: 0,
      unidadesStock: 0,
      valorInventarioNIO: 0,
      ventasUnidades: 0,
      ventasMontoNIO: 0,
      costoVentasNIO: 0,
      margenBrutoNIO: 0,
      margenPorcentaje: 0,
    });
  }

  for (const prod of products) {
    const entry = result.get(prod.categoriaId);
    if (entry) {
      entry.productosCount += 1;
      entry.unidadesStock += Math.max(0, prod.stockActual);
      entry.valorInventarioNIO = round2(
        entry.valorInventarioNIO + Math.max(0, prod.stockActual) * prod.costoUnitarioNIO
      );
    }
  }

  for (const sale of sales) {
    for (const line of sale.lineas) {
      const entry = result.get(line.categoriaId);
      if (entry) {
        entry.ventasUnidades += line.cantidad;
        entry.ventasMontoNIO = round2(entry.ventasMontoNIO + line.subtotalNIO);
        entry.costoVentasNIO = round2(entry.costoVentasNIO + line.cantidad * line.costoUnitarioNIO);
      }
    }
  }

  for (const entry of result.values()) {
    entry.margenBrutoNIO = round2(entry.ventasMontoNIO - entry.costoVentasNIO);
    entry.margenPorcentaje =
      entry.ventasMontoNIO > 0 ? round2((entry.margenBrutoNIO / entry.ventasMontoNIO) * 100) : 0;
  }

  return Array.from(result.values()).sort((a, b) => b.ventasMontoNIO - a.ventasMontoNIO);
}

export function computeCashFlowByPeriod(cashFlow: CashFlowEntry[]): PeriodCashFlowStat[] {
  const map = new Map<string, PeriodCashFlowStat>();

  for (const entry of cashFlow) {
    if (entry.naturaleza === 'TRANSFERENCIA_INTERNA') continue;
    const periodo = entry.fecha.slice(0, 7);
    let stat = map.get(periodo);
    if (!stat) {
      stat = {
        periodo,
        ingresosOperativosNIO: 0,
        ingresosExtraordinariosNIO: 0,
        costoComprasNIO: 0,
        gastosOperativosNIO: 0,
        flujoNetoNIO: 0,
      };
      map.set(periodo, stat);
    }

    if (entry.naturaleza === 'INGRESO_OPERATIVO') {
      stat.ingresosOperativosNIO = round2(stat.ingresosOperativosNIO + entry.montoNIO);
    } else if (entry.naturaleza === 'INGRESO_EXTRAORDINARIO') {
      stat.ingresosExtraordinariosNIO = round2(stat.ingresosExtraordinariosNIO + entry.montoNIO);
    } else if (entry.naturaleza === 'COSTO_COMPRAS') {
      stat.costoComprasNIO = round2(stat.costoComprasNIO + entry.montoNIO);
    } else if (entry.naturaleza === 'GASTO_OPERATIVO') {
      stat.gastosOperativosNIO = round2(stat.gastosOperativosNIO + entry.montoNIO);
    }

    stat.flujoNetoNIO = round2(
      stat.ingresosOperativosNIO +
        stat.ingresosExtraordinariosNIO -
        stat.costoComprasNIO -
        stat.gastosOperativosNIO
    );
  }

  return Array.from(map.values()).sort((a, b) => a.periodo.localeCompare(b.periodo));
}

export function computeExpensesByRubro(cashFlow: CashFlowEntry[]): ExpenseByRubroStat[] {
  const gastos = cashFlow.filter((c) => c.naturaleza === 'GASTO_OPERATIVO');
  const total = gastos.reduce((acc, g) => acc + g.montoNIO, 0);
  const map = new Map<string, number>();

  for (const g of gastos) {
    const splits = (g.distribucionLineas || []).filter(
      (s) => (s.categoriaId || s.rubro) && s.montoOriginal > 0
    );
    const splitSum = splits.reduce((acc, s) => acc + s.montoOriginal, 0);
    if (splits.length > 0 && splitSum > 0) {
      let allocated = 0;
      splits.forEach((s, idx) => {
        const isLast = idx === splits.length - 1;
        const share = isLast
          ? round2(g.montoNIO - allocated)
          : round2((s.montoOriginal / splitSum) * g.montoNIO);
        allocated = round2(allocated + share);
        const rubroKey = s.rubro?.trim() || g.rubro;
        map.set(rubroKey, round2((map.get(rubroKey) || 0) + share));
      });
    } else {
      map.set(g.rubro, round2((map.get(g.rubro) || 0) + g.montoNIO));
    }
  }

  return Array.from(map.entries())
    .map(([rubro, montoNIO]) => ({
      rubro,
      montoNIO,
      porcentaje: total > 0 ? round2((montoNIO / total) * 100) : 0,
    }))
    .sort((a, b) => b.montoNIO - a.montoNIO);
}

export function isReceivableOverdue(r: Receivable, todayISO = new Date().toISOString().slice(0, 10)): boolean {
  if (r.estado === 'Pagada' || r.saldoPendienteNIO <= 0) return false;
  return r.fechaVencimiento.slice(0, 10) < todayISO;
}

export function isPayableOverdue(p: Payable, todayISO = new Date().toISOString().slice(0, 10)): boolean {
  if (p.estado === 'Pagada' || p.saldoPendienteNIO <= 0) return false;
  return p.fechaVencimiento.slice(0, 10) < todayISO;
}
