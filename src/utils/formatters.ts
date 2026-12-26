import type { CurrencyCode, DualCurrencyAmount, Product, StockStatus } from '../types/domain';

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function convertCurrency(
  monto: number,
  monedaOrigen: CurrencyCode,
  tasaCambio: number
): DualCurrencyAmount {
  const safeRate = tasaCambio > 0 ? tasaCambio : 36.62;
  const cleanAmount = round2(monto);
  if (monedaOrigen === 'NIO') {
    return {
      monedaOriginal: 'NIO',
      montoOriginal: cleanAmount,
      tasaCambio: safeRate,
      montoNIO: cleanAmount,
      montoUSD: round2(cleanAmount / safeRate),
    };
  }
  return {
    monedaOriginal: 'USD',
    montoOriginal: cleanAmount,
    tasaCambio: safeRate,
    montoNIO: round2(cleanAmount * safeRate),
    montoUSD: cleanAmount,
  };
}

export function formatMoney(
  amountNIO: number,
  currency: CurrencyCode,
  tasaCambio: number
): string {
  const value = currency === 'NIO' ? amountNIO : round2(amountNIO / (tasaCambio > 0 ? tasaCambio : 36.62));
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
  return currency === 'NIO' ? `C$ ${formatted}` : `$ ${formatted}`;
}

export function formatDualMoney(amountNIO: number, tasaCambio: number): string {
  return `${formatMoney(amountNIO, 'NIO', tasaCambio)} (${formatMoney(amountNIO, 'USD', tasaCambio)})`;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(value);
}

/**
 * Formats an ISO date string or YYYY-MM-DD into DD/MM/YYYY
 */
export function formatDateNI(isoOrDate: string): string {
  if (!isoOrDate) return '—';
  const datePart = isoOrDate.slice(0, 10);
  const parts = datePart.split('-');
  if (parts.length !== 3) return isoOrDate;
  const [y, m, d] = parts;
  return `${d}/${m}/${y}`;
}

export function formatDateTimeNI(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  const hours = String(d.getHours()).padStart(2, '0');
  const mins = String(d.getMinutes()).padStart(2, '0');
  return `${day}/${month}/${year} ${hours}:${mins}`;
}

export function getPeriodKey(isoDate: string): string {
  return isoDate.slice(0, 7); // YYYY-MM
}

export function getStockStatus(product: Pick<Product, 'stockActual' | 'stockMinimo'>): StockStatus {
  if (product.stockActual <= 0) return 'Agotado';
  if (product.stockActual <= product.stockMinimo) return 'Bajo';
  return 'Normal';
}

export function getAvailableStock(product: Pick<Product, 'stockActual' | 'stockReservado'>): number {
  return Math.max(0, product.stockActual - (product.stockReservado || 0));
}

export function generateId(prefix: string): string {
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  const ts = Date.now().toString(36).slice(-4).toUpperCase();
  return `${prefix}-${ts}${rand}`;
}

export function generateNextDocNumber(prefix: string, existingNumbers: string[]): string {
  let max = 0;
  for (const num of existingNumbers) {
    const match = num.match(/(\d+)$/);
    if (match) {
      const val = parseInt(match[1], 10);
      if (val > max) max = val;
    }
  }
  return `${prefix}-${String(max + 1).padStart(4, '0')}`;
}
