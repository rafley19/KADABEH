import Decimal from 'decimal.js';

Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP });

export function toDecimal(value: string | number | Decimal): Decimal {
  return new Decimal(value || 0);
}

export function addMoney(
  a: string | number | Decimal,
  b: string | number | Decimal
): string {
  return toDecimal(a).plus(toDecimal(b)).toFixed(2);
}

export function subMoney(
  a: string | number | Decimal,
  b: string | number | Decimal
): string {
  return toDecimal(a).minus(toDecimal(b)).toFixed(2);
}

export function mulMoney(
  qty: string | number | Decimal,
  unitPrice: string | number | Decimal
): string {
  return toDecimal(qty).times(toDecimal(unitPrice)).toFixed(2);
}

export function isEggProduct(params: {
  categoryName?: string | null;
  productName?: string | null;
}): boolean {
  const cat = (params.categoryName || '').toLowerCase();
  const prod = (params.productName || '').toLowerCase();
  return cat.includes('telur') || prod.includes('telur');
}

/**
 * Computes line pricing including configurable retail markup (+N% rounded up to whole thousands)
 * when buying fractional quantities under 1 unit (e.g. < 1 kg or < 1 default unit: 0.5 kg, 0.25 kg)
 * across all product categories (Ayam, Telur, Daging, Olahan, etc.).
 * Purchases >= 1 or integer units (e.g. butir, ekor, tray) use the exact configured unit price.
 */
export function computeOrderLinePricing(params: {
  qtyInput: string | number | Decimal;
  unitPriceIdr: string | number | Decimal;
  unitCode: string;
  isDefaultSaleUnit?: boolean;
  markupPercent?: number;
  categoryName?: string | null;
  productName?: string | null;
}): {
  lineSubtotal: Decimal;
  effectiveUnitPrice: Decimal;
  isRetailMarkupApplied: boolean;
} {
  const rawQtyStr =
    params.qtyInput instanceof Decimal
      ? params.qtyInput.toString()
      : String(params.qtyInput ?? '').replace(',', '.').trim();
  const safeQtyStr = /^\d+(\.\d+)?$/.test(rawQtyStr)
    ? rawQtyStr
    : Number.isFinite(Number(rawQtyStr)) && Number(rawQtyStr) >= 0
      ? String(Number(rawQtyStr))
      : '0';
  const qty = toDecimal(safeQtyStr);
  const basePrice = toDecimal(params.unitPriceIdr);
  const pct =
    params.markupPercent !== undefined && Number.isFinite(params.markupPercent)
      ? Math.max(0, Math.min(100, params.markupPercent))
      : 10;

  const isFractionalTargetUnit =
    (params.unitCode.trim().toLowerCase() === 'kg' ||
      Boolean(params.isDefaultSaleUnit)) &&
    qty.gt(0) &&
    qty.lt(1);

  if (isFractionalTargetUnit && pct > 0 && basePrice.gt(0)) {
    const markupMultiplier = new Decimal(1).plus(new Decimal(pct).div(100));
    const rawSubtotal = qty.times(basePrice).times(markupMultiplier);
    const roundedSubtotal = rawSubtotal.div(1000).ceil().times(1000);
    const effectiveUnitPrice = roundedSubtotal
      .div(qty)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    return {
      lineSubtotal: roundedSubtotal.toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
      effectiveUnitPrice,
      isRetailMarkupApplied: true,
    };
  }

  const lineSubtotal = qty
    .times(basePrice)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  return {
    lineSubtotal,
    effectiveUnitPrice: basePrice,
    isRetailMarkupApplied: false,
  };
}

export function formatRupiah(amount: string | number): string {
  const num = Number(toDecimal(amount).toFixed(0));
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(num) ? num : 0);
}

/** Format digit string with Indonesian dot thousand separators (e.g. "100000" -> "100.000"). */
export function formatThousandsId(
  raw: string | number | null | undefined
): string {
  const digits = String(raw ?? '').replace(/[^\d]/g, '');
  if (!digits) return '';
  const normalized = digits.replace(/^0+(?=\d)/, '');
  return normalized.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Extract clean numeric digit string from dot-formatted nominal text (e.g. "100.000" -> "100000"). */
export function parseThousandsDigits(
  formatted: string | null | undefined
): string {
  const digits = String(formatted ?? '').replace(/[^\d]/g, '');
  if (!digits) return '';
  return digits.replace(/^0+(?=\d)/, '');
}

export function formatWibDateTime(dateInput: Date | string | null | undefined): string {
  if (!dateInput) return '-';
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return '-';
  return (
    new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d) + ' WIB'
  );
}

export function formatWibTime(dateInput: Date | string | null | undefined): string {
  if (!dateInput) return '-';
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return '-';
  return (
    new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d) + ' WIB'
  );
}
