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

export function formatRupiah(amount: string | number): string {
  const num = Number(toDecimal(amount).toFixed(0));
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(num) ? num : 0);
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
