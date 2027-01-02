export type CurrencyCode = 'NIO' | 'USD';

export type UserRole = 'Administrador' | 'Operador' | 'Solo lectura';

export type StockStatus = 'Normal' | 'Bajo' | 'Agotado';

export type OrderStatus =
  | 'Borrador'
  | 'Confirmado'
  | 'En preparación'
  | 'Listo/Entregado'
  | 'Cancelado';

export type PaymentMethod = 'Efectivo' | 'Transferencia' | 'Crédito';

export type MovementType =
  | 'ENTRADA_COMPRA'
  | 'SALIDA_VENTA'
  | 'AJUSTE_POSITIVO'
  | 'AJUSTE_NEGATIVO'
  | 'DEVOLUCION_VENTA'
  | 'DEVOLUCION_COMPRA'
  | 'RESERVA_PEDIDO'
  | 'LIBERACION_RESERVA';

export type CashFlowType = 'INGRESO' | 'EGRESO' | 'TRANSFERENCIA';

export type CashFlowNature =
  | 'INGRESO_OPERATIVO' // Ventas contado, abonos CxC
  | 'INGRESO_EXTRAORDINARIO' // Aportes capital, intereses, sobrantes, otros
  | 'COSTO_COMPRAS' // Compras contado, pagos CxP
  | 'GASTO_OPERATIVO' // Energía, transporte, alquiler, suministros, salarios, impuestos
  | 'TRANSFERENCIA_INTERNA'; // Movimiento entre cuentas/fondos (no afecta utilidad)

export interface DualCurrencyAmount {
  monedaOriginal: CurrencyCode;
  montoOriginal: number;
  tasaCambio: number;
  montoNIO: number;
  montoUSD: number;
}

export interface BusinessLine {
  id: string; // e.g. LN-001
  nombre: string;
  color: string;
  cuentaInventarioId?: string;
  activo: boolean;
  creadoEn: string;
}

export interface Category {
  id: string; // ID_Categoria e.g. CAT-001
  nombre: string;
  prefijoSku: string; // e.g. PALA, PALC, TOPP
  descripcion: string;
  categoriaPadreId?: string | null;
  lineaNegocioId?: string;
  color: string; // hex color for subtle badge/accent
  stockMinimoDefault: number;
  permitirVentaSinStock: boolean;
  estado: 'Activa' | 'Inactiva';
  creadoEn: string;
  cuentaIngresoId?: string;
  cuentaCostoId?: string;
  cuentaInventarioId?: string;
  cuentaGastoId?: string;
}

export interface Product {
  id: string;
  sku: string;
  nombre: string;
  categoriaId: string;
  subcategoriaId?: string | null;
  unidad: string; // Unidad, Caja, Bolsa, Litro, Kg
  costoUnitarioNIO: number;
  precioVentaNIO: number;
  stockActual: number;
  stockReservado: number;
  stockMinimo: number;
  activo: boolean;
  imagenUrl?: string;
  creadoEn: string;
}

export interface InventoryMovement {
  id: string;
  fecha: string; // ISO string
  productoId: string;
  productoNombre: string;
  categoriaId: string;
  tipo: MovementType;
  cantidad: number; // positive or negative delta
  stockAnterior: number;
  stockNuevo: number;
  costoUnitarioNIO: number;
  referenciaTipo: 'Compra' | 'Venta' | 'Pedido' | 'Ajuste' | 'Devolucion';
  referenciaId: string;
  usuario: string;
  notas?: string;
}

export const DEFAULT_ACCOUNT_TYPES = [
  'Caja',
  'Banco',
  'Digital',
  'Tarjeta de Crédito',
];

export function isCreditCardAccountType(tipo?: string): boolean {
  return Boolean(tipo && tipo.toLowerCase().includes('tarjeta'));
}

export interface AccountFund {
  id: string;
  nombre: string; // Caja Principal C$, Banco Lafise $, Billetera Móvil, Tarjeta BAC
  tipo: string;
  moneda: CurrencyCode;
  saldoActual: number; // in account's native currency
  activo: boolean;
}

export interface PurchaseLine {
  id: string;
  productoId: string;
  productoNombre: string;
  categoriaId: string;
  cantidad: number;
  costoRegistradoUnitarioNIO?: number;
  costoRegistradoSubtotalNIO?: number;
  otrosCostosNIO?: number;
  costoUnitarioNIO: number;
  subtotalNIO: number;
}

export interface Purchase {
  id: string;
  numero: string; // CMP-0001
  fecha: string;
  proveedor: string;
  metodoPago: PaymentMethod;
  cuentaId?: string; // required if contado
  moneda: CurrencyCode;
  tasaCambio: number;
  gastosAdicionalesNIO?: number;
  totalNIO: number;
  totalUSD: number;
  estadoPago: 'Pagada' | 'Pendiente' | 'Parcial';
  lineas: PurchaseLine[];
  soporteUrl?: string;
  notas?: string;
  usuario: string;
}

export interface OrderLine {
  id: string;
  productoId: string;
  productoNombre: string;
  categoriaId: string;
  cantidad: number;
  precioUnitarioNIO: number;
  subtotalNIO: number;
}

export interface Order {
  id: string;
  numero: string; // PED-0001
  fecha: string;
  fechaEntrega?: string;
  cliente: string;
  telefono?: string;
  estado: OrderStatus;
  reservarStock: boolean;
  descuentoNIO: number;
  totalNIO: number;
  totalUSD: number;
  tasaCambio: number;
  lineas: OrderLine[];
  ventaIdGenerada?: string;
  notas?: string;
  usuario: string;
}

export interface SaleLine {
  id: string;
  productoId: string;
  productoNombre: string;
  categoriaId: string;
  cantidad: number;
  costoUnitarioNIO: number;
  precioUnitarioNIO: number;
  subtotalNIO: number;
}

export interface Sale {
  id: string;
  numero: string; // VTA-0001
  fecha: string;
  cliente: string;
  metodoPago: PaymentMethod;
  cuentaId?: string; // required if Efectivo or Transferencia
  moneda: CurrencyCode;
  tasaCambio: number;
  subtotalNIO: number;
  descuentoNIO: number;
  deliveryNIO?: number;
  deliveryDireccion?: string;
  deliveryCuentaId?: string;
  totalNIO: number;
  totalUSD: number;
  costoTotalNIO: number;
  estadoPago: 'Pagada' | 'Pendiente' | 'Parcial';
  pedidoOrigenId?: string;
  lineas: SaleLine[];
  notas?: string;
  usuario: string;
}

export interface Receivable {
  id: string; // CXC-0001
  ventaId: string;
  ventaNumero: string;
  cliente: string;
  fechaEmision: string;
  fechaVencimiento: string;
  montoOriginalNIO: number;
  saldoPendienteNIO: number;
  tasaCambio: number;
  estado: 'Pendiente' | 'Parcial' | 'Pagada' | 'Vencida';
  origen?: 'Venta' | 'Manual';
  esSaldoInicial?: boolean;
  concepto?: string;
  cuentaContrapartidaId?: string;
  monedaOriginal?: CurrencyCode;
  montoOriginalMoneda?: number;
}

export interface ReceivablePayment {
  id: string;
  cxcId: string;
  fecha: string;
  cuentaId: string;
  moneda: CurrencyCode;
  montoOriginal: number;
  tasaCambio: number;
  montoNIO: number;
  montoUSD: number;
  referencia?: string;
  usuario: string;
}

export interface Payable {
  id: string; // CXP-0001
  compraId: string;
  compraNumero: string;
  proveedor: string;
  fechaEmision: string;
  fechaVencimiento: string;
  montoOriginalNIO: number;
  saldoPendienteNIO: number;
  tasaCambio: number;
  estado: 'Pendiente' | 'Parcial' | 'Pagada' | 'Vencida';
  origen?: 'Compra' | 'Manual';
  esSaldoInicial?: boolean;
  concepto?: string;
  cuentaContrapartidaId?: string;
  monedaOriginal?: CurrencyCode;
  montoOriginalMoneda?: number;
}

export interface PayablePayment {
  id: string;
  cxpId: string;
  fecha: string;
  cuentaId: string;
  moneda: CurrencyCode;
  montoOriginal: number;
  tasaCambio: number;
  montoNIO: number;
  montoUSD: number;
  referencia?: string;
  usuario: string;
}

export interface CashFlowLineSplit {
  categoriaId: string;
  rubro?: string;
  montoOriginal: number;
}

export interface CashFlowEntry {
  id: string;
  fecha: string;
  tipo: CashFlowType;
  naturaleza: CashFlowNature;
  rubro: string; // e.g. 'Energía/Congeladores', 'Transporte/Ruta', 'Ventas Contado', etc.
  descripcion: string;
  cuentaOrigenId?: string;
  cuentaDestinoId?: string;
  monedaOriginal: CurrencyCode;
  montoOriginal: number;
  tasaCambio: number;
  montoNIO: number;
  montoUSD: number;
  diferencialCambiarioNIO?: number;
  comprobante?: string;
  recurrencia?: 'Ninguna' | 'Semanal' | 'Quincenal' | 'Mensual';
  referenciaTipo?: 'Venta' | 'Compra' | 'Pago_CxC' | 'Pago_CxP' | 'Manual' | 'Transferencia';
  referenciaId?: string;
  categoriaId?: string;
  distribucionLineas?: CashFlowLineSplit[];
  proveedor?: string;
  soporteUrl?: string;
  usuario: string;
}

export interface MonthlyClose {
  id: string;
  periodo: string; // YYYY-MM
  cerradoEn: string;
  cerradoPor: string;
  ingresosOperativosNIO: number;
  ingresosExtraordinariosNIO: number;
  costoComprasNIO: number;
  gastosOperativosNIO: number;
  utilidadNetaNIO: number;
  bloqueado: boolean;
  notas?: string;
}

export interface AuditLogEntry {
  id: string;
  fecha: string;
  usuario: string;
  rol: UserRole;
  modulo: string;
  accion: string;
  entidadId: string;
  detalle: string;
}

export interface TeamMember {
  email: string;
  rol: UserRole;
}

export interface BusinessConfig {
  nombreNegocio: string;
  presetActivo: string;
  tasaCambio: number; // 1 USD = X NIO (e.g., 36.6243)
  monedaBaseReportes: CurrencyCode;
  usuarioActual: string;
  rolActual: UserRole;
  appsScriptUrl: string;
  modoDemo: boolean;
  rubrosGasto: string[];
  rubrosIngreso: string[];
  rubroAccountMap?: Record<string, string>;
  tiposCuenta?: string[];
  equipoAutorizado?: TeamMember[];
  ultimaSincronizacion?: string;
}

export interface SyncQueueItem {
  id: string;
  timestamp: string;
  action: 'UPSERT_ALL' | 'APPEND_EVENT';
  entity: string;
  payload: unknown;
  retries: number;
}

export interface Contact {
  id: string;
  tipo: 'Cliente' | 'Proveedor' | 'Ambos';
  nombre: string;
  identificacion?: string;
  telefono?: string;
  correo?: string;
  direccion?: string;
  notas?: string;
  activo: boolean;
  creadoEn: string;
}

export type AccountingAccountType =
  | 'Activo'
  | 'Pasivo'
  | 'Patrimonio'
  | 'Ingreso'
  | 'Costo'
  | 'Gasto';

export interface AccountingAccount {
  id: string;
  codigo: string;
  nombre: string;
  tipo: AccountingAccountType;
  naturaleza: 'Deudora' | 'Acreedora';
  sistema?: boolean;
  activo: boolean;
}

export interface JournalLine {
  id: string;
  cuentaContableId: string;
  cuentaCodigo: string;
  cuentaNombre: string;
  debeNIO: number;
  haberNIO: number;
  nota?: string;
  categoriaId?: string;
}

export type JournalOriginType =
  | 'Venta'
  | 'Compra'
  | 'Pago_CxC'
  | 'Pago_CxP'
  | 'CxC_Manual'
  | 'CxP_Manual'
  | 'CashFlow'
  | 'Ajuste_Inventario'
  | 'Manual';

export interface JournalEntry {
  id: string;
  numero: string; // AST-0001
  fecha: string;
  descripcion: string;
  origenTipo: JournalOriginType;
  origenId?: string;
  tasaCambio: number;
  totalDebeNIO: number;
  totalHaberNIO: number;
  lineas: JournalLine[];
  usuario: string;
}

export interface AppState {
  config: BusinessConfig;
  businessLines?: BusinessLine[];
  categories: Category[];
  products: Product[];
  contacts?: Contact[];
  movements: InventoryMovement[];
  accounts: AccountFund[];
  purchases: Purchase[];
  orders: Order[];
  sales: Sale[];
  receivables: Receivable[];
  receivablePayments: ReceivablePayment[];
  payables: Payable[];
  payablePayments: PayablePayment[];
  cashFlow: CashFlowEntry[];
  monthlyCloses: MonthlyClose[];
  auditLog: AuditLogEntry[];
  syncQueue: SyncQueueItem[];
  accountingAccounts?: AccountingAccount[];
  journalEntries?: JournalEntry[];
}
