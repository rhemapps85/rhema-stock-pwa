import {
  isCreditCardAccountType,
  type AccountFund,
  type AccountingAccount,
  type AppState,
  type AuditLogEntry,
  type BusinessLine,
  type CashFlowEntry,
  type CashFlowLineSplit,
  type Category,
  type Contact,
  type CurrencyCode,
  type InventoryMovement,
  type JournalEntry,
  type JournalLine,
  type MonthlyClose,
  type Order,
  type OrderStatus,
  type Payable,
  type PayablePayment,
  type PaymentMethod,
  type Product,
  type Purchase,
  type Receivable,
  type ReceivablePayment,
  type Sale,
  type SyncQueueItem,
} from '../types/domain';
import {
  convertCurrency,
  generateId,
  generateNextDocNumber,
  getAvailableStock,
  getPeriodKey,
  round2,
} from '../utils/formatters';
import {
  buildInventoryAdjustmentJournalEntry,
  buildManualCashFlowJournalEntry,
  buildManualPayableJournalEntry,
  buildManualReceivableJournalEntry,
  buildPayablePaymentJournalEntry,
  buildPurchaseJournalEntry,
  buildReceivablePaymentJournalEntry,
  buildSaleJournalEntry,
  ensureAccountingAccounts,
  ensureBusinessLines,
  nextJournalNumber,
  rebuildAllJournalEntries,
  removeJournalForOrigin,
  upsertJournalForOrigin,
} from './accounting';

export interface ActionResult {
  ok: boolean;
  error?: string;
  state: AppState;
}

function appendAudit(
  state: AppState,
  modulo: string,
  accion: string,
  entidadId: string,
  detalle: string
): AuditLogEntry[] {
  const entry: AuditLogEntry = {
    id: generateId('AUD'),
    fecha: new Date().toISOString(),
    usuario: state.config.usuarioActual,
    rol: state.config.rolActual,
    modulo,
    accion,
    entidadId,
    detalle,
  };
  return [entry, ...state.auditLog].slice(0, 500);
}

function enqueueSync(state: AppState, entity: string, payload: unknown): SyncQueueItem[] {
  if (!state.config.appsScriptUrl) return state.syncQueue;
  const item: SyncQueueItem = {
    id: generateId('SYNC'),
    timestamp: new Date().toISOString(),
    action: 'UPSERT_ALL',
    entity,
    payload,
    retries: 0,
  };
  return [...state.syncQueue, item];
}

export function isPeriodClosed(state: AppState, isoDate: string): boolean {
  const period = getPeriodKey(isoDate);
  return state.monthlyCloses.some((c) => c.periodo === period && c.bloqueado);
}

export function canWriteInPeriod(
  state: AppState,
  isoDate: string,
  adminOverride = false
): { allowed: boolean; reason?: string } {
  if (state.config.rolActual === 'Solo lectura') {
    return { allowed: false, reason: 'El rol "Solo lectura" no tiene permisos para modificar datos.' };
  }
  if (isPeriodClosed(state, isoDate)) {
    if (adminOverride && state.config.rolActual === 'Administrador') {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: `El periodo ${getPeriodKey(isoDate)} está cerrado. Se requiere permiso de Administrador para editar.`,
    };
  }
  return { allowed: true };
}

export function upsertBusinessLine(
  state: AppState,
  line: Omit<BusinessLine, 'id' | 'creadoEn'> & { id?: string }
): ActionResult {
  if (state.config.rolActual === 'Solo lectura') {
    return { ok: false, error: 'Permiso denegado: rol Solo lectura.', state };
  }
  const cleanName = line.nombre.trim();
  if (!cleanName) {
    return { ok: false, error: 'El nombre de la línea de negocio es obligatorio.', state };
  }

  const currentLines = ensureBusinessLines(state);
  const isEdit = Boolean(line.id && currentLines.some((b) => b.id === line.id));
  const id = line.id || generateNextDocNumber('LN', currentLines.map((b) => b.id));
  const newLine: BusinessLine = {
    id,
    nombre: cleanName,
    color: line.color || '#1E3A8A',
    cuentaInventarioId: line.cuentaInventarioId || 'ACC-1103',
    activo: line.activo ?? true,
    creadoEn: isEdit
      ? currentLines.find((b) => b.id === id)!.creadoEn
      : new Date().toISOString(),
  };

  const businessLines = isEdit
    ? currentLines.map((b) => (b.id === id ? newLine : b))
    : [...currentLines, newLine];

  return {
    ok: true,
    state: {
      ...state,
      businessLines,
      auditLog: appendAudit(
        state,
        'Parametrización',
        isEdit ? 'EDITAR_LINEA_NEGOCIO' : 'CREAR_LINEA_NEGOCIO',
        id,
        cleanName
      ),
      syncQueue: enqueueSync(state, 'businessLines', newLine),
    },
  };
}

export function deleteBusinessLine(state: AppState, lineId: string): ActionResult {
  if (state.config.rolActual === 'Solo lectura') {
    return { ok: false, error: 'Permiso denegado: rol Solo lectura.', state };
  }
  const currentLines = ensureBusinessLines(state);
  const target = currentLines.find((b) => b.id === lineId);
  if (!target) {
    return { ok: false, error: 'Línea de negocio no encontrada.', state };
  }
  const hasCategories = state.categories.some(
    (c) => (c.lineaNegocioId || c.categoriaPadreId || c.id) === lineId
  );
  if (hasCategories) {
    return {
      ok: false,
      error: 'No se puede eliminar: tiene categorías de inventario vinculadas.',
      state,
    };
  }
  const hasCashFlow = state.cashFlow.some(
    (c) =>
      c.categoriaId === lineId ||
      (c.distribucionLineas || []).some((s) => s.categoriaId === lineId)
  );
  if (hasCashFlow) {
    return {
      ok: false,
      error: 'No se puede eliminar: tiene movimientos de caja vinculados.',
      state,
    };
  }

  return {
    ok: true,
    state: {
      ...state,
      businessLines: currentLines.filter((b) => b.id !== lineId),
      auditLog: appendAudit(state, 'Parametrización', 'ELIMINAR_LINEA_NEGOCIO', lineId, target.nombre),
      syncQueue: enqueueSync(state, 'businessLines', { deletedId: lineId }),
    },
  };
}

export function upsertCategory(
  state: AppState,
  category: Omit<Category, 'id' | 'creadoEn'> & { id?: string }
): ActionResult {
  if (state.config.rolActual === 'Solo lectura') {
    return { ok: false, error: 'Permiso denegado: rol Solo lectura.', state };
  }
  const cleanName = category.nombre.trim();
  const cleanPrefix = category.prefijoSku.trim().toUpperCase();
  if (!cleanName || !cleanPrefix) {
    return { ok: false, error: 'Nombre y prefijo SKU son obligatorios.', state };
  }

  const isEdit = Boolean(category.id && state.categories.some((c) => c.id === category.id));
  const id = category.id || generateNextDocNumber('CAT', state.categories.map((c) => c.id));
  const newCat: Category = {
    id,
    nombre: cleanName,
    prefijoSku: cleanPrefix,
    descripcion: category.descripcion.trim(),
    categoriaPadreId: category.categoriaPadreId || null,
    ...(category.lineaNegocioId ? { lineaNegocioId: category.lineaNegocioId } : {}),
    color: category.color || '#1E3A8A',
    stockMinimoDefault: Math.max(0, Number(category.stockMinimoDefault) || 0),
    permitirVentaSinStock: Boolean(category.permitirVentaSinStock),
    estado: category.estado || 'Activa',
    creadoEn: isEdit
      ? state.categories.find((c) => c.id === id)!.creadoEn
      : new Date().toISOString(),
    ...(category.cuentaIngresoId ? { cuentaIngresoId: category.cuentaIngresoId } : {}),
    ...(category.cuentaCostoId ? { cuentaCostoId: category.cuentaCostoId } : {}),
    ...(category.cuentaInventarioId ? { cuentaInventarioId: category.cuentaInventarioId } : {}),
    ...(category.cuentaGastoId ? { cuentaGastoId: category.cuentaGastoId } : {}),
  };

  const categories = isEdit
    ? state.categories.map((c) => (c.id === id ? newCat : c))
    : [...state.categories, newCat];

  const nextState: AppState = {
    ...state,
    categories,
    auditLog: appendAudit(
      state,
      'Categorías',
      isEdit ? 'EDITAR_CATEGORIA' : 'CREAR_CATEGORIA',
      id,
      `${cleanName} (${cleanPrefix})`
    ),
    syncQueue: enqueueSync(state, 'categories', newCat),
  };

  return { ok: true, state: nextState };
}

export function deleteCategory(state: AppState, categoryId: string): ActionResult {
  if (state.config.rolActual === 'Solo lectura') {
    return { ok: false, error: 'Permiso denegado: rol Solo lectura.', state };
  }
  const associated = state.products.filter((p) => p.categoriaId === categoryId);
  if (associated.length > 0) {
    return {
      ok: false,
      error: `No se puede eliminar físicamente: tiene ${associated.length} producto(s) asociado(s). Archiva/desactiva la categoría o reasigna los productos primero.`,
      state,
    };
  }
  const hasChildren = state.categories.some((c) => c.categoriaPadreId === categoryId);
  if (hasChildren) {
    return {
      ok: false,
      error: 'No se puede eliminar: existen subcategorías vinculadas.',
      state,
    };
  }

  const target = state.categories.find((c) => c.id === categoryId);
  if (!target) return { ok: false, error: 'Categoría no encontrada.', state };

  const nextState: AppState = {
    ...state,
    categories: state.categories.filter((c) => c.id !== categoryId),
    auditLog: appendAudit(state, 'Categorías', 'ELIMINAR_CATEGORIA', categoryId, target.nombre),
    syncQueue: enqueueSync(state, 'categories', { deletedId: categoryId }),
  };
  return { ok: true, state: nextState };
}

export function reassignCategoryProducts(
  state: AppState,
  fromCategoryId: string,
  toCategoryId: string
): ActionResult {
  if (state.config.rolActual === 'Solo lectura') {
    return { ok: false, error: 'Permiso denegado.', state };
  }
  if (fromCategoryId === toCategoryId) {
    return { ok: false, error: 'Selecciona una categoría destino diferente.', state };
  }
  const dest = state.categories.find((c) => c.id === toCategoryId);
  if (!dest) return { ok: false, error: 'Categoría destino inválida.', state };

  let moved = 0;
  const products = state.products.map((p) => {
    if (p.categoriaId === fromCategoryId) {
      moved++;
      return { ...p, categoriaId: toCategoryId };
    }
    return p;
  });

  const nextState: AppState = {
    ...state,
    products,
    auditLog: appendAudit(
      state,
      'Categorías',
      'REASIGNAR_PRODUCTOS',
      fromCategoryId,
      `${moved} productos movidos a ${dest.nombre}`
    ),
    syncQueue: enqueueSync(state, 'products', { fromCategoryId, toCategoryId }),
  };
  return { ok: true, state: nextState };
}

export function upsertProduct(
  state: AppState,
  product: Omit<Product, 'id' | 'creadoEn' | 'stockReservado'> & { id?: string }
): ActionResult {
  if (state.config.rolActual === 'Solo lectura') {
    return { ok: false, error: 'Permiso denegado.', state };
  }
  if (!product.categoriaId || !state.categories.some((c) => c.id === product.categoriaId)) {
    return { ok: false, error: 'Todo producto debe estar vinculado a una categoría válida.', state };
  }
  if (!product.nombre.trim() || !product.sku.trim()) {
    return { ok: false, error: 'SKU y nombre del producto son obligatorios.', state };
  }
  const duplicateSku = state.products.some(
    (p) => p.sku.toLowerCase() === product.sku.trim().toLowerCase() && p.id !== product.id
  );
  if (duplicateSku) {
    return { ok: false, error: `El SKU "${product.sku}" ya existe en otro producto.`, state };
  }

  const existing = product.id ? state.products.find((p) => p.id === product.id) : undefined;
  const id = product.id || generateNextDocNumber('PRD', state.products.map((p) => p.id));

  const newProduct: Product = {
    id,
    sku: product.sku.trim().toUpperCase(),
    nombre: product.nombre.trim(),
    categoriaId: product.categoriaId,
    subcategoriaId: product.subcategoriaId || null,
    unidad: product.unidad || 'Unidad',
    costoUnitarioNIO: Math.max(0, round2(product.costoUnitarioNIO)),
    precioVentaNIO: Math.max(0, round2(product.precioVentaNIO)),
    stockActual: Math.max(0, Number(product.stockActual) || 0),
    stockReservado: existing ? existing.stockReservado : 0,
    stockMinimo: Math.max(0, Number(product.stockMinimo) || 0),
    activo: product.activo ?? true,
    imagenUrl: product.imagenUrl?.trim() || undefined,
    creadoEn: existing ? existing.creadoEn : new Date().toISOString(),
  };

  const products = existing
    ? state.products.map((p) => (p.id === id ? newProduct : p))
    : [...state.products, newProduct];

  const nextState: AppState = {
    ...state,
    products,
    auditLog: appendAudit(
      state,
      'Inventario',
      existing ? 'EDITAR_PRODUCTO' : 'CREAR_PRODUCTO',
      id,
      `${newProduct.sku} - ${newProduct.nombre}`
    ),
    syncQueue: enqueueSync(state, 'products', newProduct),
  };
  return { ok: true, state: nextState };
}

export function adjustStock(
  state: AppState,
  params: {
    productoId: string;
    cantidadDelta: number;
    tipo: 'AJUSTE_POSITIVO' | 'AJUSTE_NEGATIVO' | 'DEVOLUCION_VENTA' | 'DEVOLUCION_COMPRA';
    notas: string;
  }
): ActionResult {
  if (state.config.rolActual === 'Solo lectura') {
    return { ok: false, error: 'Permiso denegado.', state };
  }
  const prod = state.products.find((p) => p.id === params.productoId);
  if (!prod) return { ok: false, error: 'Producto no encontrado.', state };

  const newStock = prod.stockActual + params.cantidadDelta;
  if (newStock < 0) {
    return { ok: false, error: 'El ajuste no puede dejar el stock en negativo.', state };
  }

  const movement: InventoryMovement = {
    id: generateNextDocNumber('MOV', state.movements.map((m) => m.id)),
    fecha: new Date().toISOString(),
    productoId: prod.id,
    productoNombre: prod.nombre,
    categoriaId: prod.categoriaId,
    tipo: params.tipo,
    cantidad: params.cantidadDelta,
    stockAnterior: prod.stockActual,
    stockNuevo: newStock,
    costoUnitarioNIO: prod.costoUnitarioNIO,
    referenciaTipo: params.tipo.startsWith('DEVOLUCION') ? 'Devolucion' : 'Ajuste',
    referenciaId: 'MANUAL',
    usuario: state.config.usuarioActual,
    notas: params.notas,
  };

  const accountingAccounts = ensureAccountingAccounts(state);
  const adjEntry = buildInventoryAdjustmentJournalEntry(
    accountingAccounts,
    movement,
    state.config.tasaCambio,
    nextJournalNumber(state),
    state.categories
  );

  const nextState: AppState = {
    ...state,
    products: state.products.map((p) => (p.id === prod.id ? { ...p, stockActual: newStock } : p)),
    movements: [movement, ...state.movements],
    accountingAccounts,
    journalEntries: upsertJournalForOrigin(state, adjEntry),
    auditLog: appendAudit(
      state,
      'Kardex',
      params.tipo,
      prod.id,
      `${prod.nombre}: ${params.cantidadDelta > 0 ? '+' : ''}${params.cantidadDelta} (${params.notas})`
    ),
    syncQueue: enqueueSync(state, 'movements', movement),
  };

  return { ok: true, state: nextState };
}

export function registerPurchase(
  state: AppState,
  input: {
    fecha: string;
    proveedor: string;
    metodoPago: PaymentMethod;
    cuentaId?: string;
    moneda: CurrencyCode;
    tasaCambio?: number;
    fechaVencimiento?: string;
    gastosAdicionalesNIO?: number;
    soporteUrl?: string;
    notas?: string;
    adminOverride?: boolean;
    lineas: Array<{ productoId: string; cantidad: number; costoUnitarioNIO: number }>;
  }
): ActionResult {
  const periodCheck = canWriteInPeriod(state, input.fecha, input.adminOverride);
  if (!periodCheck.allowed) return { ok: false, error: periodCheck.reason, state };

  if (!input.proveedor.trim()) {
    return { ok: false, error: 'El nombre del proveedor es obligatorio.', state };
  }
  if (input.lineas.length === 0) {
    return { ok: false, error: 'Agrega al menos un producto a la compra.', state };
  }
  if (input.metodoPago !== 'Crédito' && !input.cuentaId) {
    return { ok: false, error: 'Selecciona la cuenta/fondo de origen para compra de contado.', state };
  }

  for (const l of input.lineas) {
    if (l.cantidad <= 0 || l.costoUnitarioNIO < 0) {
      return { ok: false, error: 'Cantidades y costos deben ser válidos.', state };
    }
  }

  const rate =
    input.tasaCambio && input.tasaCambio > 0 ? input.tasaCambio : state.config.tasaCambio;
  const gastosAdicionales = Math.max(0, round2(input.gastosAdicionalesNIO || 0));
  const subtotalProductosNIO = round2(
    input.lineas.reduce((acc, l) => acc + round2(l.cantidad * l.costoUnitarioNIO), 0)
  );
  const totalNIO = round2(subtotalProductosNIO + gastosAdicionales);

  const purchaseLines = [];
  const newMovements: InventoryMovement[] = [];
  let updatedProducts = [...state.products];

  for (const l of input.lineas) {
    const prodIdx = updatedProducts.findIndex((p) => p.id === l.productoId);
    if (prodIdx === -1) return { ok: false, error: 'Producto inválido en la compra.', state };

    const prod = updatedProducts[prodIdx];
    const lineRawSubtotal = round2(l.cantidad * l.costoUnitarioNIO);
    const share =
      subtotalProductosNIO > 0
        ? lineRawSubtotal / subtotalProductosNIO
        : 1 / input.lineas.length;
    const lineExtraNIO = round2(gastosAdicionales * share);
    const lineTotalWithExtra = round2(lineRawSubtotal + lineExtraNIO);
    const effectiveUnitCostNIO = round2(lineTotalWithExtra / l.cantidad);

    purchaseLines.push({
      id: generateId('CL'),
      productoId: prod.id,
      productoNombre: prod.nombre,
      categoriaId: prod.categoriaId,
      cantidad: l.cantidad,
      costoRegistradoUnitarioNIO: round2(l.costoUnitarioNIO),
      costoRegistradoSubtotalNIO: lineRawSubtotal,
      otrosCostosNIO: lineExtraNIO,
      costoUnitarioNIO: effectiveUnitCostNIO,
      subtotalNIO: lineTotalWithExtra,
    });

    const newStock = prod.stockActual + l.cantidad;
    const weightedAvgCost =
      prod.stockActual > 0 && newStock > 0
        ? round2(
            (prod.stockActual * prod.costoUnitarioNIO + lineTotalWithExtra) / newStock
          )
        : effectiveUnitCostNIO;

    updatedProducts[prodIdx] = {
      ...prod,
      stockActual: newStock,
      costoUnitarioNIO: weightedAvgCost,
    };

    newMovements.push({
      id: generateId('MOV'),
      fecha: input.fecha,
      productoId: prod.id,
      productoNombre: prod.nombre,
      categoriaId: prod.categoriaId,
      tipo: 'ENTRADA_COMPRA',
      cantidad: l.cantidad,
      stockAnterior: prod.stockActual,
      stockNuevo: newStock,
      costoUnitarioNIO: effectiveUnitCostNIO,
      referenciaTipo: 'Compra',
      referenciaId: '',
      usuario: state.config.usuarioActual,
      notas:
        gastosAdicionales > 0
          ? `Compra a ${input.proveedor.trim()} (incl. envío/otros prorrateado)`
          : `Compra a ${input.proveedor.trim()}`,
    });
  }

  const purchaseId = generateNextDocNumber('CMP', state.purchases.map((p) => p.id));
  const numero = generateNextDocNumber('CMP', state.purchases.map((p) => p.numero));
  const dual = convertCurrency(totalNIO, 'NIO', rate);

  for (const m of newMovements) m.referenciaId = purchaseId;

  const purchase: Purchase = {
    id: purchaseId,
    numero,
    fecha: input.fecha,
    proveedor: input.proveedor.trim(),
    metodoPago: input.metodoPago,
    cuentaId: input.cuentaId,
    moneda: input.moneda,
    tasaCambio: rate,
    gastosAdicionalesNIO: gastosAdicionales > 0 ? gastosAdicionales : undefined,
    totalNIO: dual.montoNIO,
    totalUSD: dual.montoUSD,
    estadoPago: input.metodoPago === 'Crédito' ? 'Pendiente' : 'Pagada',
    lineas: purchaseLines,
    soporteUrl: input.soporteUrl?.trim() || undefined,
    notas: input.notas,
    usuario: state.config.usuarioActual,
  };

  let accounts = state.accounts;
  let cashFlow = state.cashFlow;
  let payables = state.payables;

  if (input.metodoPago === 'Crédito') {
    const due = input.fechaVencimiento || input.fecha.slice(0, 10);
    const payable: Payable = {
      id: generateNextDocNumber('CXP', payables.map((p) => p.id)),
      compraId: purchaseId,
      compraNumero: numero,
      proveedor: purchase.proveedor,
      fechaEmision: input.fecha,
      fechaVencimiento: due,
      montoOriginalNIO: dual.montoNIO,
      saldoPendienteNIO: dual.montoNIO,
      tasaCambio: rate,
      estado: 'Pendiente',
    };
    payables = [payable, ...payables];
  } else if (input.cuentaId) {
    const acc = accounts.find((a) => a.id === input.cuentaId);
    if (!acc) return { ok: false, error: 'Cuenta seleccionada no existe.', state };
    const deductAmount = acc.moneda === 'NIO' ? dual.montoNIO : dual.montoUSD;
    accounts = accounts.map((a) =>
      a.id === acc.id ? { ...a, saldoActual: round2(a.saldoActual - deductAmount) } : a
    );

    const flow: CashFlowEntry = {
      id: generateNextDocNumber('FLJ', cashFlow.map((c) => c.id)),
      fecha: input.fecha,
      tipo: 'EGRESO',
      naturaleza: 'COSTO_COMPRAS',
      rubro: 'Compra Contado',
      descripcion: `Compra ${numero} - ${purchase.proveedor}`,
      cuentaOrigenId: acc.id,
      monedaOriginal: 'NIO',
      montoOriginal: dual.montoNIO,
      tasaCambio: rate,
      montoNIO: dual.montoNIO,
      montoUSD: dual.montoUSD,
      referenciaTipo: 'Compra',
      referenciaId: purchaseId,
      usuario: state.config.usuarioActual,
    };
    cashFlow = [flow, ...cashFlow];
  }

  const accountingAccounts = ensureAccountingAccounts(state);
  const purchaseEntry = buildPurchaseJournalEntry(
    accountingAccounts,
    purchase,
    nextJournalNumber(state),
    state.categories,
    state.accounts,
    ensureBusinessLines(state)
  );

  const nextState: AppState = {
    ...state,
    products: updatedProducts,
    movements: [...newMovements, ...state.movements],
    purchases: [purchase, ...state.purchases],
    accounts,
    cashFlow,
    payables,
    accountingAccounts,
    journalEntries: upsertJournalForOrigin(state, purchaseEntry),
    auditLog: appendAudit(
      state,
      'Compras',
      'REGISTRAR_COMPRA',
      purchaseId,
      `${numero} (${purchase.proveedor}) por C$ ${dual.montoNIO}`
    ),
    syncQueue: enqueueSync(state, 'purchases', purchase),
  };

  return { ok: true, state: nextState };
}

function reversePurchaseImpact(
  state: AppState,
  oldPurchase: Purchase,
  adminOverride = false
): ActionResult {
  const periodCheck = canWriteInPeriod(state, oldPurchase.fecha, adminOverride);
  if (!periodCheck.allowed) return { ok: false, error: periodCheck.reason, state };

  if (oldPurchase.metodoPago === 'Crédito') {
    const cxp = state.payables.find((p) => p.compraId === oldPurchase.id);
    if (cxp) {
      const hasPayments =
        state.payablePayments.some((pp) => pp.cxpId === cxp.id) ||
        cxp.estado !== 'Pendiente' ||
        round2(cxp.saldoPendienteNIO) < round2(cxp.montoOriginalNIO - 0.01);
      if (hasPayments) {
        return {
          ok: false,
          error:
            'Esta compra a crédito ya tiene pagos registrados en Cuentas por Pagar. No se puede modificar ni anular.',
          state,
        };
      }
    }
  }

  let updatedProducts = [...state.products];
  for (const l of oldPurchase.lineas) {
    const idx = updatedProducts.findIndex((p) => p.id === l.productoId);
    if (idx === -1) continue;
    const prod = updatedProducts[idx];
    const remainingStock = prod.stockActual - l.cantidad;
    if (remainingStock < 0) {
      return {
        ok: false,
        error: `No se puede revertir "${prod.nombre}": parte de ese stock ya fue vendido (stock actual: ${prod.stockActual}, compra: ${l.cantidad}).`,
        state,
      };
    }
    const totalValBefore = round2(prod.stockActual * prod.costoUnitarioNIO - l.subtotalNIO);
    const revertedCost =
      remainingStock > 0 && totalValBefore > 0
        ? round2(totalValBefore / remainingStock)
        : prod.costoUnitarioNIO;

    updatedProducts[idx] = {
      ...prod,
      stockActual: remainingStock,
      costoUnitarioNIO: revertedCost,
    };
  }

  let accounts = state.accounts;
  if (oldPurchase.metodoPago !== 'Crédito' && oldPurchase.cuentaId) {
    const acc = accounts.find((a) => a.id === oldPurchase.cuentaId);
    if (acc) {
      const revertAmount = acc.moneda === 'NIO' ? oldPurchase.totalNIO : oldPurchase.totalUSD;
      accounts = accounts.map((a) =>
        a.id === acc.id ? { ...a, saldoActual: round2(a.saldoActual + revertAmount) } : a
      );
    }
  }

  const nextState: AppState = {
    ...state,
    products: updatedProducts,
    accounts,
    movements: state.movements.filter(
      (m) => !(m.referenciaTipo === 'Compra' && m.referenciaId === oldPurchase.id)
    ),
    cashFlow: state.cashFlow.filter(
      (c) => !(c.referenciaTipo === 'Compra' && c.referenciaId === oldPurchase.id)
    ),
    payables: state.payables.filter((p) => p.compraId !== oldPurchase.id),
    purchases: state.purchases.filter((p) => p.id !== oldPurchase.id),
    journalEntries: removeJournalForOrigin(state, 'Compra', oldPurchase.id),
  };

  return { ok: true, state: nextState };
}

export function cancelPurchase(
  state: AppState,
  purchaseId: string,
  adminOverride = false
): ActionResult {
  const oldPurchase = state.purchases.find((p) => p.id === purchaseId);
  if (!oldPurchase) return { ok: false, error: 'Compra no encontrada.', state };

  const reversed = reversePurchaseImpact(state, oldPurchase, adminOverride);
  if (!reversed.ok) return reversed;

  const nextState: AppState = {
    ...reversed.state,
    auditLog: appendAudit(
      reversed.state,
      'Compras',
      'ANULAR_COMPRA',
      oldPurchase.id,
      `Anulada ${oldPurchase.numero} (${oldPurchase.proveedor}) por C$ ${oldPurchase.totalNIO}`
    ),
    syncQueue: enqueueSync(reversed.state, 'purchases', { cancelledId: oldPurchase.id }),
  };

  return { ok: true, state: nextState };
}

export function updatePurchase(
  state: AppState,
  purchaseId: string,
  input: {
    fecha?: string;
    proveedor: string;
    metodoPago: PaymentMethod;
    cuentaId?: string;
    moneda: CurrencyCode;
    tasaCambio?: number;
    fechaVencimiento?: string;
    gastosAdicionalesNIO?: number;
    soporteUrl?: string;
    notas?: string;
    adminOverride?: boolean;
    lineas: Array<{ productoId: string; cantidad: number; costoUnitarioNIO: number }>;
  }
): ActionResult {
  const oldPurchase = state.purchases.find((p) => p.id === purchaseId);
  if (!oldPurchase) return { ok: false, error: 'Compra no encontrada.', state };

  const reversed = reversePurchaseImpact(state, oldPurchase, input.adminOverride);
  if (!reversed.ok) return { ok: false, error: reversed.error, state };

  const applied = registerPurchase(reversed.state, {
    ...input,
    fecha: input.fecha || oldPurchase.fecha,
  });
  if (!applied.ok) return { ok: false, error: applied.error, state };

  const newCreated = applied.state.purchases[0];
  const updatedPurchase: Purchase = {
    ...newCreated,
    id: oldPurchase.id,
    numero: oldPurchase.numero,
  };

  const nextState: AppState = {
    ...applied.state,
    purchases: [
      updatedPurchase,
      ...applied.state.purchases.filter((p) => p.id !== newCreated.id),
    ],
    movements: applied.state.movements.map((m) =>
      m.referenciaTipo === 'Compra' && m.referenciaId === newCreated.id
        ? { ...m, referenciaId: oldPurchase.id }
        : m
    ),
    cashFlow: applied.state.cashFlow.map((c) =>
      c.referenciaTipo === 'Compra' && c.referenciaId === newCreated.id
        ? {
            ...c,
            referenciaId: oldPurchase.id,
            descripcion: `Compra ${oldPurchase.numero} - ${updatedPurchase.proveedor}`,
          }
        : c
    ),
    payables: applied.state.payables.map((p) =>
      p.compraId === newCreated.id
        ? { ...p, compraId: oldPurchase.id, compraNumero: oldPurchase.numero }
        : p
    ),
    journalEntries: upsertJournalForOrigin(
      {
        ...applied.state,
        journalEntries: removeJournalForOrigin(applied.state, 'Compra', newCreated.id),
      },
      buildPurchaseJournalEntry(
        ensureAccountingAccounts(applied.state),
        updatedPurchase,
        nextJournalNumber(applied.state),
        applied.state.categories,
        applied.state.accounts,
        ensureBusinessLines(applied.state)
      )
    ),
    auditLog: appendAudit(
      applied.state,
      'Compras',
      'EDITAR_COMPRA',
      oldPurchase.id,
      `Editada ${oldPurchase.numero} (${updatedPurchase.proveedor}) por C$ ${updatedPurchase.totalNIO}`
    ),
    syncQueue: enqueueSync(applied.state, 'purchases', updatedPurchase),
  };

  return { ok: true, state: nextState };
}

export function registerSale(
  state: AppState,
  input: {
    fecha: string;
    cliente: string;
    metodoPago: PaymentMethod;
    cuentaId?: string;
    moneda: CurrencyCode;
    tasaCambio?: number;
    descuentoNIO: number;
    deliveryNIO?: number;
    deliveryDireccion?: string;
    deliveryCuentaId?: string;
    fechaVencimiento?: string;
    pedidoOrigenId?: string;
    notas?: string;
    allowNegativeStockOverride?: boolean;
    adminOverride?: boolean;
    lineas: Array<{ productoId: string; cantidad: number; precioUnitarioNIO: number }>;
  }
): ActionResult {
  const periodCheck = canWriteInPeriod(state, input.fecha, input.adminOverride);
  if (!periodCheck.allowed) return { ok: false, error: periodCheck.reason, state };

  if (input.lineas.length === 0) {
    return { ok: false, error: 'El carrito de venta está vacío.', state };
  }
  if (input.metodoPago !== 'Crédito' && !input.cuentaId) {
    return { ok: false, error: 'Selecciona una cuenta/caja para el cobro.', state };
  }

  const rate =
    input.tasaCambio && input.tasaCambio > 0 ? input.tasaCambio : state.config.tasaCambio;
  let subtotalNIO = 0;
  let costoTotalNIO = 0;
  const saleLines = [];
  const newMovements: InventoryMovement[] = [];
  let updatedProducts = [...state.products];

  for (const l of input.lineas) {
    if (l.cantidad <= 0) {
      return { ok: false, error: 'La cantidad debe ser mayor a 0.', state };
    }
    const prodIdx = updatedProducts.findIndex((p) => p.id === l.productoId);
    if (prodIdx === -1) return { ok: false, error: 'Producto no encontrado.', state };

    const prod = updatedProducts[prodIdx];
    const cat = state.categories.find((c) => c.id === prod.categoriaId);
    const categoryAllowsNegative = cat?.permitirVentaSinStock ?? false;
    const canOverrideNegative =
      Boolean(input.allowNegativeStockOverride) && state.config.rolActual === 'Administrador';

    // If converting from an order that already reserved stock, release reservation first
    const available = getAvailableStock(prod);
    const effectiveAfterSale = prod.stockActual - l.cantidad;

    if (effectiveAfterSale < 0 && !categoryAllowsNegative && !canOverrideNegative) {
      return {
        ok: false,
        error: `Stock insuficiente para "${prod.nombre}". Disponible: ${available}, Stock actual: ${prod.stockActual}, Solicitado: ${l.cantidad}. (La categoría "${cat?.nombre}" no permite venta sin stock).`,
        state,
      };
    }

    const lineSub = round2(l.cantidad * l.precioUnitarioNIO);
    subtotalNIO = round2(subtotalNIO + lineSub);
    costoTotalNIO = round2(costoTotalNIO + l.cantidad * prod.costoUnitarioNIO);

    saleLines.push({
      id: generateId('SL'),
      productoId: prod.id,
      productoNombre: prod.nombre,
      categoriaId: prod.categoriaId,
      cantidad: l.cantidad,
      costoUnitarioNIO: prod.costoUnitarioNIO,
      precioUnitarioNIO: round2(l.precioUnitarioNIO),
      subtotalNIO: lineSub,
    });

    updatedProducts[prodIdx] = {
      ...prod,
      stockActual: effectiveAfterSale,
      stockReservado: input.pedidoOrigenId
        ? Math.max(0, prod.stockReservado - l.cantidad)
        : prod.stockReservado,
    };

    newMovements.push({
      id: generateId('MOV'),
      fecha: input.fecha,
      productoId: prod.id,
      productoNombre: prod.nombre,
      categoriaId: prod.categoriaId,
      tipo: 'SALIDA_VENTA',
      cantidad: -l.cantidad,
      stockAnterior: prod.stockActual,
      stockNuevo: effectiveAfterSale,
      costoUnitarioNIO: prod.costoUnitarioNIO,
      referenciaTipo: 'Venta',
      referenciaId: '',
      usuario: state.config.usuarioActual,
      notas: `Venta a ${input.cliente.trim() || 'Consumidor Final'}`,
    });
  }

  const descuentoNIO = Math.max(0, round2(input.descuentoNIO || 0));
  if (descuentoNIO > subtotalNIO) {
    return { ok: false, error: 'El descuento no puede superar el subtotal de la venta.', state };
  }

  const deliveryNIO = Math.max(0, round2(input.deliveryNIO || 0));
  const deliveryDireccion = input.deliveryDireccion?.trim() || undefined;
  const totalNIO = round2(subtotalNIO - descuentoNIO + deliveryNIO);
  const dual = convertCurrency(totalNIO, 'NIO', rate);
  const saleId = generateNextDocNumber('VTA', state.sales.map((s) => s.id));
  const numero = generateNextDocNumber('VTA', state.sales.map((s) => s.numero));

  for (const m of newMovements) m.referenciaId = saleId;

  const sale: Sale = {
    id: saleId,
    numero,
    fecha: input.fecha,
    cliente: input.cliente.trim() || 'Consumidor Final',
    metodoPago: input.metodoPago,
    cuentaId: input.cuentaId,
    moneda: input.moneda,
    tasaCambio: rate,
    subtotalNIO,
    descuentoNIO,
    deliveryNIO: deliveryNIO > 0 ? deliveryNIO : undefined,
    deliveryDireccion,
    deliveryCuentaId: deliveryNIO > 0 && input.metodoPago !== 'Crédito' ? (input.deliveryCuentaId || input.cuentaId) : undefined,
    totalNIO: dual.montoNIO,
    totalUSD: dual.montoUSD,
    costoTotalNIO,
    estadoPago: input.metodoPago === 'Crédito' ? 'Pendiente' : 'Pagada',
    pedidoOrigenId: input.pedidoOrigenId,
    lineas: saleLines,
    notas: input.notas,
    usuario: state.config.usuarioActual,
  };

  let accounts = state.accounts;
  let cashFlow = state.cashFlow;
  let receivables = state.receivables;

  if (input.metodoPago === 'Crédito') {
    const due = input.fechaVencimiento || input.fecha.slice(0, 10);
    const rec: Receivable = {
      id: generateNextDocNumber('CXC', receivables.map((r) => r.id)),
      ventaId: saleId,
      ventaNumero: numero,
      cliente: sale.cliente,
      fechaEmision: input.fecha,
      fechaVencimiento: due,
      montoOriginalNIO: dual.montoNIO,
      saldoPendienteNIO: dual.montoNIO,
      tasaCambio: rate,
      estado: 'Pendiente',
    };
    receivables = [rec, ...receivables];
  } else if (input.cuentaId) {
    const acc = accounts.find((a) => a.id === input.cuentaId);
    if (!acc) return { ok: false, error: 'Cuenta de destino inválida.', state };

    const productsNetNIO = round2(subtotalNIO - descuentoNIO);
    if (productsNetNIO > 0 || deliveryNIO <= 0) {
      const dualProducts = convertCurrency(productsNetNIO, 'NIO', rate);
      const addAmount = acc.moneda === 'NIO' ? dualProducts.montoNIO : dualProducts.montoUSD;
      accounts = accounts.map((a) =>
        a.id === acc.id ? { ...a, saldoActual: round2(a.saldoActual + addAmount) } : a
      );

      const flow: CashFlowEntry = {
        id: generateNextDocNumber('FLJ', cashFlow.map((c) => c.id)),
        fecha: input.fecha,
        tipo: 'INGRESO',
        naturaleza: 'INGRESO_OPERATIVO',
        rubro: 'Ventas Contado',
        descripcion: `Venta ${numero} - ${sale.cliente}`,
        cuentaDestinoId: acc.id,
        monedaOriginal: 'NIO',
        montoOriginal: dualProducts.montoNIO,
        tasaCambio: rate,
        montoNIO: dualProducts.montoNIO,
        montoUSD: dualProducts.montoUSD,
        referenciaTipo: 'Venta',
        referenciaId: saleId,
        usuario: state.config.usuarioActual,
      };
      cashFlow = [flow, ...cashFlow];
    }

    if (deliveryNIO > 0) {
      const delAccId = input.deliveryCuentaId || input.cuentaId;
      const delAcc = accounts.find((a) => a.id === delAccId);
      if (!delAcc) return { ok: false, error: 'Cuenta destino de delivery inválida.', state };
      const dualDelivery = convertCurrency(deliveryNIO, 'NIO', rate);
      const addDelAmount =
        delAcc.moneda === 'NIO' ? dualDelivery.montoNIO : dualDelivery.montoUSD;
      accounts = accounts.map((a) =>
        a.id === delAcc.id ? { ...a, saldoActual: round2(a.saldoActual + addDelAmount) } : a
      );

      const deliveryFlow: CashFlowEntry = {
        id: generateNextDocNumber('FLJ', cashFlow.map((c) => c.id)),
        fecha: input.fecha,
        tipo: 'INGRESO',
        naturaleza: 'INGRESO_OPERATIVO',
        rubro: 'Ingresos por Delivery',
        descripcion: `Delivery Venta ${numero} - ${sale.cliente}${deliveryDireccion ? ` (${deliveryDireccion})` : ''}`,
        cuentaDestinoId: delAcc.id,
        monedaOriginal: 'NIO',
        montoOriginal: dualDelivery.montoNIO,
        tasaCambio: rate,
        montoNIO: dualDelivery.montoNIO,
        montoUSD: dualDelivery.montoUSD,
        referenciaTipo: 'Venta',
        referenciaId: saleId,
        usuario: state.config.usuarioActual,
      };
      cashFlow = [deliveryFlow, ...cashFlow];
    }
  }

  let orders = state.orders;
  if (input.pedidoOrigenId) {
    orders = orders.map((o) =>
      o.id === input.pedidoOrigenId
        ? { ...o, estado: 'Listo/Entregado', ventaIdGenerada: saleId }
        : o
    );
  }

  const accountingAccounts = ensureAccountingAccounts(state);
  const saleEntry = buildSaleJournalEntry(
    accountingAccounts,
    sale,
    nextJournalNumber(state),
    state.categories,
    state.accounts,
    ensureBusinessLines(state)
  );

  const nextState: AppState = {
    ...state,
    products: updatedProducts,
    movements: [...newMovements, ...state.movements],
    sales: [sale, ...state.sales],
    orders,
    accounts,
    cashFlow,
    receivables,
    accountingAccounts,
    journalEntries: upsertJournalForOrigin(state, saleEntry),
    auditLog: appendAudit(
      state,
      'Ventas',
      'REGISTRAR_VENTA',
      saleId,
      `${numero} (${sale.cliente}) por C$ ${dual.montoNIO}`
    ),
    syncQueue: enqueueSync(state, 'sales', sale),
  };

  return { ok: true, state: nextState };
}

export function registerReceivablePayment(
  state: AppState,
  input: {
    cxcId: string;
    fecha: string;
    cuentaId: string;
    moneda: CurrencyCode;
    tasaCambio?: number;
    montoOriginal: number;
    referencia?: string;
    adminOverride?: boolean;
  }
): ActionResult {
  const periodCheck = canWriteInPeriod(state, input.fecha, input.adminOverride);
  if (!periodCheck.allowed) return { ok: false, error: periodCheck.reason, state };

  const rec = state.receivables.find((r) => r.id === input.cxcId);
  if (!rec) return { ok: false, error: 'Cuenta por cobrar no encontrada.', state };
  if (rec.estado === 'Pagada' || rec.saldoPendienteNIO <= 0) {
    return { ok: false, error: 'Esta cuenta ya está saldada.', state };
  }
  if (input.montoOriginal <= 0) {
    return { ok: false, error: 'El monto del abono debe ser mayor a cero.', state };
  }

  const rate =
    input.tasaCambio && input.tasaCambio > 0 ? input.tasaCambio : state.config.tasaCambio;
  const dual = convertCurrency(input.montoOriginal, input.moneda, rate);
  if (dual.montoNIO > round2(rec.saldoPendienteNIO + 0.01)) {
    return {
      ok: false,
      error: `El abono (C$ ${dual.montoNIO}) no puede ser mayor al saldo pendiente (C$ ${rec.saldoPendienteNIO}).`,
      state,
    };
  }

  const acc = state.accounts.find((a) => a.id === input.cuentaId);
  if (!acc) return { ok: false, error: 'Cuenta de destino inválida.', state };

  const newBalance = Math.max(0, round2(rec.saldoPendienteNIO - dual.montoNIO));
  const newStatus: Receivable['estado'] = newBalance <= 0.01 ? 'Pagada' : 'Parcial';

  const payment: ReceivablePayment = {
    id: generateNextDocNumber('PCXC', state.receivablePayments.map((p) => p.id)),
    cxcId: rec.id,
    fecha: input.fecha,
    cuentaId: acc.id,
    moneda: input.moneda,
    montoOriginal: dual.montoOriginal,
    tasaCambio: dual.tasaCambio,
    montoNIO: dual.montoNIO,
    montoUSD: dual.montoUSD,
    referencia: input.referencia,
    usuario: state.config.usuarioActual,
  };

  const addAmount = acc.moneda === 'NIO' ? dual.montoNIO : dual.montoUSD;
  const accounts = state.accounts.map((a) =>
    a.id === acc.id ? { ...a, saldoActual: round2(a.saldoActual + addAmount) } : a
  );

  const flow: CashFlowEntry = {
    id: generateNextDocNumber('FLJ', state.cashFlow.map((c) => c.id)),
    fecha: input.fecha,
    tipo: 'INGRESO',
    naturaleza: 'INGRESO_OPERATIVO',
    rubro: 'Abono Cliente CxC',
    descripcion: `Abono ${rec.id} (${rec.cliente})`,
    cuentaDestinoId: acc.id,
    monedaOriginal: input.moneda,
    montoOriginal: dual.montoOriginal,
    tasaCambio: dual.tasaCambio,
    montoNIO: dual.montoNIO,
    montoUSD: dual.montoUSD,
    comprobante: input.referencia,
    referenciaTipo: 'Pago_CxC',
    referenciaId: payment.id,
    usuario: state.config.usuarioActual,
  };

  const accountingAccounts = ensureAccountingAccounts(state);
  const recEntry = buildReceivablePaymentJournalEntry(
    accountingAccounts,
    payment,
    rec,
    flow,
    nextJournalNumber(state),
    state.accounts
  );

  const nextState: AppState = {
    ...state,
    receivables: state.receivables.map((r) =>
      r.id === rec.id ? { ...r, saldoPendienteNIO: newBalance, estado: newStatus } : r
    ),
    receivablePayments: [payment, ...state.receivablePayments],
    sales: state.sales.map((s) =>
      s.id === rec.ventaId ? { ...s, estadoPago: newStatus === 'Pagada' ? 'Pagada' : 'Parcial' } : s
    ),
    accounts,
    cashFlow: [flow, ...state.cashFlow],
    accountingAccounts,
    journalEntries: upsertJournalForOrigin(state, recEntry),
    auditLog: appendAudit(
      state,
      'Cuentas por Cobrar',
      'ABONO_CXC',
      rec.id,
      `Abono C$ ${dual.montoNIO} a ${rec.cliente}. Nuevo saldo: C$ ${newBalance}`
    ),
    syncQueue: enqueueSync(state, 'receivablePayments', payment),
  };

  return { ok: true, state: nextState };
}

export function registerPayablePayment(
  state: AppState,
  input: {
    cxpId: string;
    fecha: string;
    cuentaId: string;
    moneda: CurrencyCode;
    tasaCambio?: number;
    montoOriginal: number;
    referencia?: string;
    adminOverride?: boolean;
  }
): ActionResult {
  const periodCheck = canWriteInPeriod(state, input.fecha, input.adminOverride);
  if (!periodCheck.allowed) return { ok: false, error: periodCheck.reason, state };

  const pay = state.payables.find((p) => p.id === input.cxpId);
  if (!pay) return { ok: false, error: 'Cuenta por pagar no encontrada.', state };
  if (pay.estado === 'Pagada' || pay.saldoPendienteNIO <= 0) {
    return { ok: false, error: 'Esta obligación ya está pagada.', state };
  }
  if (input.montoOriginal <= 0) {
    return { ok: false, error: 'El monto del pago debe ser mayor a cero.', state };
  }

  const rate =
    input.tasaCambio && input.tasaCambio > 0 ? input.tasaCambio : state.config.tasaCambio;
  const dual = convertCurrency(input.montoOriginal, input.moneda, rate);
  if (dual.montoNIO > round2(pay.saldoPendienteNIO + 0.01)) {
    return {
      ok: false,
      error: `El pago (C$ ${dual.montoNIO}) no puede superar el saldo pendiente (C$ ${pay.saldoPendienteNIO}).`,
      state,
    };
  }

  const acc = state.accounts.find((a) => a.id === input.cuentaId);
  if (!acc) return { ok: false, error: 'Cuenta de origen inválida.', state };

  const newBalance = Math.max(0, round2(pay.saldoPendienteNIO - dual.montoNIO));
  const newStatus: Payable['estado'] = newBalance <= 0.01 ? 'Pagada' : 'Parcial';

  const payment: PayablePayment = {
    id: generateNextDocNumber('PCXP', state.payablePayments.map((p) => p.id)),
    cxpId: pay.id,
    fecha: input.fecha,
    cuentaId: acc.id,
    moneda: input.moneda,
    montoOriginal: dual.montoOriginal,
    tasaCambio: dual.tasaCambio,
    montoNIO: dual.montoNIO,
    montoUSD: dual.montoUSD,
    referencia: input.referencia,
    usuario: state.config.usuarioActual,
  };

  const deductAmount = acc.moneda === 'NIO' ? dual.montoNIO : dual.montoUSD;
  const accounts = state.accounts.map((a) =>
    a.id === acc.id ? { ...a, saldoActual: round2(a.saldoActual - deductAmount) } : a
  );

  const flow: CashFlowEntry = {
    id: generateNextDocNumber('FLJ', state.cashFlow.map((c) => c.id)),
    fecha: input.fecha,
    tipo: 'EGRESO',
    naturaleza: 'COSTO_COMPRAS',
    rubro: 'Pago Proveedor CxP',
    descripcion: `Pago ${pay.id} (${pay.proveedor})`,
    cuentaOrigenId: acc.id,
    monedaOriginal: input.moneda,
    montoOriginal: dual.montoOriginal,
    tasaCambio: dual.tasaCambio,
    montoNIO: dual.montoNIO,
    montoUSD: dual.montoUSD,
    comprobante: input.referencia,
    referenciaTipo: 'Pago_CxP',
    referenciaId: payment.id,
    usuario: state.config.usuarioActual,
  };

  const accountingAccounts = ensureAccountingAccounts(state);
  const payEntry = buildPayablePaymentJournalEntry(
    accountingAccounts,
    payment,
    pay,
    flow,
    nextJournalNumber(state),
    state.accounts
  );

  const nextState: AppState = {
    ...state,
    payables: state.payables.map((p) =>
      p.id === pay.id ? { ...p, saldoPendienteNIO: newBalance, estado: newStatus } : p
    ),
    payablePayments: [payment, ...state.payablePayments],
    purchases: state.purchases.map((c) =>
      c.id === pay.compraId ? { ...c, estadoPago: newStatus === 'Pagada' ? 'Pagada' : 'Parcial' } : c
    ),
    accounts,
    cashFlow: [flow, ...state.cashFlow],
    accountingAccounts,
    journalEntries: upsertJournalForOrigin(state, payEntry),
    auditLog: appendAudit(
      state,
      'Cuentas por Pagar',
      'PAGO_CXP',
      pay.id,
      `Pago C$ ${dual.montoNIO} a ${pay.proveedor}. Nuevo saldo: C$ ${newBalance}`
    ),
    syncQueue: enqueueSync(state, 'payablePayments', payment),
  };

  return { ok: true, state: nextState };
}

export function registerManualCashFlow(
  state: AppState,
  input: {
    fecha: string;
    tipo: 'INGRESO' | 'EGRESO';
    rubro: string;
    descripcion: string;
    cuentaId: string;
    moneda: CurrencyCode;
    montoOriginal: number;
    comprobante?: string;
    recurrencia?: 'Ninguna' | 'Semanal' | 'Quincenal' | 'Mensual';
    categoriaId?: string;
    distribucionLineas?: CashFlowLineSplit[];
    proveedor?: string;
    soporteUrl?: string;
    adminOverride?: boolean;
  }
): ActionResult {
  const periodCheck = canWriteInPeriod(state, input.fecha, input.adminOverride);
  if (!periodCheck.allowed) return { ok: false, error: periodCheck.reason, state };

  if (input.montoOriginal <= 0 || !input.descripcion.trim()) {
    return { ok: false, error: 'Descripción y monto mayor a cero son obligatorios.', state };
  }

  const acc = state.accounts.find((a) => a.id === input.cuentaId);
  if (!acc) return { ok: false, error: 'Cuenta/fondo no encontrado.', state };

  let cleanSplits: CashFlowLineSplit[] | undefined;
  if (input.distribucionLineas && input.distribucionLineas.length > 0) {
    cleanSplits = input.distribucionLineas
      .map((s) => ({
        categoriaId: s.categoriaId || '',
        ...(s.rubro?.trim() ? { rubro: s.rubro.trim() } : {}),
        montoOriginal: round2(Number(s.montoOriginal) || 0),
      }))
      .filter((s) => (s.categoriaId || s.rubro) && s.montoOriginal > 0);
    const sumSplits = round2(cleanSplits.reduce((sum, s) => sum + s.montoOriginal, 0));
    if (cleanSplits.length === 0 || Math.abs(round2(sumSplits - input.montoOriginal)) > 0.01) {
      return {
        ok: false,
        error: `La suma del prorrateo (${sumSplits}) debe coincidir con el monto total (${round2(input.montoOriginal)}).`,
        state,
      };
    }
  }

  const dual = convertCurrency(input.montoOriginal, input.moneda, state.config.tasaCambio);
  const deltaInAccCurrency = acc.moneda === 'NIO' ? dual.montoNIO : dual.montoUSD;

  const accounts = state.accounts.map((a) =>
    a.id === acc.id
      ? {
          ...a,
          saldoActual: round2(
            input.tipo === 'INGRESO'
              ? a.saldoActual + deltaInAccCurrency
              : a.saldoActual - deltaInAccCurrency
          ),
        }
      : a
  );

  const entry: CashFlowEntry = {
    id: generateNextDocNumber('FLJ', state.cashFlow.map((c) => c.id)),
    fecha: input.fecha,
    tipo: input.tipo,
    naturaleza: input.tipo === 'INGRESO' ? 'INGRESO_EXTRAORDINARIO' : 'GASTO_OPERATIVO',
    rubro: input.rubro,
    descripcion: input.descripcion.trim(),
    cuentaOrigenId: input.tipo === 'EGRESO' ? acc.id : undefined,
    cuentaDestinoId: input.tipo === 'INGRESO' ? acc.id : undefined,
    monedaOriginal: input.moneda,
    montoOriginal: dual.montoOriginal,
    tasaCambio: dual.tasaCambio,
    montoNIO: dual.montoNIO,
    montoUSD: dual.montoUSD,
    comprobante: input.comprobante,
    recurrencia: input.recurrencia || 'Ninguna',
    referenciaTipo: 'Manual',
    ...(cleanSplits ? { distribucionLineas: cleanSplits } : input.categoriaId ? { categoriaId: input.categoriaId } : {}),
    ...(input.proveedor?.trim() ? { proveedor: input.proveedor.trim() } : {}),
    ...(input.soporteUrl ? { soporteUrl: input.soporteUrl } : {}),
    usuario: state.config.usuarioActual,
  };

  const accountingAccounts = ensureAccountingAccounts(state);
  const cfEntry = buildManualCashFlowJournalEntry(
    accountingAccounts,
    entry,
    nextJournalNumber(state),
    state.config.rubroAccountMap,
    state.accounts
  );

  const nextState: AppState = {
    ...state,
    accounts,
    cashFlow: [entry, ...state.cashFlow],
    accountingAccounts,
    journalEntries: upsertJournalForOrigin(state, cfEntry),
    auditLog: appendAudit(
      state,
      'Caja y Gastos',
      input.tipo === 'INGRESO' ? 'INGRESO_EXTRAORDINARIO' : 'GASTO_OPERATIVO',
      entry.id,
      `${input.rubro}: ${entry.descripcion} (C$ ${dual.montoNIO})`
    ),
    syncQueue: enqueueSync(state, 'cashFlow', entry),
  };

  return { ok: true, state: nextState };
}

export function registerAccountTransfer(
  state: AppState,
  input: {
    fecha: string;
    cuentaOrigenId: string;
    cuentaDestinoId: string;
    montoOrigen: number;
    tasaAplicada: number;
    notas?: string;
    adminOverride?: boolean;
  }
): ActionResult {
  const periodCheck = canWriteInPeriod(state, input.fecha, input.adminOverride);
  if (!periodCheck.allowed) return { ok: false, error: periodCheck.reason, state };

  if (input.cuentaOrigenId === input.cuentaDestinoId) {
    return { ok: false, error: 'Las cuentas de origen y destino deben ser distintas.', state };
  }
  if (input.montoOrigen <= 0 || input.tasaAplicada <= 0) {
    return { ok: false, error: 'Monto y tasa aplicada deben ser mayores a cero.', state };
  }

  const origin = state.accounts.find((a) => a.id === input.cuentaOrigenId);
  const dest = state.accounts.find((a) => a.id === input.cuentaDestinoId);
  if (!origin || !dest) return { ok: false, error: 'Cuenta inválida.', state };

  const oficial = state.config.tasaCambio;
  let montoDestino = input.montoOrigen;
  let diffNIO = 0;

  if (origin.moneda !== dest.moneda) {
    if (origin.moneda === 'USD' && dest.moneda === 'NIO') {
      montoDestino = round2(input.montoOrigen * input.tasaAplicada);
      diffNIO = round2(montoDestino - input.montoOrigen * oficial);
    } else {
      montoDestino = round2(input.montoOrigen / input.tasaAplicada);
      diffNIO = round2(montoDestino * oficial - input.montoOrigen);
    }
  }

  const dualOrigin = convertCurrency(input.montoOrigen, origin.moneda, oficial);

  const accounts = state.accounts.map((a) => {
    if (a.id === origin.id) return { ...a, saldoActual: round2(a.saldoActual - input.montoOrigen) };
    if (a.id === dest.id) return { ...a, saldoActual: round2(a.saldoActual + montoDestino) };
    return a;
  });

  const entry: CashFlowEntry = {
    id: generateNextDocNumber('FLJ', state.cashFlow.map((c) => c.id)),
    fecha: input.fecha,
    tipo: 'TRANSFERENCIA',
    naturaleza: 'TRANSFERENCIA_INTERNA',
    rubro: 'Transferencia entre cuentas',
    descripcion: `${origin.nombre} → ${dest.nombre}${input.notas ? ` (${input.notas})` : ''}`,
    cuentaOrigenId: origin.id,
    cuentaDestinoId: dest.id,
    monedaOriginal: origin.moneda,
    montoOriginal: round2(input.montoOrigen),
    tasaCambio: input.tasaAplicada,
    montoNIO: dualOrigin.montoNIO,
    montoUSD: dualOrigin.montoUSD,
    diferencialCambiarioNIO: diffNIO,
    referenciaTipo: 'Transferencia',
    usuario: state.config.usuarioActual,
  };

  const accountingAccounts = ensureAccountingAccounts(state);
  const trEntry = buildManualCashFlowJournalEntry(
    accountingAccounts,
    entry,
    nextJournalNumber(state),
    state.config.rubroAccountMap,
    state.accounts
  );

  const nextState: AppState = {
    ...state,
    accounts,
    cashFlow: [entry, ...state.cashFlow],
    accountingAccounts,
    journalEntries: upsertJournalForOrigin(state, trEntry),
    auditLog: appendAudit(
      state,
      'Caja y Gastos',
      'TRANSFERENCIA_CUENTAS',
      entry.id,
      `${origin.nombre} -> ${dest.nombre} | Dif. cambiario: C$ ${diffNIO}`
    ),
    syncQueue: enqueueSync(state, 'cashFlow', entry),
  };

  return { ok: true, state: nextState };
}

export function createOrder(
  state: AppState,
  input: {
    fecha: string;
    fechaEntrega?: string;
    cliente: string;
    telefono?: string;
    reservarStock: boolean;
    descuentoNIO: number;
    notas?: string;
    lineas: Array<{ productoId: string; cantidad: number; precioUnitarioNIO: number }>;
  }
): ActionResult {
  if (state.config.rolActual === 'Solo lectura') {
    return { ok: false, error: 'Permiso denegado.', state };
  }
  if (!input.cliente.trim() || input.lineas.length === 0) {
    return { ok: false, error: 'Cliente y al menos una línea son obligatorios.', state };
  }

  let updatedProducts = [...state.products];
  const newMovements: InventoryMovement[] = [];
  const orderLines = [];
  let subtotal = 0;

  for (const l of input.lineas) {
    const idx = updatedProducts.findIndex((p) => p.id === l.productoId);
    if (idx === -1) return { ok: false, error: 'Producto no encontrado.', state };
    const prod = updatedProducts[idx];

    if (input.reservarStock && getAvailableStock(prod) < l.cantidad) {
      return {
        ok: false,
        error: `No hay suficiente stock disponible para reservar "${prod.nombre}".`,
        state,
      };
    }

    const lineSub = round2(l.cantidad * l.precioUnitarioNIO);
    subtotal = round2(subtotal + lineSub);
    orderLines.push({
      id: generateId('OL'),
      productoId: prod.id,
      productoNombre: prod.nombre,
      categoriaId: prod.categoriaId,
      cantidad: l.cantidad,
      precioUnitarioNIO: round2(l.precioUnitarioNIO),
      subtotalNIO: lineSub,
    });

    if (input.reservarStock) {
      updatedProducts[idx] = {
        ...prod,
        stockReservado: (prod.stockReservado || 0) + l.cantidad,
      };
      newMovements.push({
        id: generateId('MOV'),
        fecha: input.fecha,
        productoId: prod.id,
        productoNombre: prod.nombre,
        categoriaId: prod.categoriaId,
        tipo: 'RESERVA_PEDIDO',
        cantidad: 0,
        stockAnterior: prod.stockActual,
        stockNuevo: prod.stockActual,
        costoUnitarioNIO: prod.costoUnitarioNIO,
        referenciaTipo: 'Pedido',
        referenciaId: '',
        usuario: state.config.usuarioActual,
        notas: `Reserva ${l.cantidad} u. para ${input.cliente}`,
      });
    }
  }

  const totalNIO = Math.max(0, round2(subtotal - (input.descuentoNIO || 0)));
  const dual = convertCurrency(totalNIO, 'NIO', state.config.tasaCambio);
  const orderId = generateNextDocNumber('PED', state.orders.map((o) => o.id));
  const numero = generateNextDocNumber('PED', state.orders.map((o) => o.numero));
  for (const m of newMovements) m.referenciaId = orderId;

  const order: Order = {
    id: orderId,
    numero,
    fecha: input.fecha,
    fechaEntrega: input.fechaEntrega,
    cliente: input.cliente.trim(),
    telefono: input.telefono,
    estado: 'Confirmado',
    reservarStock: input.reservarStock,
    descuentoNIO: round2(input.descuentoNIO || 0),
    totalNIO: dual.montoNIO,
    totalUSD: dual.montoUSD,
    tasaCambio: dual.tasaCambio,
    lineas: orderLines,
    notas: input.notas,
    usuario: state.config.usuarioActual,
  };

  const nextState: AppState = {
    ...state,
    products: updatedProducts,
    movements: [...newMovements, ...state.movements],
    orders: [order, ...state.orders],
    auditLog: appendAudit(state, 'Pedidos', 'CREAR_PEDIDO', orderId, `${numero} (${order.cliente})`),
    syncQueue: enqueueSync(state, 'orders', order),
  };
  return { ok: true, state: nextState };
}

export function updateOrderStatus(
  state: AppState,
  orderId: string,
  newStatus: OrderStatus
): ActionResult {
  if (state.config.rolActual === 'Solo lectura') {
    return { ok: false, error: 'Permiso denegado.', state };
  }
  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return { ok: false, error: 'Pedido no encontrado.', state };

  let products = state.products;
  if (newStatus === 'Cancelado' && order.reservarStock && order.estado !== 'Cancelado') {
    // release reserved stock
    products = state.products.map((p) => {
      const line = order.lineas.find((l) => l.productoId === p.id);
      if (!line) return p;
      return { ...p, stockReservado: Math.max(0, (p.stockReservado || 0) - line.cantidad) };
    });
  }

  const nextState: AppState = {
    ...state,
    products,
    orders: state.orders.map((o) => (o.id === orderId ? { ...o, estado: newStatus } : o)),
    auditLog: appendAudit(state, 'Pedidos', 'CAMBIAR_ESTADO_PEDIDO', orderId, `${order.numero} -> ${newStatus}`),
    syncQueue: enqueueSync(state, 'orders', { orderId, newStatus }),
  };
  return { ok: true, state: nextState };
}

export function closeMonth(
  state: AppState,
  periodo: string,
  notas?: string
): ActionResult {
  if (state.config.rolActual !== 'Administrador') {
    return { ok: false, error: 'Solo el Administrador puede ejecutar cierres mensuales.', state };
  }
  if (state.monthlyCloses.some((c) => c.periodo === periodo)) {
    return { ok: false, error: `El periodo ${periodo} ya posee un cierre registrado.`, state };
  }

  const periodCash = state.cashFlow.filter((c) => c.fecha.slice(0, 7) === periodo);
  const ingresosOperativosNIO = round2(
    periodCash.filter((c) => c.naturaleza === 'INGRESO_OPERATIVO').reduce((a, b) => a + b.montoNIO, 0)
  );
  const ingresosExtraordinariosNIO = round2(
    periodCash.filter((c) => c.naturaleza === 'INGRESO_EXTRAORDINARIO').reduce((a, b) => a + b.montoNIO, 0)
  );
  const costoComprasNIO = round2(
    periodCash.filter((c) => c.naturaleza === 'COSTO_COMPRAS').reduce((a, b) => a + b.montoNIO, 0)
  );
  const gastosOperativosNIO = round2(
    periodCash.filter((c) => c.naturaleza === 'GASTO_OPERATIVO').reduce((a, b) => a + b.montoNIO, 0)
  );

  const periodSales = state.sales.filter((s) => s.fecha.slice(0, 7) === periodo);
  const ventasNIO = round2(periodSales.reduce((a, b) => a + b.totalNIO, 0));
  const costoVentasNIO = round2(periodSales.reduce((a, b) => a + b.costoTotalNIO, 0));
  const utilidadNetaNIO = round2(ventasNIO - costoVentasNIO + ingresosExtraordinariosNIO - gastosOperativosNIO);

  const close: MonthlyClose = {
    id: generateNextDocNumber('CIE', state.monthlyCloses.map((c) => c.id)),
    periodo,
    cerradoEn: new Date().toISOString(),
    cerradoPor: state.config.usuarioActual,
    ingresosOperativosNIO,
    ingresosExtraordinariosNIO,
    costoComprasNIO,
    gastosOperativosNIO,
    utilidadNetaNIO,
    bloqueado: true,
    notas,
  };

  const nextState: AppState = {
    ...state,
    monthlyCloses: [close, ...state.monthlyCloses],
    auditLog: appendAudit(state, 'Cierres', 'CERRAR_PERIODO', close.id, `Periodo ${periodo} bloqueado`),
    syncQueue: enqueueSync(state, 'monthlyCloses', close),
  };
  return { ok: true, state: nextState };
}

export function toggleMonthlyCloseLock(state: AppState, closeId: string): ActionResult {
  if (state.config.rolActual !== 'Administrador') {
    return { ok: false, error: 'Solo el Administrador puede bloquear/desbloquear periodos.', state };
  }
  const target = state.monthlyCloses.find((c) => c.id === closeId);
  if (!target) return { ok: false, error: 'Cierre no encontrado.', state };

  const nextState: AppState = {
    ...state,
    monthlyCloses: state.monthlyCloses.map((c) =>
      c.id === closeId ? { ...c, bloqueado: !c.bloqueado } : c
    ),
    auditLog: appendAudit(
      state,
      'Cierres',
      target.bloqueado ? 'DESBLOQUEAR_PERIODO' : 'BLOQUEAR_PERIODO',
      closeId,
      `Periodo ${target.periodo}`
    ),
    syncQueue: enqueueSync(state, 'monthlyCloses', { closeId }),
  };
  return { ok: true, state: nextState };
}

export function upsertAccount(
  state: AppState,
  input: {
    id?: string;
    nombre: string;
    tipo: AccountFund['tipo'];
    moneda: CurrencyCode;
    saldoInicial?: number;
    activo: boolean;
  }
): ActionResult {
  if (state.config.rolActual === 'Solo lectura') {
    return { ok: false, error: 'Permiso denegado: rol Solo lectura.', state };
  }
  const cleanName = input.nombre.trim();
  if (!cleanName) {
    return { ok: false, error: 'El nombre de la cuenta/caja es obligatorio.', state };
  }

  const existing = input.id ? state.accounts.find((a) => a.id === input.id) : undefined;
  if (existing) {
    const rawInitial = round2(Number(input.saldoInicial) || 0);
    const applyOpeningBalance = round2(existing.saldoActual) === 0 && rawInitial !== 0;
    const isCard = isCreditCardAccountType(input.tipo);
    const openingBalance = applyOpeningBalance
      ? isCard
        ? -Math.abs(rawInitial)
        : rawInitial
      : existing.saldoActual;

    const updated: AccountFund = {
      ...existing,
      nombre: cleanName,
      tipo: input.tipo,
      activo: input.activo,
      saldoActual: openingBalance,
    };

    const updatedAccounts = state.accounts.map((a) => (a.id === existing.id ? updated : a));
    let cashFlow = state.cashFlow;
    const accountingAccounts = ensureAccountingAccounts(state);
    let journalEntries = state.journalEntries;

    if (applyOpeningBalance) {
      if (isCard) {
        const absDebt = Math.abs(rawInitial);
        const dualDebt = convertCurrency(absDebt, existing.moneda, state.config.tasaCambio);
        const acc3101 = accountingAccounts.find((a) => a.codigo === '3101') || accountingAccounts[0];
        const acc2102 = accountingAccounts.find((a) => a.codigo === '2102') || accountingAccounts[0];
        const cardInitEntry: JournalEntry = {
          id: generateId('AST'),
          numero: nextJournalNumber(state),
          fecha: new Date().toISOString(),
          descripcion: `Saldo inicial Tarjeta ${cleanName}`,
          origenTipo: 'Manual',
          tasaCambio: dualDebt.tasaCambio,
          totalDebeNIO: dualDebt.montoNIO,
          totalHaberNIO: dualDebt.montoNIO,
          lineas: [
            {
              id: generateId('JLN'),
              cuentaContableId: acc3101.id,
              cuentaCodigo: acc3101.codigo,
              cuentaNombre: acc3101.nombre,
              debeNIO: dualDebt.montoNIO,
              haberNIO: 0,
              nota: `Deuda inicial tarjeta ${cleanName}`,
            },
            {
              id: generateId('JLN'),
              cuentaContableId: acc2102.id,
              cuentaCodigo: acc2102.codigo,
              cuentaNombre: acc2102.nombre,
              debeNIO: 0,
              haberNIO: dualDebt.montoNIO,
              nota: `Deuda inicial tarjeta ${cleanName}`,
            },
          ],
          usuario: state.config.usuarioActual,
        };
        journalEntries = [cardInitEntry, ...(journalEntries || [])];
      } else if (rawInitial > 0) {
        const dualInit = convertCurrency(rawInitial, existing.moneda, state.config.tasaCambio);
        const initFlow: CashFlowEntry = {
          id: generateNextDocNumber('FLJ', cashFlow.map((c) => c.id)),
          fecha: new Date().toISOString(),
          tipo: 'INGRESO',
          naturaleza: 'INGRESO_EXTRAORDINARIO',
          rubro: 'Aportes de capital',
          descripcion: `Saldo inicial cuenta ${cleanName}`,
          cuentaDestinoId: existing.id,
          monedaOriginal: existing.moneda,
          montoOriginal: dualInit.montoOriginal,
          tasaCambio: dualInit.tasaCambio,
          montoNIO: dualInit.montoNIO,
          montoUSD: dualInit.montoUSD,
          referenciaTipo: 'Manual',
          usuario: state.config.usuarioActual,
        };
        cashFlow = [initFlow, ...cashFlow];
        const initEntry = buildManualCashFlowJournalEntry(
          accountingAccounts,
          initFlow,
          nextJournalNumber(state),
          { ...(state.config.rubroAccountMap || {}), 'Aportes de capital': 'ACC-3101' },
          updatedAccounts
        );
        journalEntries = upsertJournalForOrigin(state, initEntry);
      }
    }

    const nextState: AppState = {
      ...state,
      accounts: updatedAccounts,
      cashFlow,
      accountingAccounts,
      ...(journalEntries ? { journalEntries } : {}),
      auditLog: appendAudit(
        state,
        'Caja y Gastos',
        'EDITAR_CUENTA',
        existing.id,
        `${cleanName} (${updated.tipo} - ${updated.activo ? 'Activa' : 'Inactiva'}${
          applyOpeningBalance ? `, saldo inicial: ${openingBalance}` : ''
        })`
      ),
      syncQueue: enqueueSync(state, 'accounts', updated),
    };
    return { ok: true, state: nextState };
  }

  const id = generateNextDocNumber('CTA', state.accounts.map((a) => a.id));
  const rawInitial = round2(Number(input.saldoInicial) || 0);
  const isCard = isCreditCardAccountType(input.tipo);
  const initialBalance = isCard && rawInitial !== 0 ? -Math.abs(rawInitial) : rawInitial;
  const newAcc: AccountFund = {
    id,
    nombre: cleanName,
    tipo: input.tipo,
    moneda: input.moneda,
    saldoActual: initialBalance,
    activo: input.activo,
  };

  let cashFlow = state.cashFlow;
  const accountingAccounts = ensureAccountingAccounts(state);
  let journalEntries = state.journalEntries;

  if (isCard && rawInitial !== 0) {
    const absDebt = Math.abs(rawInitial);
    const dualDebt = convertCurrency(absDebt, input.moneda, state.config.tasaCambio);
    const acc3101 = accountingAccounts.find((a) => a.codigo === '3101') || accountingAccounts[0];
    const acc2102 = accountingAccounts.find((a) => a.codigo === '2102') || accountingAccounts[0];
    const cardInitEntry: JournalEntry = {
      id: generateId('AST'),
      numero: nextJournalNumber(state),
      fecha: new Date().toISOString(),
      descripcion: `Saldo inicial Tarjeta ${cleanName}`,
      origenTipo: 'Manual',
      tasaCambio: dualDebt.tasaCambio,
      totalDebeNIO: dualDebt.montoNIO,
      totalHaberNIO: dualDebt.montoNIO,
      lineas: [
        {
          id: generateId('JLN'),
          cuentaContableId: acc3101.id,
          cuentaCodigo: acc3101.codigo,
          cuentaNombre: acc3101.nombre,
          debeNIO: dualDebt.montoNIO,
          haberNIO: 0,
          nota: `Deuda inicial tarjeta ${cleanName}`,
        },
        {
          id: generateId('JLN'),
          cuentaContableId: acc2102.id,
          cuentaCodigo: acc2102.codigo,
          cuentaNombre: acc2102.nombre,
          debeNIO: 0,
          haberNIO: dualDebt.montoNIO,
          nota: `Saldo inicial ${cleanName}`,
        },
      ],
      usuario: state.config.usuarioActual,
    };
    journalEntries = [cardInitEntry, ...(journalEntries || [])];
  } else if (!isCard && initialBalance > 0) {
    const dualInit = convertCurrency(initialBalance, input.moneda, state.config.tasaCambio);
    const initFlow: CashFlowEntry = {
      id: generateNextDocNumber('FLJ', cashFlow.map((c) => c.id)),
      fecha: new Date().toISOString(),
      tipo: 'INGRESO',
      naturaleza: 'INGRESO_EXTRAORDINARIO',
      rubro: 'Aportes de capital',
      descripcion: `Saldo inicial cuenta ${cleanName}`,
      cuentaDestinoId: id,
      monedaOriginal: input.moneda,
      montoOriginal: dualInit.montoOriginal,
      tasaCambio: dualInit.tasaCambio,
      montoNIO: dualInit.montoNIO,
      montoUSD: dualInit.montoUSD,
      referenciaTipo: 'Manual',
      usuario: state.config.usuarioActual,
    };
    cashFlow = [initFlow, ...cashFlow];
    const initEntry = buildManualCashFlowJournalEntry(
      accountingAccounts,
      initFlow,
      nextJournalNumber(state),
      { ...(state.config.rubroAccountMap || {}), 'Aportes de capital': 'ACC-3101' },
      [...state.accounts, newAcc]
    );
    journalEntries = upsertJournalForOrigin(state, initEntry);
  }

  const nextState: AppState = {
    ...state,
    accounts: [...state.accounts, newAcc],
    cashFlow,
    accountingAccounts,
    ...(journalEntries ? { journalEntries } : {}),
    auditLog: appendAudit(
      state,
      'Caja y Gastos',
      'CREAR_CUENTA',
      id,
      `${cleanName} (${newAcc.tipo}, ${newAcc.moneda}, saldo inicial: ${newAcc.saldoActual})`
    ),
    syncQueue: enqueueSync(state, 'accounts', newAcc),
  };
  return { ok: true, state: nextState };
}

export function deleteAccount(state: AppState, accountId: string): ActionResult {
  if (state.config.rolActual === 'Solo lectura') {
    return { ok: false, error: 'Permiso denegado: rol Solo lectura.', state };
  }
  const acc = state.accounts.find((a) => a.id === accountId);
  if (!acc) {
    return { ok: false, error: 'Cuenta no encontrada.', state };
  }
  if (round2(acc.saldoActual) !== 0) {
    return {
      ok: false,
      error: 'Solo se pueden eliminar cuentas con saldo en 0.',
      state,
    };
  }

  const hasReferences =
    state.cashFlow.some((c) => c.cuentaOrigenId === accountId || c.cuentaDestinoId === accountId) ||
    state.sales.some((s) => s.cuentaId === accountId || s.deliveryCuentaId === accountId) ||
    state.purchases.some((p) => p.cuentaId === accountId) ||
    state.receivablePayments.some((p) => p.cuentaId === accountId) ||
    state.payablePayments.some((p) => p.cuentaId === accountId) ||
    state.receivables.some((r) => r.cuentaContrapartidaId === accountId) ||
    state.payables.some((p) => p.cuentaContrapartidaId === accountId);

  if (hasReferences) {
    return {
      ok: false,
      error:
        'No se puede eliminar: la cuenta tiene movimientos históricos vinculados. Puedes desactivarla en su lugar.',
      state,
    };
  }

  const nextState: AppState = {
    ...state,
    accounts: state.accounts.filter((a) => a.id !== accountId),
    auditLog: appendAudit(
      state,
      'Caja y Gastos',
      'ELIMINAR_CUENTA',
      accountId,
      `${acc.nombre} (${acc.tipo}, ${acc.moneda})`
    ),
    syncQueue: enqueueSync(state, 'accounts', { deletedId: accountId }),
  };
  return { ok: true, state: nextState };
}

export function updateManualCashFlow(
  state: AppState,
  input: {
    id: string;
    tipo: 'INGRESO' | 'EGRESO';
    rubro: string;
    descripcion: string;
    cuentaId: string;
    moneda: CurrencyCode;
    montoOriginal: number;
    comprobante?: string;
    recurrencia?: 'Ninguna' | 'Semanal' | 'Quincenal' | 'Mensual';
    categoriaId?: string;
    distribucionLineas?: CashFlowLineSplit[];
    proveedor?: string;
    soporteUrl?: string;
    adminOverride?: boolean;
  }
): ActionResult {
  const oldEntry = state.cashFlow.find((c) => c.id === input.id);
  if (!oldEntry) {
    return { ok: false, error: 'Movimiento no encontrado.', state };
  }

  const periodCheck = canWriteInPeriod(state, oldEntry.fecha, input.adminOverride);
  if (!periodCheck.allowed) {
    return { ok: false, error: periodCheck.reason, state };
  }

  if (oldEntry.referenciaTipo && oldEntry.referenciaTipo !== 'Manual') {
    return {
      ok: false,
      error: `Este movimiento proviene de ${oldEntry.referenciaTipo} (${oldEntry.referenciaId || ''}) y no puede editarse directamente aquí para preservar la conciliación.`,
      state,
    };
  }

  if (input.montoOriginal <= 0 || !input.descripcion.trim()) {
    return { ok: false, error: 'Descripción y monto mayor a cero son obligatorios.', state };
  }

  const newAcc = state.accounts.find((a) => a.id === input.cuentaId);
  if (!newAcc) {
    return { ok: false, error: 'Cuenta/fondo no encontrado.', state };
  }

  let cleanSplits: CashFlowLineSplit[] | undefined;
  if (input.distribucionLineas && input.distribucionLineas.length > 0) {
    cleanSplits = input.distribucionLineas
      .map((s) => ({
        categoriaId: s.categoriaId || '',
        ...(s.rubro?.trim() ? { rubro: s.rubro.trim() } : {}),
        montoOriginal: round2(Number(s.montoOriginal) || 0),
      }))
      .filter((s) => (s.categoriaId || s.rubro) && s.montoOriginal > 0);
    const sumSplits = round2(cleanSplits.reduce((sum, s) => sum + s.montoOriginal, 0));
    if (cleanSplits.length === 0 || Math.abs(round2(sumSplits - input.montoOriginal)) > 0.01) {
      return {
        ok: false,
        error: `La suma del prorrateo (${sumSplits}) debe coincidir con el monto total (${round2(input.montoOriginal)}).`,
        state,
      };
    }
  }

  const oldAccId =
    oldEntry.tipo === 'INGRESO' ? oldEntry.cuentaDestinoId : oldEntry.cuentaOrigenId;

  // 1. Reverse old impact
  let accounts = state.accounts.map((a) => {
    if (a.id !== oldAccId) return a;
    const oldDelta = a.moneda === 'NIO' ? oldEntry.montoNIO : oldEntry.montoUSD;
    const reversedBalance =
      oldEntry.tipo === 'INGRESO'
        ? round2(a.saldoActual - oldDelta)
        : round2(a.saldoActual + oldDelta);
    return { ...a, saldoActual: reversedBalance };
  });

  // 2. Apply new impact
  const dual = convertCurrency(input.montoOriginal, input.moneda, state.config.tasaCambio);
  accounts = accounts.map((a) => {
    if (a.id !== newAcc.id) return a;
    const newDelta = a.moneda === 'NIO' ? dual.montoNIO : dual.montoUSD;
    const updatedBalance =
      input.tipo === 'INGRESO'
        ? round2(a.saldoActual + newDelta)
        : round2(a.saldoActual - newDelta);
    return { ...a, saldoActual: updatedBalance };
  });

  const updatedEntry: CashFlowEntry = {
    ...oldEntry,
    tipo: input.tipo,
    naturaleza: input.tipo === 'INGRESO' ? 'INGRESO_EXTRAORDINARIO' : 'GASTO_OPERATIVO',
    rubro: input.rubro,
    descripcion: input.descripcion.trim(),
    cuentaOrigenId: input.tipo === 'EGRESO' ? newAcc.id : undefined,
    cuentaDestinoId: input.tipo === 'INGRESO' ? newAcc.id : undefined,
    monedaOriginal: input.moneda,
    montoOriginal: dual.montoOriginal,
    tasaCambio: dual.tasaCambio,
    montoNIO: dual.montoNIO,
    montoUSD: dual.montoUSD,
    comprobante: input.comprobante,
    recurrencia: input.recurrencia || 'Ninguna',
    categoriaId: cleanSplits ? undefined : input.categoriaId || undefined,
    distribucionLineas: cleanSplits,
    proveedor: input.proveedor?.trim() || undefined,
    soporteUrl: input.soporteUrl || undefined,
  };

  const accountingAccounts = ensureAccountingAccounts(state);
  const cfEntry = buildManualCashFlowJournalEntry(
    accountingAccounts,
    updatedEntry,
    nextJournalNumber(state),
    state.config.rubroAccountMap,
    state.accounts
  );

  const nextState: AppState = {
    ...state,
    accounts,
    cashFlow: state.cashFlow.map((c) => (c.id === oldEntry.id ? updatedEntry : c)),
    accountingAccounts,
    journalEntries: upsertJournalForOrigin(state, cfEntry),
    auditLog: appendAudit(
      state,
      'Caja y Gastos',
      'EDITAR_MOVIMIENTO_CAJA',
      oldEntry.id,
      `${updatedEntry.rubro}: ${updatedEntry.descripcion} (C$ ${dual.montoNIO})`
    ),
    syncQueue: enqueueSync(state, 'cashFlow', updatedEntry),
  };

  return { ok: true, state: nextState };
}

export function upsertContact(
  state: AppState,
  input: Omit<Contact, 'id' | 'creadoEn'> & { id?: string }
): ActionResult {
  if (state.config.rolActual === 'Solo lectura') {
    return { ok: false, error: 'Permiso denegado: rol Solo lectura.', state };
  }
  const cleanName = input.nombre.trim();
  if (!cleanName) {
    return { ok: false, error: 'El nombre del cliente/proveedor es obligatorio.', state };
  }

  const list = state.contacts || [];
  const duplicate = list.some(
    (c) => c.nombre.toLowerCase() === cleanName.toLowerCase() && c.id !== input.id
  );
  if (duplicate) {
    return { ok: false, error: `Ya existe un contacto registrado con el nombre "${cleanName}".`, state };
  }

  const existing = input.id ? list.find((c) => c.id === input.id) : undefined;
  const prefix = input.tipo === 'Proveedor' ? 'PRV' : 'CLI';
  const id = existing ? existing.id : generateNextDocNumber(prefix, list.map((c) => c.id));

  const contact: Contact = {
    id,
    tipo: input.tipo,
    nombre: cleanName,
    identificacion: input.identificacion?.trim() || undefined,
    telefono: input.telefono?.trim() || undefined,
    correo: input.correo?.trim() || undefined,
    direccion: input.direccion?.trim() || undefined,
    notas: input.notas?.trim() || undefined,
    activo: input.activo ?? true,
    creadoEn: existing ? existing.creadoEn : new Date().toISOString(),
  };

  const contacts = existing
    ? list.map((c) => (c.id === id ? contact : c))
    : [contact, ...list];

  const nextState: AppState = {
    ...state,
    contacts,
    auditLog: appendAudit(
      state,
      'Clientes y Proveedores',
      existing ? 'EDITAR_CONTACTO' : 'CREAR_CONTACTO',
      id,
      `${contact.tipo}: ${contact.nombre}`
    ),
    syncQueue: enqueueSync(state, 'contacts', contact),
  };

  return { ok: true, state: nextState };
}

export function deleteContact(state: AppState, contactId: string): ActionResult {
  if (state.config.rolActual === 'Solo lectura') {
    return { ok: false, error: 'Permiso denegado: rol Solo lectura.', state };
  }
  const list = state.contacts || [];
  const target = list.find((c) => c.id === contactId);
  if (!target) {
    return { ok: false, error: 'Contacto no encontrado.', state };
  }

  const nextState: AppState = {
    ...state,
    contacts: list.filter((c) => c.id !== contactId),
    auditLog: appendAudit(
      state,
      'Clientes y Proveedores',
      'ELIMINAR_CONTACTO',
      contactId,
      `${target.tipo}: ${target.nombre}`
    ),
    syncQueue: enqueueSync(state, 'contacts', { deletedId: contactId }),
  };

  return { ok: true, state: nextState };
}

function reverseSaleImpact(
  state: AppState,
  oldSale: Sale,
  adminOverride = false
): ActionResult {
  const periodCheck = canWriteInPeriod(state, oldSale.fecha, adminOverride);
  if (!periodCheck.allowed) return { ok: false, error: periodCheck.reason, state };

  if (oldSale.metodoPago === 'Crédito') {
    const cxc = state.receivables.find((r) => r.ventaId === oldSale.id);
    if (cxc) {
      const hasPayments =
        state.receivablePayments.some((rp) => rp.cxcId === cxc.id) ||
        cxc.estado !== 'Pendiente' ||
        round2(cxc.saldoPendienteNIO) < round2(cxc.montoOriginalNIO - 0.01);
      if (hasPayments) {
        return {
          ok: false,
          error:
            'Esta venta a crédito ya tiene abonos registrados en Cuentas por Cobrar. Anula los abonos primero.',
          state,
        };
      }
    }
  }

  let updatedProducts = [...state.products];
  for (const l of oldSale.lineas) {
    const idx = updatedProducts.findIndex((p) => p.id === l.productoId);
    if (idx === -1) continue;
    const prod = updatedProducts[idx];
    updatedProducts[idx] = {
      ...prod,
      stockActual: prod.stockActual + l.cantidad,
    };
  }

  let accounts = state.accounts;
  const linkedFlows = state.cashFlow.filter(
    (c) => c.referenciaTipo === 'Venta' && c.referenciaId === oldSale.id
  );
  if (linkedFlows.length > 0) {
    for (const fl of linkedFlows) {
      if (!fl.cuentaDestinoId) continue;
      const acc = accounts.find((a) => a.id === fl.cuentaDestinoId);
      if (!acc) continue;
      const revertAmount = acc.moneda === 'NIO' ? fl.montoNIO : fl.montoUSD;
      accounts = accounts.map((a) =>
        a.id === acc.id ? { ...a, saldoActual: round2(a.saldoActual - revertAmount) } : a
      );
    }
  } else if (oldSale.metodoPago !== 'Crédito' && oldSale.cuentaId) {
    const acc = accounts.find((a) => a.id === oldSale.cuentaId);
    if (acc) {
      const revertAmount = acc.moneda === 'NIO' ? oldSale.totalNIO : oldSale.totalUSD;
      accounts = accounts.map((a) =>
        a.id === acc.id ? { ...a, saldoActual: round2(a.saldoActual - revertAmount) } : a
      );
    }
  }

  const nextState: AppState = {
    ...state,
    products: updatedProducts,
    accounts,
    movements: state.movements.filter(
      (m) => !(m.referenciaTipo === 'Venta' && m.referenciaId === oldSale.id)
    ),
    cashFlow: state.cashFlow.filter(
      (c) => !(c.referenciaTipo === 'Venta' && c.referenciaId === oldSale.id)
    ),
    receivables: state.receivables.filter((r) => r.ventaId !== oldSale.id),
    sales: state.sales.filter((s) => s.id !== oldSale.id),
    journalEntries: removeJournalForOrigin(state, 'Venta', oldSale.id),
  };

  return { ok: true, state: nextState };
}

export function cancelSale(
  state: AppState,
  saleId: string,
  adminOverride = false
): ActionResult {
  const oldSale = state.sales.find((s) => s.id === saleId);
  if (!oldSale) return { ok: false, error: 'Venta no encontrada.', state };

  const reversed = reverseSaleImpact(state, oldSale, adminOverride);
  if (!reversed.ok) return reversed;

  const nextState: AppState = {
    ...reversed.state,
    auditLog: appendAudit(
      reversed.state,
      'Ventas',
      'ANULAR_VENTA',
      oldSale.id,
      `Anulada ${oldSale.numero} (${oldSale.cliente}) por C$ ${oldSale.totalNIO}`
    ),
    syncQueue: enqueueSync(reversed.state, 'sales', { cancelledId: oldSale.id }),
  };

  return { ok: true, state: nextState };
}

export function updateSale(
  state: AppState,
  saleId: string,
  input: {
    fecha?: string;
    cliente: string;
    metodoPago: PaymentMethod;
    cuentaId?: string;
    moneda: CurrencyCode;
    tasaCambio?: number;
    descuentoNIO: number;
    deliveryNIO?: number;
    deliveryDireccion?: string;
    deliveryCuentaId?: string;
    fechaVencimiento?: string;
    notas?: string;
    allowNegativeStockOverride?: boolean;
    adminOverride?: boolean;
    lineas: Array<{ productoId: string; cantidad: number; precioUnitarioNIO: number }>;
  }
): ActionResult {
  const oldSale = state.sales.find((s) => s.id === saleId);
  if (!oldSale) return { ok: false, error: 'Venta no encontrada.', state };

  const reversed = reverseSaleImpact(state, oldSale, input.adminOverride);
  if (!reversed.ok) return reversed;

  const applied = registerSale(reversed.state, {
    ...input,
    fecha: input.fecha || oldSale.fecha,
  });
  if (!applied.ok) return applied;

  const newCreated = applied.state.sales[0];
  const updatedSale: Sale = {
    ...newCreated,
    id: oldSale.id,
    numero: oldSale.numero,
    pedidoOrigenId: oldSale.pedidoOrigenId,
  };

  const nextState: AppState = {
    ...applied.state,
    sales: [updatedSale, ...applied.state.sales.filter((s) => s.id !== newCreated.id)],
    movements: applied.state.movements.map((m) =>
      m.referenciaTipo === 'Venta' && m.referenciaId === newCreated.id
        ? { ...m, referenciaId: oldSale.id }
        : m
    ),
    cashFlow: applied.state.cashFlow.map((c) =>
      c.referenciaTipo === 'Venta' && c.referenciaId === newCreated.id
        ? {
            ...c,
            referenciaId: oldSale.id,
            descripcion: `Venta ${oldSale.numero} - ${updatedSale.cliente}`,
          }
        : c
    ),
    receivables: applied.state.receivables.map((r) =>
      r.ventaId === newCreated.id
        ? { ...r, ventaId: oldSale.id, ventaNumero: oldSale.numero }
        : r
    ),
    journalEntries: upsertJournalForOrigin(
      {
        ...applied.state,
        journalEntries: removeJournalForOrigin(applied.state, 'Venta', newCreated.id),
      },
      buildSaleJournalEntry(
        ensureAccountingAccounts(applied.state),
        updatedSale,
        nextJournalNumber(applied.state),
        applied.state.categories,
        applied.state.accounts,
        ensureBusinessLines(applied.state)
      )
    ),
    auditLog: appendAudit(
      applied.state,
      'Ventas',
      'EDITAR_VENTA',
      oldSale.id,
      `Editada ${oldSale.numero} (${updatedSale.cliente}) por C$ ${updatedSale.totalNIO}`
    ),
    syncQueue: enqueueSync(applied.state, 'sales', updatedSale),
  };

  return { ok: true, state: nextState };
}

function reverseOrderImpact(state: AppState, oldOrder: Order): ActionResult {
  if (state.config.rolActual === 'Solo lectura') {
    return { ok: false, error: 'Permiso denegado: rol Solo lectura.', state };
  }
  if (oldOrder.ventaIdGenerada) {
    return {
      ok: false,
      error: `Este pedido ya fue facturado (${oldOrder.ventaIdGenerada}) y no puede modificarse ni eliminarse.`,
      state,
    };
  }

  let products = state.products;
  if (oldOrder.reservarStock && oldOrder.estado !== 'Cancelado') {
    products = state.products.map((p) => {
      const line = oldOrder.lineas.find((l) => l.productoId === p.id);
      if (!line) return p;
      return { ...p, stockReservado: Math.max(0, (p.stockReservado || 0) - line.cantidad) };
    });
  }

  const nextState: AppState = {
    ...state,
    products,
    movements: state.movements.filter(
      (m) => !(m.referenciaTipo === 'Pedido' && m.referenciaId === oldOrder.id)
    ),
    orders: state.orders.filter((o) => o.id !== oldOrder.id),
  };

  return { ok: true, state: nextState };
}

export function deleteOrder(state: AppState, orderId: string): ActionResult {
  const oldOrder = state.orders.find((o) => o.id === orderId);
  if (!oldOrder) return { ok: false, error: 'Pedido no encontrado.', state };

  const reversed = reverseOrderImpact(state, oldOrder);
  if (!reversed.ok) return reversed;

  const nextState: AppState = {
    ...reversed.state,
    auditLog: appendAudit(
      reversed.state,
      'Pedidos',
      'ELIMINAR_PEDIDO',
      oldOrder.id,
      `Eliminado ${oldOrder.numero} (${oldOrder.cliente})`
    ),
    syncQueue: enqueueSync(reversed.state, 'orders', { deletedId: oldOrder.id }),
  };

  return { ok: true, state: nextState };
}

export function updateOrder(
  state: AppState,
  orderId: string,
  input: {
    fecha?: string;
    fechaEntrega?: string;
    cliente: string;
    telefono?: string;
    reservarStock: boolean;
    descuentoNIO: number;
    notas?: string;
    lineas: Array<{ productoId: string; cantidad: number; precioUnitarioNIO: number }>;
  }
): ActionResult {
  const oldOrder = state.orders.find((o) => o.id === orderId);
  if (!oldOrder) return { ok: false, error: 'Pedido no encontrado.', state };

  const reversed = reverseOrderImpact(state, oldOrder);
  if (!reversed.ok) return reversed;

  const applied = createOrder(reversed.state, {
    ...input,
    fecha: input.fecha || oldOrder.fecha,
  });
  if (!applied.ok) return applied;

  const newCreated = applied.state.orders[0];
  const updatedOrder: Order = {
    ...newCreated,
    id: oldOrder.id,
    numero: oldOrder.numero,
    estado: oldOrder.estado,
  };

  const nextState: AppState = {
    ...applied.state,
    orders: [updatedOrder, ...applied.state.orders.filter((o) => o.id !== newCreated.id)],
    movements: applied.state.movements.map((m) =>
      m.referenciaTipo === 'Pedido' && m.referenciaId === newCreated.id
        ? { ...m, referenciaId: oldOrder.id }
        : m
    ),
    auditLog: appendAudit(
      applied.state,
      'Pedidos',
      'EDITAR_PEDIDO',
      oldOrder.id,
      `Editado ${oldOrder.numero} (${updatedOrder.cliente})`
    ),
    syncQueue: enqueueSync(applied.state, 'orders', updatedOrder),
  };

  return { ok: true, state: nextState };
}

export function deleteManualCashFlow(
  state: AppState,
  entryId: string,
  adminOverride = false
): ActionResult {
  const oldEntry = state.cashFlow.find((c) => c.id === entryId);
  if (!oldEntry) return { ok: false, error: 'Movimiento no encontrado.', state };

  const periodCheck = canWriteInPeriod(state, oldEntry.fecha, adminOverride);
  if (!periodCheck.allowed) return { ok: false, error: periodCheck.reason, state };

  if (
    oldEntry.referenciaTipo &&
    oldEntry.referenciaTipo !== 'Manual' &&
    oldEntry.referenciaTipo !== 'Transferencia'
  ) {
    return {
      ok: false,
      error: `Este movimiento proviene de ${oldEntry.referenciaTipo} (${oldEntry.referenciaId || ''}). Anúlalo desde su módulo correspondiente.`,
      state,
    };
  }

  let accounts = state.accounts;
  if (oldEntry.tipo === 'INGRESO' && oldEntry.cuentaDestinoId) {
    accounts = accounts.map((a) => {
      if (a.id !== oldEntry.cuentaDestinoId) return a;
      const delta = a.moneda === 'NIO' ? oldEntry.montoNIO : oldEntry.montoUSD;
      return { ...a, saldoActual: round2(a.saldoActual - delta) };
    });
  } else if (oldEntry.tipo === 'EGRESO' && oldEntry.cuentaOrigenId) {
    accounts = accounts.map((a) => {
      if (a.id !== oldEntry.cuentaOrigenId) return a;
      const delta = a.moneda === 'NIO' ? oldEntry.montoNIO : oldEntry.montoUSD;
      return { ...a, saldoActual: round2(a.saldoActual + delta) };
    });
  } else if (oldEntry.tipo === 'TRANSFERENCIA') {
    const origin = accounts.find((a) => a.id === oldEntry.cuentaOrigenId);
    const dest = accounts.find((a) => a.id === oldEntry.cuentaDestinoId);
    if (origin && dest) {
      const destDelta =
        origin.moneda === dest.moneda
          ? oldEntry.montoOriginal
          : origin.moneda === 'USD' && dest.moneda === 'NIO'
            ? round2(oldEntry.montoOriginal * oldEntry.tasaCambio)
            : round2(oldEntry.montoOriginal / oldEntry.tasaCambio);
      accounts = accounts.map((a) => {
        if (a.id === origin.id) return { ...a, saldoActual: round2(a.saldoActual + oldEntry.montoOriginal) };
        if (a.id === dest.id) return { ...a, saldoActual: round2(a.saldoActual - destDelta) };
        return a;
      });
    }
  }

  const nextState: AppState = {
    ...state,
    accounts,
    cashFlow: state.cashFlow.filter((c) => c.id !== oldEntry.id),
    journalEntries: removeJournalForOrigin(state, 'CashFlow', oldEntry.id),
    auditLog: appendAudit(
      state,
      'Caja y Gastos',
      'ANULAR_MOVIMIENTO_CAJA',
      oldEntry.id,
      `Anulado ${oldEntry.rubro}: ${oldEntry.descripcion} (C$ ${oldEntry.montoNIO})`
    ),
    syncQueue: enqueueSync(state, 'cashFlow', { deletedId: oldEntry.id }),
  };

  return { ok: true, state: nextState };
}

export function cancelReceivablePayment(
  state: AppState,
  paymentId: string,
  adminOverride = false
): ActionResult {
  const payment = state.receivablePayments.find((p) => p.id === paymentId);
  if (!payment) return { ok: false, error: 'Abono no encontrado.', state };

  const periodCheck = canWriteInPeriod(state, payment.fecha, adminOverride);
  if (!periodCheck.allowed) return { ok: false, error: periodCheck.reason, state };

  const rec = state.receivables.find((r) => r.id === payment.cxcId);
  if (!rec) return { ok: false, error: 'Cuenta por cobrar asociada no encontrada.', state };

  const restoredBalance = Math.min(
    rec.montoOriginalNIO,
    round2(rec.saldoPendienteNIO + payment.montoNIO)
  );
  const restoredStatus: Receivable['estado'] =
    restoredBalance >= round2(rec.montoOriginalNIO - 0.01) ? 'Pendiente' : 'Parcial';

  const accounts = state.accounts.map((a) => {
    if (a.id !== payment.cuentaId) return a;
    const delta = a.moneda === 'NIO' ? payment.montoNIO : payment.montoUSD;
    return { ...a, saldoActual: round2(a.saldoActual - delta) };
  });

  const nextState: AppState = {
    ...state,
    accounts,
    receivablePayments: state.receivablePayments.filter((p) => p.id !== payment.id),
    receivables: state.receivables.map((r) =>
      r.id === rec.id
        ? { ...r, saldoPendienteNIO: restoredBalance, estado: restoredStatus }
        : r
    ),
    sales: state.sales.map((s) =>
      s.id === rec.ventaId ? { ...s, estadoPago: restoredStatus } : s
    ),
    cashFlow: state.cashFlow.filter(
      (c) => !(c.referenciaTipo === 'Pago_CxC' && c.referenciaId === payment.id)
    ),
    journalEntries: removeJournalForOrigin(state, 'Pago_CxC', payment.id),
    auditLog: appendAudit(
      state,
      'Cuentas por Cobrar',
      'ANULAR_ABONO_CXC',
      payment.id,
      `Anulado abono ${payment.id} de ${rec.cliente} (C$ ${payment.montoNIO})`
    ),
    syncQueue: enqueueSync(state, 'receivablePayments', { cancelledId: payment.id }),
  };

  return { ok: true, state: nextState };
}

export function cancelPayablePayment(
  state: AppState,
  paymentId: string,
  adminOverride = false
): ActionResult {
  const payment = state.payablePayments.find((p) => p.id === paymentId);
  if (!payment) return { ok: false, error: 'Pago no encontrado.', state };

  const periodCheck = canWriteInPeriod(state, payment.fecha, adminOverride);
  if (!periodCheck.allowed) return { ok: false, error: periodCheck.reason, state };

  const pay = state.payables.find((p) => p.id === payment.cxpId);
  if (!pay) return { ok: false, error: 'Cuenta por pagar asociada no encontrada.', state };

  const restoredBalance = Math.min(
    pay.montoOriginalNIO,
    round2(pay.saldoPendienteNIO + payment.montoNIO)
  );
  const restoredStatus: Payable['estado'] =
    restoredBalance >= round2(pay.montoOriginalNIO - 0.01) ? 'Pendiente' : 'Parcial';

  const accounts = state.accounts.map((a) => {
    if (a.id !== payment.cuentaId) return a;
    const delta = a.moneda === 'NIO' ? payment.montoNIO : payment.montoUSD;
    return { ...a, saldoActual: round2(a.saldoActual + delta) };
  });

  const nextState: AppState = {
    ...state,
    accounts,
    payablePayments: state.payablePayments.filter((p) => p.id !== payment.id),
    payables: state.payables.map((p) =>
      p.id === pay.id
        ? { ...p, saldoPendienteNIO: restoredBalance, estado: restoredStatus }
        : p
    ),
    purchases: state.purchases.map((c) =>
      c.id === pay.compraId ? { ...c, estadoPago: restoredStatus } : c
    ),
    cashFlow: state.cashFlow.filter(
      (c) => !(c.referenciaTipo === 'Pago_CxP' && c.referenciaId === payment.id)
    ),
    journalEntries: removeJournalForOrigin(state, 'Pago_CxP', payment.id),
    auditLog: appendAudit(
      state,
      'Cuentas por Pagar',
      'ANULAR_PAGO_CXP',
      payment.id,
      `Anulado pago ${payment.id} a ${pay.proveedor} (C$ ${payment.montoNIO})`
    ),
    syncQueue: enqueueSync(state, 'payablePayments', { cancelledId: payment.id }),
  };

  return { ok: true, state: nextState };
}

export function upsertAccountingAccount(
  state: AppState,
  input: Omit<AccountingAccount, 'id'> & { id?: string }
): ActionResult {
  if (state.config.rolActual === 'Solo lectura') {
    return { ok: false, error: 'Permiso denegado: rol Solo lectura.', state };
  }
  const codigo = input.codigo.trim();
  const nombre = input.nombre.trim();
  if (!codigo || !nombre) {
    return { ok: false, error: 'Código y nombre de cuenta son obligatorios.', state };
  }

  const current = ensureAccountingAccounts(state);
  const dup = current.find((a) => a.codigo === codigo && a.id !== input.id);
  if (dup) {
    return { ok: false, error: `Ya existe una cuenta con el código ${codigo}.`, state };
  }

  const isEdit = Boolean(input.id && current.some((a) => a.id === input.id));
  const account: AccountingAccount = {
    id: input.id || generateId('ACC'),
    codigo,
    nombre,
    tipo: input.tipo,
    naturaleza:
      input.tipo === 'Activo' || input.tipo === 'Costo' || input.tipo === 'Gasto'
        ? 'Deudora'
        : 'Acreedora',
    sistema: input.sistema,
    activo: input.activo,
  };

  const accountingAccounts = (
    isEdit
      ? current.map((a) => (a.id === account.id ? account : a))
      : [...current, account]
  ).sort((a, b) => a.codigo.localeCompare(b.codigo));

  return {
    ok: true,
    state: {
      ...state,
      accountingAccounts,
      auditLog: appendAudit(
        state,
        'Contabilidad',
        isEdit ? 'EDITAR_CUENTA_CONTABLE' : 'CREAR_CUENTA_CONTABLE',
        account.id,
        `${account.codigo} - ${account.nombre} (${account.tipo})`
      ),
    },
  };
}

const DEPRECATED_ACCOUNTING_IDS = new Set(['ACC-4103', 'ACC-4104', 'ACC-5102', 'ACC-5103']);

export function deleteAccountingAccount(state: AppState, accountId: string): ActionResult {
  if (state.config.rolActual === 'Solo lectura') {
    return { ok: false, error: 'Permiso denegado: rol Solo lectura.', state };
  }
  const current = ensureAccountingAccounts(state);
  const acc = current.find((a) => a.id === accountId);
  if (!acc) {
    return { ok: false, error: 'Cuenta contable no encontrada.', state };
  }
  if (acc.sistema && !DEPRECATED_ACCOUNTING_IDS.has(acc.id)) {
    return { ok: false, error: 'No se puede eliminar una cuenta base del sistema.', state };
  }
  const usedInEntries = (state.journalEntries || []).some((e) =>
    e.lineas.some((l) => l.cuentaContableId === accountId)
  );
  if (usedInEntries) {
    return {
      ok: false,
      error: 'No se puede eliminar: tiene asientos contables vinculados. Reconstruye o desactívala.',
      state,
    };
  }
  const usedInCategories = state.categories.some((c) => c.cuentaInventarioId === accountId);
  if (usedInCategories) {
    return {
      ok: false,
      error: 'No se puede eliminar: está asignada a una categoría de inventario.',
      state,
    };
  }
  const usedInRubros = Object.values(state.config.rubroAccountMap || {}).includes(accountId);
  if (usedInRubros) {
    return {
      ok: false,
      error: 'No se puede eliminar: está asignada a un concepto/rubro en Parametrización.',
      state,
    };
  }

  return {
    ok: true,
    state: {
      ...state,
      accountingAccounts: current.filter((a) => a.id !== accountId),
      auditLog: appendAudit(
        state,
        'Contabilidad',
        'ELIMINAR_CUENTA_CONTABLE',
        accountId,
        `${acc.codigo} - ${acc.nombre}`
      ),
    },
  };
}

export function registerManualJournalEntry(
  state: AppState,
  input: {
    fecha: string;
    descripcion: string;
    lineas: Array<{ cuentaContableId: string; debeNIO: number; haberNIO: number; nota?: string }>;
    adminOverride?: boolean;
  }
): ActionResult {
  const periodCheck = canWriteInPeriod(state, input.fecha, input.adminOverride);
  if (!periodCheck.allowed) return { ok: false, error: periodCheck.reason, state };

  if (!input.descripcion.trim()) {
    return { ok: false, error: 'La descripción del asiento es obligatoria.', state };
  }

  const accounts = ensureAccountingAccounts(state);
  const builtLines: JournalLine[] = [];
  for (const l of input.lineas) {
    const debe = round2(l.debeNIO || 0);
    const haber = round2(l.haberNIO || 0);
    if (debe <= 0 && haber <= 0) continue;
    if (debe > 0 && haber > 0) {
      return { ok: false, error: 'Una línea no puede tener Debe y Haber a la vez.', state };
    }
    const acc = accounts.find((a) => a.id === l.cuentaContableId);
    if (!acc) return { ok: false, error: 'Cuenta contable no encontrada.', state };
    builtLines.push({
      id: generateId('JLN'),
      cuentaContableId: acc.id,
      cuentaCodigo: acc.codigo,
      cuentaNombre: acc.nombre,
      debeNIO: debe,
      haberNIO: haber,
      ...(l.nota?.trim() ? { nota: l.nota.trim() } : {}),
    });
  }

  if (builtLines.length < 2) {
    return { ok: false, error: 'El asiento debe tener al menos 2 líneas.', state };
  }

  const totalDebeNIO = round2(builtLines.reduce((acc, l) => acc + l.debeNIO, 0));
  const totalHaberNIO = round2(builtLines.reduce((acc, l) => acc + l.haberNIO, 0));
  if (totalDebeNIO <= 0 || Math.abs(totalDebeNIO - totalHaberNIO) > 0.01) {
    return {
      ok: false,
      error: `El asiento no cuadra: Debe (C$ ${totalDebeNIO}) ≠ Haber (C$ ${totalHaberNIO}).`,
      state,
    };
  }

  const entry: JournalEntry = {
    id: generateId('AST'),
    numero: nextJournalNumber(state),
    fecha: input.fecha,
    descripcion: input.descripcion.trim(),
    origenTipo: 'Manual',
    tasaCambio: state.config.tasaCambio,
    totalDebeNIO,
    totalHaberNIO,
    lineas: builtLines,
    usuario: state.config.usuarioActual,
  };

  return {
    ok: true,
    state: {
      ...state,
      accountingAccounts: accounts,
      journalEntries: [entry, ...(state.journalEntries || [])],
      auditLog: appendAudit(
        state,
        'Contabilidad',
        'ASIENTO_MANUAL',
        entry.id,
        `${entry.numero}: ${entry.descripcion} (C$ ${totalDebeNIO})`
      ),
    },
  };
}

export function deleteManualJournalEntry(
  state: AppState,
  entryId: string,
  adminOverride = false
): ActionResult {
  const existing = (state.journalEntries || []).find((j) => j.id === entryId);
  if (!existing) return { ok: false, error: 'Asiento no encontrado.', state };
  if (existing.origenTipo !== 'Manual') {
    return {
      ok: false,
      error: 'Solo se pueden eliminar asientos manuales aquí; los automáticos se anulan desde su documento origen.',
      state,
    };
  }
  const periodCheck = canWriteInPeriod(state, existing.fecha, adminOverride);
  if (!periodCheck.allowed) return { ok: false, error: periodCheck.reason, state };

  return {
    ok: true,
    state: {
      ...state,
      journalEntries: (state.journalEntries || []).filter((j) => j.id !== entryId),
      auditLog: appendAudit(
        state,
        'Contabilidad',
        'ELIMINAR_ASIENTO_MANUAL',
        existing.id,
        `Eliminado ${existing.numero}: ${existing.descripcion}`
      ),
    },
  };
}

export function reconcileCashBalanceWithAccounting(state: AppState): ActionResult {
  if (state.config.rolActual === 'Solo lectura') {
    return { ok: false, error: 'Permiso denegado: rol Solo lectura.', state };
  }
  const accountingAccounts = ensureAccountingAccounts(state);
  const safeRate = state.config.tasaCambio > 0 ? state.config.tasaCambio : 36.62;
  const liquidezTotalNIO = round2(
    state.accounts
      .filter((a) => a.activo && !isCreditCardAccountType(a.tipo))
      .reduce((acc, a) => acc + (a.moneda === 'NIO' ? a.saldoActual : a.saldoActual * safeRate), 0)
  );

  const acc1101 = accountingAccounts.find((a) => a.codigo === '1101') || accountingAccounts[0];
  const acc3101 =
    accountingAccounts.find((a) => a.codigo === '3101') ||
    accountingAccounts.find((a) => a.tipo === 'Patrimonio') ||
    accountingAccounts[0];

  const entries = state.journalEntries || [];
  let saldo1101 = 0;
  for (const e of entries) {
    for (const l of e.lineas) {
      if (l.cuentaContableId === acc1101.id || l.cuentaCodigo === '1101') {
        saldo1101 = round2(saldo1101 + l.debeNIO - l.haberNIO);
      }
    }
  }

  const diff = round2(liquidezTotalNIO - saldo1101);
  if (Math.abs(diff) <= 0.01) {
    return { ok: true, state: { ...state, accountingAccounts } };
  }

  const absDiff = Math.abs(diff);
  const isPositive = diff > 0;
  const cuadreEntry: JournalEntry = {
    id: generateId('AST'),
    numero: nextJournalNumber(state),
    fecha: new Date().toISOString(),
    descripcion: 'Cuadre saldo inicial Caja/Bancos (1101 vs Liquidez)',
    origenTipo: 'Manual',
    tasaCambio: safeRate,
    totalDebeNIO: absDiff,
    totalHaberNIO: absDiff,
    lineas: isPositive
      ? [
          {
            id: generateId('JLN'),
            cuentaContableId: acc1101.id,
            cuentaCodigo: acc1101.codigo,
            cuentaNombre: acc1101.nombre,
            debeNIO: absDiff,
            haberNIO: 0,
            nota: 'Ajuste cuadre saldo inicial de cuentas',
          },
          {
            id: generateId('JLN'),
            cuentaContableId: acc3101.id,
            cuentaCodigo: acc3101.codigo,
            cuentaNombre: acc3101.nombre,
            debeNIO: 0,
            haberNIO: absDiff,
            nota: 'Contrapartida saldo inicial Caja/Bancos',
          },
        ]
      : [
          {
            id: generateId('JLN'),
            cuentaContableId: acc3101.id,
            cuentaCodigo: acc3101.codigo,
            cuentaNombre: acc3101.nombre,
            debeNIO: absDiff,
            haberNIO: 0,
            nota: 'Ajuste cuadre saldo inicial de cuentas',
          },
          {
            id: generateId('JLN'),
            cuentaContableId: acc1101.id,
            cuentaCodigo: acc1101.codigo,
            cuentaNombre: acc1101.nombre,
            debeNIO: 0,
            haberNIO: absDiff,
            nota: 'Ajuste cuadre saldo inicial Caja/Bancos',
          },
        ],
    usuario: state.config.usuarioActual,
  };

  return {
    ok: true,
    state: {
      ...state,
      accountingAccounts,
      journalEntries: [cuadreEntry, ...entries],
      auditLog: appendAudit(
        state,
        'Contabilidad',
        'CUADRE_CAJA_1101',
        cuadreEntry.id,
        `Cuadre 1101 vs Liquidez por C$ ${diff}`
      ),
    },
  };
}

export function rebuildAccountingHistory(state: AppState): ActionResult {
  if (state.config.rolActual === 'Solo lectura') {
    return { ok: false, error: 'Permiso denegado: rol Solo lectura.', state };
  }
  const rawAccounts = ensureAccountingAccounts(state);
  const journalEntries = rebuildAllJournalEntries({ ...state, accountingAccounts: rawAccounts });
  const usedInEntries = new Set(
    journalEntries.flatMap((e) => e.lineas.map((l) => l.cuentaContableId))
  );
  const usedInRubros = new Set(Object.values(state.config.rubroAccountMap || {}));
  const accountingAccounts = rawAccounts.filter(
    (a) =>
      !DEPRECATED_ACCOUNTING_IDS.has(a.id) ||
      usedInEntries.has(a.id) ||
      usedInRubros.has(a.id)
  );

  const rebuiltState: AppState = {
    ...state,
    accountingAccounts,
    journalEntries,
    auditLog: appendAudit(
      state,
      'Contabilidad',
      'RECONSTRUIR_CONTABILIDAD',
      'SYSTEM',
      `Reconstruidos ${journalEntries.length} asientos contables desde historial.`
    ),
  };

  return reconcileCashBalanceWithAccounting(rebuiltState);
}

export function registerManualReceivable(
  state: AppState,
  input: {
    cliente: string;
    concepto: string;
    fechaEmision: string;
    fechaVencimiento: string;
    moneda: CurrencyCode;
    tasaCambio?: number;
    montoOriginal: number;
    esSaldoInicial: boolean;
    cuentaContrapartidaId?: string;
    adminOverride?: boolean;
  }
): ActionResult {
  const periodCheck = canWriteInPeriod(state, input.fechaEmision, input.adminOverride);
  if (!periodCheck.allowed) return { ok: false, error: periodCheck.reason, state };
  if (!input.cliente.trim()) return { ok: false, error: 'El nombre del cliente es obligatorio.', state };
  if (input.montoOriginal <= 0) return { ok: false, error: 'El monto debe ser mayor a cero.', state };

  const rate = input.tasaCambio && input.tasaCambio > 0 ? input.tasaCambio : state.config.tasaCambio;
  const dual = convertCurrency(input.montoOriginal, input.moneda, rate);
  const id = generateNextDocNumber('CXC', state.receivables.map((r) => r.id));
  const accountingAccounts = ensureAccountingAccounts(state);
  const contraId = input.cuentaContrapartidaId || 'ACC-3101';

  const rec: Receivable = {
    id,
    ventaId: '',
    ventaNumero: input.concepto.trim() || (input.esSaldoInicial ? 'Saldo Inicial' : 'CxC Manual'),
    cliente: input.cliente.trim(),
    fechaEmision: input.fechaEmision,
    fechaVencimiento: input.fechaVencimiento,
    montoOriginalNIO: dual.montoNIO,
    saldoPendienteNIO: dual.montoNIO,
    tasaCambio: rate,
    estado: 'Pendiente',
    origen: 'Manual',
    esSaldoInicial: input.esSaldoInicial,
    concepto: input.concepto.trim(),
    cuentaContrapartidaId: contraId,
    monedaOriginal: input.moneda,
    montoOriginalMoneda: dual.montoOriginal,
  };

  const entry = buildManualReceivableJournalEntry(accountingAccounts, rec, nextJournalNumber(state));

  return {
    ok: true,
    state: {
      ...state,
      receivables: [rec, ...state.receivables],
      accountingAccounts,
      journalEntries: upsertJournalForOrigin(state, entry),
      auditLog: appendAudit(
        state,
        'Cuentas por Cobrar',
        'REGISTRAR_CXC_MANUAL',
        rec.id,
        `${rec.esSaldoInicial ? 'Saldo Inicial' : 'Manual'} ${rec.cliente}: C$ ${dual.montoNIO}`
      ),
      syncQueue: enqueueSync(state, 'receivables', rec),
    },
  };
}

export function updateManualReceivable(
  state: AppState,
  cxcId: string,
  input: {
    cliente: string;
    concepto: string;
    fechaEmision: string;
    fechaVencimiento: string;
    moneda: CurrencyCode;
    tasaCambio?: number;
    montoOriginal: number;
    esSaldoInicial: boolean;
    cuentaContrapartidaId?: string;
    adminOverride?: boolean;
  }
): ActionResult {
  const existing = state.receivables.find((r) => r.id === cxcId);
  if (!existing) return { ok: false, error: 'Cuenta por cobrar no encontrada.', state };
  if (existing.origen !== 'Manual' && existing.ventaId) {
    return { ok: false, error: 'Solo se pueden editar aquí registros creados manualmente.', state };
  }
  const hasPayments = state.receivablePayments.some((p) => p.cxcId === cxcId);
  if (hasPayments) {
    return { ok: false, error: 'Esta CxC ya tiene abonos registrados. Anula los abonos antes de editarla.', state };
  }
  const periodCheck = canWriteInPeriod(state, input.fechaEmision, input.adminOverride);
  if (!periodCheck.allowed) return { ok: false, error: periodCheck.reason, state };
  if (!input.cliente.trim()) return { ok: false, error: 'El nombre del cliente es obligatorio.', state };
  if (input.montoOriginal <= 0) return { ok: false, error: 'El monto debe ser mayor a cero.', state };

  const rate = input.tasaCambio && input.tasaCambio > 0 ? input.tasaCambio : state.config.tasaCambio;
  const dual = convertCurrency(input.montoOriginal, input.moneda, rate);
  const accountingAccounts = ensureAccountingAccounts(state);
  const contraId = input.cuentaContrapartidaId || 'ACC-3101';

  const updated: Receivable = {
    ...existing,
    ventaNumero: input.concepto.trim() || (input.esSaldoInicial ? 'Saldo Inicial' : 'CxC Manual'),
    cliente: input.cliente.trim(),
    fechaEmision: input.fechaEmision,
    fechaVencimiento: input.fechaVencimiento,
    montoOriginalNIO: dual.montoNIO,
    saldoPendienteNIO: dual.montoNIO,
    tasaCambio: rate,
    origen: 'Manual',
    esSaldoInicial: input.esSaldoInicial,
    concepto: input.concepto.trim(),
    cuentaContrapartidaId: contraId,
    monedaOriginal: input.moneda,
    montoOriginalMoneda: dual.montoOriginal,
  };

  const entry = buildManualReceivableJournalEntry(accountingAccounts, updated, nextJournalNumber(state));

  return {
    ok: true,
    state: {
      ...state,
      receivables: state.receivables.map((r) => (r.id === cxcId ? updated : r)),
      accountingAccounts,
      journalEntries: upsertJournalForOrigin(state, entry),
      auditLog: appendAudit(
        state,
        'Cuentas por Cobrar',
        'EDITAR_CXC_MANUAL',
        updated.id,
        `Editada ${updated.id} (${updated.cliente}): C$ ${dual.montoNIO}`
      ),
      syncQueue: enqueueSync(state, 'receivables', updated),
    },
  };
}

export function deleteManualReceivable(
  state: AppState,
  cxcId: string,
  adminOverride = false
): ActionResult {
  const existing = state.receivables.find((r) => r.id === cxcId);
  if (!existing) return { ok: false, error: 'Cuenta por cobrar no encontrada.', state };
  if (existing.origen !== 'Manual' && existing.ventaId) {
    return { ok: false, error: 'Solo se pueden eliminar aquí registros creados manualmente.', state };
  }
  const hasPayments = state.receivablePayments.some((p) => p.cxcId === cxcId);
  if (hasPayments) {
    return { ok: false, error: 'Esta CxC ya tiene abonos registrados. Anula los abonos primero.', state };
  }
  const periodCheck = canWriteInPeriod(state, existing.fechaEmision, adminOverride);
  if (!periodCheck.allowed) return { ok: false, error: periodCheck.reason, state };

  return {
    ok: true,
    state: {
      ...state,
      receivables: state.receivables.filter((r) => r.id !== cxcId),
      journalEntries: removeJournalForOrigin(state, 'CxC_Manual', cxcId),
      auditLog: appendAudit(
        state,
        'Cuentas por Cobrar',
        'ELIMINAR_CXC_MANUAL',
        cxcId,
        `Eliminada ${cxcId} (${existing.cliente}) por C$ ${existing.montoOriginalNIO}`
      ),
      syncQueue: enqueueSync(state, 'receivables', { deletedId: cxcId }),
    },
  };
}

export function registerManualPayable(
  state: AppState,
  input: {
    proveedor: string;
    concepto: string;
    fechaEmision: string;
    fechaVencimiento: string;
    moneda: CurrencyCode;
    tasaCambio?: number;
    montoOriginal: number;
    esSaldoInicial: boolean;
    cuentaContrapartidaId?: string;
    adminOverride?: boolean;
  }
): ActionResult {
  const periodCheck = canWriteInPeriod(state, input.fechaEmision, input.adminOverride);
  if (!periodCheck.allowed) return { ok: false, error: periodCheck.reason, state };
  if (!input.proveedor.trim()) return { ok: false, error: 'El nombre del proveedor/acreedor es obligatorio.', state };
  if (input.montoOriginal <= 0) return { ok: false, error: 'El monto debe ser mayor a cero.', state };

  const rate = input.tasaCambio && input.tasaCambio > 0 ? input.tasaCambio : state.config.tasaCambio;
  const dual = convertCurrency(input.montoOriginal, input.moneda, rate);
  const id = generateNextDocNumber('CXP', state.payables.map((p) => p.id));
  const accountingAccounts = ensureAccountingAccounts(state);
  const contraId = input.cuentaContrapartidaId || 'ACC-3101';

  const pay: Payable = {
    id,
    compraId: '',
    compraNumero: input.concepto.trim() || (input.esSaldoInicial ? 'Saldo Inicial' : 'CxP Manual'),
    proveedor: input.proveedor.trim(),
    fechaEmision: input.fechaEmision,
    fechaVencimiento: input.fechaVencimiento,
    montoOriginalNIO: dual.montoNIO,
    saldoPendienteNIO: dual.montoNIO,
    tasaCambio: rate,
    estado: 'Pendiente',
    origen: 'Manual',
    esSaldoInicial: input.esSaldoInicial,
    concepto: input.concepto.trim(),
    cuentaContrapartidaId: contraId,
    monedaOriginal: input.moneda,
    montoOriginalMoneda: dual.montoOriginal,
  };

  const entry = buildManualPayableJournalEntry(accountingAccounts, pay, nextJournalNumber(state));

  return {
    ok: true,
    state: {
      ...state,
      payables: [pay, ...state.payables],
      accountingAccounts,
      journalEntries: upsertJournalForOrigin(state, entry),
      auditLog: appendAudit(
        state,
        'Cuentas por Pagar',
        'REGISTRAR_CXP_MANUAL',
        pay.id,
        `${pay.esSaldoInicial ? 'Saldo Inicial' : 'Manual'} ${pay.proveedor}: C$ ${dual.montoNIO}`
      ),
      syncQueue: enqueueSync(state, 'payables', pay),
    },
  };
}

export function updateManualPayable(
  state: AppState,
  cxpId: string,
  input: {
    proveedor: string;
    concepto: string;
    fechaEmision: string;
    fechaVencimiento: string;
    moneda: CurrencyCode;
    tasaCambio?: number;
    montoOriginal: number;
    esSaldoInicial: boolean;
    cuentaContrapartidaId?: string;
    adminOverride?: boolean;
  }
): ActionResult {
  const existing = state.payables.find((p) => p.id === cxpId);
  if (!existing) return { ok: false, error: 'Cuenta por pagar no encontrada.', state };
  if (existing.origen !== 'Manual' && existing.compraId) {
    return { ok: false, error: 'Solo se pueden editar aquí registros creados manualmente.', state };
  }
  const hasPayments = state.payablePayments.some((p) => p.cxpId === cxpId);
  if (hasPayments) {
    return { ok: false, error: 'Esta CxP ya tiene pagos registrados. Anula los pagos antes de editarla.', state };
  }
  const periodCheck = canWriteInPeriod(state, input.fechaEmision, input.adminOverride);
  if (!periodCheck.allowed) return { ok: false, error: periodCheck.reason, state };
  if (!input.proveedor.trim()) return { ok: false, error: 'El nombre del proveedor/acreedor es obligatorio.', state };
  if (input.montoOriginal <= 0) return { ok: false, error: 'El monto debe ser mayor a cero.', state };

  const rate = input.tasaCambio && input.tasaCambio > 0 ? input.tasaCambio : state.config.tasaCambio;
  const dual = convertCurrency(input.montoOriginal, input.moneda, rate);
  const accountingAccounts = ensureAccountingAccounts(state);
  const contraId = input.cuentaContrapartidaId || 'ACC-3101';

  const updated: Payable = {
    ...existing,
    compraNumero: input.concepto.trim() || (input.esSaldoInicial ? 'Saldo Inicial' : 'CxP Manual'),
    proveedor: input.proveedor.trim(),
    fechaEmision: input.fechaEmision,
    fechaVencimiento: input.fechaVencimiento,
    montoOriginalNIO: dual.montoNIO,
    saldoPendienteNIO: dual.montoNIO,
    tasaCambio: rate,
    origen: 'Manual',
    esSaldoInicial: input.esSaldoInicial,
    concepto: input.concepto.trim(),
    cuentaContrapartidaId: contraId,
    monedaOriginal: input.moneda,
    montoOriginalMoneda: dual.montoOriginal,
  };

  const entry = buildManualPayableJournalEntry(accountingAccounts, updated, nextJournalNumber(state));

  return {
    ok: true,
    state: {
      ...state,
      payables: state.payables.map((p) => (p.id === cxpId ? updated : p)),
      accountingAccounts,
      journalEntries: upsertJournalForOrigin(state, entry),
      auditLog: appendAudit(
        state,
        'Cuentas por Pagar',
        'EDITAR_CXP_MANUAL',
        updated.id,
        `Editada ${updated.id} (${updated.proveedor}): C$ ${dual.montoNIO}`
      ),
      syncQueue: enqueueSync(state, 'payables', updated),
    },
  };
}

export function deleteManualPayable(
  state: AppState,
  cxpId: string,
  adminOverride = false
): ActionResult {
  const existing = state.payables.find((p) => p.id === cxpId);
  if (!existing) return { ok: false, error: 'Cuenta por pagar no encontrada.', state };
  if (existing.origen !== 'Manual' && existing.compraId) {
    return { ok: false, error: 'Solo se pueden eliminar aquí registros creados manualmente.', state };
  }
  const hasPayments = state.payablePayments.some((p) => p.cxpId === cxpId);
  if (hasPayments) {
    return { ok: false, error: 'Esta CxP ya tiene pagos registrados. Anula los pagos primero.', state };
  }
  const periodCheck = canWriteInPeriod(state, existing.fechaEmision, adminOverride);
  if (!periodCheck.allowed) return { ok: false, error: periodCheck.reason, state };

  return {
    ok: true,
    state: {
      ...state,
      payables: state.payables.filter((p) => p.id !== cxpId),
      journalEntries: removeJournalForOrigin(state, 'CxP_Manual', cxpId),
      auditLog: appendAudit(
        state,
        'Cuentas por Pagar',
        'ELIMINAR_CXP_MANUAL',
        cxpId,
        `Eliminada ${cxpId} (${existing.proveedor}) por C$ ${existing.montoOriginalNIO}`
      ),
      syncQueue: enqueueSync(state, 'payables', { deletedId: cxpId }),
    },
  };
}



