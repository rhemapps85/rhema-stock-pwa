import { describe, expect, it } from 'vitest';
import { createPaletasDemoState } from '../data/demoPreset';
import {
  closeMonth,
  deleteCategory,
  registerAccountTransfer,
  registerManualCashFlow,
  registerPayablePayment,
  registerPurchase,
  registerReceivablePayment,
  registerSale,
  updateManualCashFlow,
  upsertAccount,
  upsertContact,
  deleteContact,
  updatePurchase,
  cancelPurchase,
  updateSale,
  cancelSale,
  updateOrder,
  deleteOrder,
  deleteManualCashFlow,
  cancelReceivablePayment,
  cancelPayablePayment,
} from '../store/engine';
import {
  computeCategoryPerformance,
  computeDashboardKPIs,
  computeTopSoldProducts,
} from './analytics';
import { convertCurrency, formatDateNI } from './formatters';

describe('Rhema Stock - Cálculos financieros y validaciones', () => {
  it('convierte correctamente entre NIO y USD y formatea fechas DD/MM/YYYY', () => {
    const dual = convertCurrency(100, 'USD', 36.62);
    expect(dual.montoNIO).toBe(3662);
    expect(dual.montoUSD).toBe(100);
    expect(formatDateNI('2026-12-25T10:00:00.000Z')).toBe('25/12/2026');
  });

  it('calcula KPIs, utilidad neta y conciliación sin doble conteo de compras vs gastos', () => {
    const state = createPaletasDemoState();
    const kpis = computeDashboardKPIs({
      sales: state.sales,
      purchases: state.purchases,
      cashFlow: state.cashFlow,
      receivables: state.receivables,
      payables: state.payables,
      accounts: state.accounts,
      products: state.products,
      tasaCambio: state.config.tasaCambio,
    });

    // Ventas demo: VTA-1001 (2550, costo 1180) + VTA-1002 (2600, costo 1360) = 5150, costo 2540
    expect(kpis.ingresosVentasTotalNIO).toBe(5150);
    expect(kpis.costoVentasNIO).toBe(2540);
    expect(kpis.utilidadBrutaNIO).toBe(2610);

    // Gastos operativos demo: FLJ-0004 (1450) + FLJ-0006 (480) = 1930 (excluye compras FLJ-0001 y pago CxP FLJ-0003)
    expect(kpis.gastosOperativosNIO).toBe(1930);
    // Utilidad Neta Estimada = 2610 + 0 - 1930 = 680
    expect(kpis.utilidadNetaEstimadaNIO).toBe(680);
    expect(kpis.saldoPorCobrarNIO).toBe(1600);
    expect(kpis.saldoPorPagarNIO).toBe(2320);
  });

  it('calcula Top productos vendidos y consolidado por categoría', () => {
    const state = createPaletasDemoState();
    const top = computeTopSoldProducts(state.sales, state.categories, 3);
    expect(top.length).toBe(3);
    expect(top[0].productoNombre).toBe('Paleta Mango Chamoy');
    expect(top[0].montoNIO).toBe(1750);

    const cats = computeCategoryPerformance(state.categories, state.products, state.sales);
    const catAgua = cats.find((c) => c.categoriaId === 'CAT-001');
    expect(catAgua).toBeDefined();
    expect(catAgua?.ventasMontoNIO).toBe(2950); // 1200 + 1750
  });

  it('bloquea eliminación física de categoría con productos asociados', () => {
    const state = createPaletasDemoState();
    const res = deleteCategory(state, 'CAT-001');
    expect(res.ok).toBe(false);
    expect(res.error).toContain('asociado');
  });

  it('bloquea venta que deja stock negativo si la categoría no lo permite', () => {
    const state = createPaletasDemoState();
    // PRD-007 (Insumos) tiene stockActual = 0 y permitirVentaSinStock = false
    const res = registerSale(state, {
      fecha: new Date().toISOString(),
      cliente: 'Cliente Prueba',
      metodoPago: 'Efectivo',
      cuentaId: 'CTA-001',
      moneda: 'NIO',
      descuentoNIO: 0,
      lineas: [{ productoId: 'PRD-007', cantidad: 1, precioUnitarioNIO: 165 }],
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('Stock insuficiente');
  });

  it('impide abonos mayores al saldo pendiente en CxC y CxP', () => {
    const state = createPaletasDemoState();
    const resCxC = registerReceivablePayment(state, {
      cxcId: 'CXC-0001',
      fecha: new Date().toISOString(),
      cuentaId: 'CTA-001',
      moneda: 'NIO',
      montoOriginal: 5000, // saldo es 1600
    });
    expect(resCxC.ok).toBe(false);

    const resCxP = registerPayablePayment(state, {
      cxpId: 'CXP-0001',
      fecha: new Date().toISOString(),
      cuentaId: 'CTA-001',
      moneda: 'NIO',
      montoOriginal: 4000, // saldo es 2320
    });
    expect(resCxP.ok).toBe(false);
  });

  it('respeta cierres mensuales bloqueados y registra diferencial cambiario en transferencias', () => {
    let state = createPaletasDemoState();
    const closeRes = closeMonth(state, '2026-10', 'Cierre prueba');
    expect(closeRes.ok).toBe(true);
    state = closeRes.state;

    const blockedPurchase = registerPurchase(state, {
      fecha: '2026-10-15T12:00:00.000Z',
      proveedor: 'Proveedor X',
      metodoPago: 'Efectivo',
      cuentaId: 'CTA-001',
      moneda: 'NIO',
      lineas: [{ productoId: 'PRD-001', cantidad: 5, costoUnitarioNIO: 14 }],
    });
    expect(blockedPurchase.ok).toBe(false);
    expect(blockedPurchase.error).toContain('cerrado');

    const transferRes = registerAccountTransfer(state, {
      fecha: new Date().toISOString(),
      cuentaOrigenId: 'CTA-002', // USD
      cuentaDestinoId: 'CTA-001', // NIO
      montoOrigen: 100,
      tasaAplicada: 37.0, // oficial 36.62 -> dif = 38 NIO
    });
    expect(transferRes.ok).toBe(true);
    expect(transferRes.state.cashFlow[0].diferencialCambiarioNIO).toBe(38);

    // Transferencia interna no debe alterar gastos operativos
    const expenseRes = registerManualCashFlow(transferRes.state, {
      fecha: new Date().toISOString(),
      tipo: 'EGRESO',
      rubro: 'Alquiler',
      descripcion: 'Alquiler bodega',
      cuentaId: 'CTA-001',
      moneda: 'NIO',
      montoOriginal: 500,
    });
    expect(expenseRes.ok).toBe(true);
  });

  it('permite crear/editar múltiples cuentas y editar movimientos manuales recalculando saldos', () => {
    let state = createPaletasDemoState();
    const accRes = upsertAccount(state, {
      nombre: 'Banco Banpro C$',
      tipo: 'Banco',
      moneda: 'NIO',
      saldoInicial: 5000,
      activo: true,
    });
    expect(accRes.ok).toBe(true);
    state = accRes.state;
    const banpro = state.accounts.find((a) => a.nombre === 'Banco Banpro C$');
    expect(banpro?.saldoActual).toBe(5000);

    // Registrar gasto de 1000 en Banpro -> saldo 4000
    const addFlow = registerManualCashFlow(state, {
      fecha: new Date().toISOString(),
      tipo: 'EGRESO',
      rubro: 'Alquiler',
      descripcion: 'Pago parcial',
      cuentaId: banpro!.id,
      moneda: 'NIO',
      montoOriginal: 1000,
    });
    expect(addFlow.ok).toBe(true);
    state = addFlow.state;
    expect(state.accounts.find((a) => a.id === banpro!.id)?.saldoActual).toBe(4000);

    const flowId = state.cashFlow[0].id;
    // Editar gasto de 1000 a 1500 -> revierte 1000 (5000) y aplica 1500 -> saldo 3500
    const editFlow = updateManualCashFlow(state, {
      id: flowId,
      tipo: 'EGRESO',
      rubro: 'Alquiler',
      descripcion: 'Pago corregido',
      cuentaId: banpro!.id,
      moneda: 'NIO',
      montoOriginal: 1500,
    });
    expect(editFlow.ok).toBe(true);
    expect(editFlow.state.accounts.find((a) => a.id === banpro!.id)?.saldoActual).toBe(3500);
    expect(editFlow.state.cashFlow[0].descripcion).toBe('Pago corregido');
  });

  it('calcula Costo Promedio Ponderado (CPP) al registrar compras con distinto costo', () => {
    const state = createPaletasDemoState();
    // PRD-001 tiene stockActual=120 y costoUnitarioNIO=14 (valor 1680)
    // Compramos 80 unidades a C$ 24 (valor 1920) -> total 200 u., valor 3600 -> CPP = 18
    const res = registerPurchase(state, {
      fecha: new Date().toISOString(),
      proveedor: 'Proveedor CPP',
      metodoPago: 'Efectivo',
      cuentaId: 'CTA-001',
      moneda: 'NIO',
      lineas: [{ productoId: 'PRD-001', cantidad: 80, costoUnitarioNIO: 24 }],
    });
    expect(res.ok).toBe(true);
    const updated = res.state.products.find((p) => p.id === 'PRD-001');
    expect(updated?.stockActual).toBe(200);
    expect(updated?.costoUnitarioNIO).toBe(18);
  });

  it('permite crear, editar y eliminar clientes y proveedores evitando duplicados', () => {
    let state = createPaletasDemoState();
    const createRes = upsertContact(state, {
      tipo: 'Cliente',
      nombre: 'Supermercado La Colonia',
      telefono: '2250-0000',
      activo: true,
    });
    expect(createRes.ok).toBe(true);
    state = createRes.state;
    const created = (state.contacts || []).find((c) => c.nombre === 'Supermercado La Colonia');
    expect(created).toBeDefined();

    // Evita duplicados por nombre
    const dupRes = upsertContact(state, {
      tipo: 'Cliente',
      nombre: 'supermercado la colonia',
      activo: true,
    });
    expect(dupRes.ok).toBe(false);

    // Eliminar contacto
    const delRes = deleteContact(state, created!.id);
    expect(delRes.ok).toBe(true);
    expect((delRes.state.contacts || []).some((c) => c.id === created!.id)).toBe(false);
  });

  it('prorratea gastos de envío y otros en el costo unitario y CPP de la compra', () => {
    const state = createPaletasDemoState();
    // PRD-007 tiene stockActual=0. Compramos 10 u. a C$ 100 (subtotal 1000) + C$ 200 de envío -> total 1200 -> costo unitario real = 120
    const res = registerPurchase(state, {
      fecha: new Date().toISOString(),
      proveedor: 'Distribuidora Frutal S.A.',
      metodoPago: 'Efectivo',
      cuentaId: 'CTA-001',
      moneda: 'NIO',
      gastosAdicionalesNIO: 200,
      lineas: [{ productoId: 'PRD-007', cantidad: 10, costoUnitarioNIO: 100 }],
    });
    expect(res.ok).toBe(true);
    expect(res.state.purchases[0].totalNIO).toBe(1200);
    expect(res.state.purchases[0].gastosAdicionalesNIO).toBe(200);
    const updated = res.state.products.find((p) => p.id === 'PRD-007');
    expect(updated?.stockActual).toBe(10);
    expect(updated?.costoUnitarioNIO).toBe(120);
  });

  it('permite editar y anular compras recalculando stock, CPP y caja, y bloquea si CxP tiene abonos', () => {
    let state = createPaletasDemoState();
    // Bloquear edición de CMP-1002 porque CXP-0001 ya tiene abono PCXP-0001
    const blockedEdit = updatePurchase(state, 'CMP-1002', {
      proveedor: 'Otro',
      metodoPago: 'Crédito',
      moneda: 'NIO',
      lineas: [{ productoId: 'PRD-003', cantidad: 10, costoUnitarioNIO: 22 }],
    });
    expect(blockedEdit.ok).toBe(false);
    expect(blockedEdit.error).toContain('pagos registrados');

    // Registrar nueva compra al contado para editarla y luego anularla
    const newBuy = registerPurchase(state, {
      fecha: new Date().toISOString(),
      proveedor: 'Proveedor Prueba',
      metodoPago: 'Efectivo',
      cuentaId: 'CTA-001',
      moneda: 'NIO',
      lineas: [{ productoId: 'PRD-001', cantidad: 50, costoUnitarioNIO: 14 }],
    });
    expect(newBuy.ok).toBe(true);
    state = newBuy.state;
    const buyId = state.purchases[0].id;
    const saldoDespuesCompra = state.accounts.find((a) => a.id === 'CTA-001')!.saldoActual;

    // Editar compra de 50 u. (700) a 30 u. (420) -> devuelve 280 a caja y stock baja en 20
    const editRes = updatePurchase(state, buyId, {
      proveedor: 'Proveedor Editado',
      metodoPago: 'Efectivo',
      cuentaId: 'CTA-001',
      moneda: 'NIO',
      lineas: [{ productoId: 'PRD-001', cantidad: 30, costoUnitarioNIO: 14 }],
    });
    expect(editRes.ok).toBe(true);
    state = editRes.state;
    expect(state.purchases.find((p) => p.id === buyId)?.totalNIO).toBe(420);
    expect(state.accounts.find((a) => a.id === 'CTA-001')?.saldoActual).toBe(
      saldoDespuesCompra + 280
    );
    expect(state.products.find((p) => p.id === 'PRD-001')?.stockActual).toBe(150);

    // Anular compra recién editada -> devuelve 420 a caja y stock vuelve a 120
    const cancelRes = cancelPurchase(state, buyId);
    expect(cancelRes.ok).toBe(true);
    expect(cancelRes.state.products.find((p) => p.id === 'PRD-001')?.stockActual).toBe(120);

    // Anular compra CMP-1001 si ya se vendió parte del stock -> debe bloquear
    const blockedCancel = cancelPurchase(cancelRes.state, 'CMP-1001');
    expect(blockedCancel.ok).toBe(false);
    expect(blockedCancel.error).toContain('vendido');
  });

  it('permite editar/anular ventas, pedidos, movimientos de caja y abonos CxC/CxP revirtiendo saldos', () => {
    let state = createPaletasDemoState();

    // 1. Editar venta VTA-1001 (de 40 PRD-001 a 20 PRD-001) -> devuelve 20 u. al stock y C$ 600 de caja
    const stockAntes = state.products.find((p) => p.id === 'PRD-001')!.stockActual;
    const cajaAntes = state.accounts.find((a) => a.id === 'CTA-001')!.saldoActual;
    const editSaleRes = updateSale(state, 'VTA-1001', {
      cliente: 'Consumidor Final',
      metodoPago: 'Efectivo',
      cuentaId: 'CTA-001',
      moneda: 'NIO',
      descuentoNIO: 0,
      lineas: [
        { productoId: 'PRD-001', cantidad: 20, precioUnitarioNIO: 30 },
        { productoId: 'PRD-003', cantidad: 30, precioUnitarioNIO: 45 },
      ],
    });
    expect(editSaleRes.ok).toBe(true);
    state = editSaleRes.state;
    expect(state.products.find((p) => p.id === 'PRD-001')?.stockActual).toBe(stockAntes + 20);
    expect(state.accounts.find((a) => a.id === 'CTA-001')?.saldoActual).toBe(cajaAntes - 600);

    // 2. Anular venta a crédito VTA-1002 con abono PCXC-0001 -> debe bloquear primero, luego permitir al anular abono
    const blockedSaleCancel = cancelSale(state, 'VTA-1002');
    expect(blockedSaleCancel.ok).toBe(false);
    expect(blockedSaleCancel.error).toContain('abonos registrados');

    const cancelRecPay = cancelReceivablePayment(state, 'PCXC-0001');
    expect(cancelRecPay.ok).toBe(true);
    state = cancelRecPay.state;
    expect(state.receivables.find((r) => r.id === 'CXC-0001')?.saldoPendienteNIO).toBe(2600);

    const cancelSaleRes = cancelSale(state, 'VTA-1002');
    expect(cancelSaleRes.ok).toBe(true);
    state = cancelSaleRes.state;
    expect(state.sales.some((s) => s.id === 'VTA-1002')).toBe(false);

    // 3. Editar y eliminar pedido PED-1001 (con reserva de stock)
    const editOrderRes = updateOrder(state, 'PED-1001', {
      cliente: 'Cafetería Editada',
      reservarStock: true,
      descuentoNIO: 0,
      lineas: [{ productoId: 'PRD-001', cantidad: 5, precioUnitarioNIO: 30 }],
    });
    expect(editOrderRes.ok).toBe(true);
    state = editOrderRes.state;
    expect(state.products.find((p) => p.id === 'PRD-001')?.stockReservado).toBe(5);

    const delOrderRes = deleteOrder(state, 'PED-1001');
    expect(delOrderRes.ok).toBe(true);
    state = delOrderRes.state;
    expect(state.products.find((p) => p.id === 'PRD-001')?.stockReservado).toBe(0);

    // 4. Anular gasto manual FLJ-0004 (1450 en CTA-001) y pago CxP PCXP-0001 (1500 en CTA-001)
    const cajaAntesAnular = state.accounts.find((a) => a.id === 'CTA-001')!.saldoActual;
    const delCashRes = deleteManualCashFlow(state, 'FLJ-0004');
    expect(delCashRes.ok).toBe(true);
    state = delCashRes.state;
    expect(state.accounts.find((a) => a.id === 'CTA-001')?.saldoActual).toBe(cajaAntesAnular + 1450);

    const cancelPayRes = cancelPayablePayment(state, 'PCXP-0001');
    expect(cancelPayRes.ok).toBe(true);
    expect(cancelPayRes.state.payables.find((p) => p.id === 'CXP-0001')?.saldoPendienteNIO).toBe(3820);
  });
});

