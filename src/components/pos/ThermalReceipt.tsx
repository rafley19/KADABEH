'use client';

import * as React from 'react';
import { Printer, X } from 'lucide-react';
import { formatRupiah, formatWibDateTime } from '@/lib/money';
import type { ReceiptSnapshotData } from '@/server/services/order.service';
import { Button } from '@/components/ui/button';

function getSampleOrderNumber(): string {
  try {
    const yy = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
    })
      .format(new Date())
      .slice(-2);
    return `KAB${yy}0001A`;
  } catch {
    return 'KAB270001A';
  }
}

export const DUMMY_RECEIPT_PREVIEW: ReceiptSnapshotData = {
  orderId: 'dummy-preview',
  orderNumber: getSampleOrderNumber(),
  orderStatus: 'completed',
  paymentStatus: 'paid',
  createdAt: new Date().toISOString(),
  completedAt: new Date().toISOString(),
  branchName: 'Cabang Utama',
  branchAddress: 'Jl. Contoh No. 123, Jakarta',
  branchPhone: '081234567890',
  picName: 'Kasir 1',
  sessionNumber: 'SES-CBG01-PREVIEW',
  store: {
    businessName: 'KANDANG AYAM BABEH',
    logoUrl: '',
    showLogo: false,
    address: 'Jl. Contoh No. 123, Jakarta',
    phone: '081234567890',
    footerMessage:
      'Terima kasih telah berbelanja. Simpan struk ini sebagai bukti transaksi.',
    paperWidthMm: '58',
  },
  items: [
    {
      id: 'd1',
      productName: 'Ayam Broiler Utuh',
      sku: 'AYM-001',
      unitCode: 'kg',
      qtyInput: '1.5',
      unitPriceIdr: '38000.00',
      lineSubtotalIdr: '57000.00',
    },
    {
      id: 'd2',
      productName: 'Telur Ayam Negeri',
      sku: 'TLR-001',
      unitCode: 'kg',
      qtyInput: '1',
      unitPriceIdr: '28000.00',
      lineSubtotalIdr: '28000.00',
    },
  ],
  subtotalIdr: '85000.00',
  discountCode: '',
  discountAmountIdr: '0.00',
  totalIdr: '85000.00',
  payment: {
    method: 'cash',
    amountDueIdr: '85000.00',
    amountReceivedIdr: '100000.00',
    changeIdr: '15000.00',
    status: 'paid',
    proofUrl: '',
  },
  notes: '',
};

function formatQtyClean(val: string): string {
  const n = Number(val);
  if (!Number.isFinite(n)) return val;
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
}

function methodLabel(method: 'cash' | 'bank_transfer' | 'qris'): string {
  if (method === 'bank_transfer') return 'Transfer Bank';
  if (method === 'qris') return 'QRIS';
  return 'Tunai';
}

export function ThermalReceiptPaper({
  receipt,
  paperWidth = '58',
  isReprint = false,
  printable = false,
}: {
  receipt: ReceiptSnapshotData;
  paperWidth?: '58' | '80';
  isReprint?: boolean;
  printable?: boolean;
}) {
  const widthClass = paperWidth === '80' ? 'w-[302px]' : 'w-[228px]';
  const textBase = paperWidth === '80' ? 'text-[12px]' : 'text-[11px]';

  return (
    <div
      className={`${
        printable ? 'thermal-print-area' : ''
      } ${widthClass} mx-auto bg-white text-[#111111] border border-[#EAEAE8] rounded-2xl p-4 font-mono ${textBase} leading-snug shadow-[0_2px_10px_rgba(17,17,17,0.04)]`}
    >
      {/* Store Header */}
      <div className="text-center pb-2.5 border-b border-dashed border-[#D4D4D0]">
        {receipt.store.showLogo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={receipt.store.logoUrl || '/logo-kandang-babeh.png'}
            alt={receipt.store.businessName}
            className="mx-auto mb-1.5 h-10 w-auto object-contain grayscale"
          />
        )}
        <p className="font-bold text-sm tracking-wide uppercase">
          {receipt.store.businessName}
        </p>
        {receipt.store.address && (
          <p className="text-[10px] text-[#555552] mt-0.5">
            {receipt.store.address}
          </p>
        )}
        {receipt.store.phone && (
          <p className="text-[10px] text-[#555552] tabular-nums">
            Telp: {receipt.store.phone}
          </p>
        )}
        {isReprint && (
          <p className="mt-1 inline-block border border-[#111111] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider">
            CETAK ULANG
          </p>
        )}
      </div>

      {/* Meta */}
      <div className="py-2 space-y-0.5 border-b border-dashed border-[#D4D4D0] text-[10px] tabular-nums">
        <div className="flex justify-between gap-2">
          <span>No. Struk</span>
          <span className="font-bold">#{receipt.orderNumber}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>Waktu</span>
          <span>{formatWibDateTime(receipt.createdAt)}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>Kasir / PIC</span>
          <span className="truncate">{receipt.picName}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>Cabang</span>
          <span className="truncate">{receipt.branchName}</span>
        </div>
      </div>

      {/* Items */}
      <div className="py-2.5 space-y-2 border-b border-dashed border-[#D4D4D0]">
        {receipt.items.map((item) => {
          const hideMarkupUnitPrice =
            Number(item.qtyInput) > 0 && Number(item.qtyInput) < 1;
          const itemDiscountAmt = Number(item.discountAmountIdr || 0);

          return (
            <div key={item.id} className="space-y-0.5">
              <p className="font-semibold leading-tight">{item.productName}</p>
              <div className="flex justify-between gap-2 text-[10px] tabular-nums text-[#444441]">
                <span>
                  {formatQtyClean(item.qtyInput)} {item.unitCode}
                  {!hideMarkupUnitPrice &&
                    ` × ${formatRupiah(item.unitPriceIdr)}`}
                </span>
                <span className="font-semibold text-[#111111]">
                  {formatRupiah(item.lineSubtotalIdr)}
                </span>
              </div>
              {itemDiscountAmt > 0 && (
                <div className="flex justify-between gap-2 text-[9px] tabular-nums text-[#166534]">
                  <span>
                    Diskon item
                    {item.discountCode ? ` (${item.discountCode})` : ''}
                  </span>
                  <span>-{formatRupiah(itemDiscountAmt)}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Totals */}
      <div className="py-2.5 space-y-1 border-b border-dashed border-[#D4D4D0] tabular-nums">
        <div className="flex justify-between">
          <span>Subtotal</span>
          <span>{formatRupiah(receipt.subtotalIdr)}</span>
        </div>
        {Number(receipt.discountAmountIdr) > 0 && (
          <div className="flex justify-between text-[#166534]">
            <span>
              Diskon{receipt.discountCode ? ` (${receipt.discountCode})` : ''}
            </span>
            <span>-{formatRupiah(receipt.discountAmountIdr)}</span>
          </div>
        )}
        <div className="flex justify-between text-xs font-bold pt-1 border-t border-[#EAEAE8]">
          <span>TOTAL</span>
          <span>{formatRupiah(receipt.totalIdr)}</span>
        </div>
      </div>

      {/* Payment */}
      <div className="py-2 space-y-0.5 border-b border-dashed border-[#D4D4D0] text-[10px] tabular-nums">
        <div className="flex justify-between">
          <span>Metode</span>
          <span className="font-semibold">
            {methodLabel(receipt.payment.method)}
          </span>
        </div>
        <div className="flex justify-between">
          <span>Bayar</span>
          <span>{formatRupiah(receipt.payment.amountReceivedIdr)}</span>
        </div>
        {receipt.payment.method === 'cash' && (
          <div className="flex justify-between font-semibold">
            <span>Kembalian</span>
            <span>{formatRupiah(receipt.payment.changeIdr)}</span>
          </div>
        )}
      </div>

      {/* Notes */}
      {receipt.notes && receipt.notes.trim() !== '' && (
        <div className="py-2 border-b border-dashed border-[#D4D4D0] text-[10px]">
          <span className="text-[#555552]">Catatan: </span>
          <span className="font-medium text-[#111111] break-words">
            {receipt.notes.trim()}
          </span>
        </div>
      )}

      {/* Footer */}
      <div className="pt-2.5 text-center text-[10px] text-[#555552] space-y-1">
        <p>{receipt.store.footerMessage}</p>
      </div>
    </div>
  );
}

export function ReceiptPrintModal({
  receipt,
  isReprint = false,
  onClose,
  onFinish,
}: {
  receipt: ReceiptSnapshotData;
  isReprint?: boolean;
  onClose: () => void;
  onFinish?: () => void;
}) {
  const [paperWidth, setPaperWidth] = React.useState<'58' | '80'>(
    receipt.store.paperWidthMm === '80' ? '80' : '58'
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-[#111111]/40 backdrop-blur-[1px] no-print"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-md max-h-[92vh] overflow-y-auto rounded-3xl border border-[#EAEAE8] bg-[#F5F5F4] p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between gap-2 no-print">
          <div>
            <h2 className="text-base font-semibold text-[#111111]">
              {isReprint ? 'Cetak Ulang Struk' : 'Transaksi Berhasil'}
            </h2>
            <p className="text-xs text-[#6B6B68]">
              Pilih ukuran kertas thermal 58mm atau 80mm.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#EAEAE8] bg-white text-[#111111]"
            aria-label="Tutup struk"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Paper width selector */}
        <div className="flex items-center justify-center gap-2 no-print">
          {(['58', '80'] as const).map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setPaperWidth(w)}
              className={`rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
                paperWidth === w
                  ? 'bg-[#111111] text-white'
                  : 'bg-white text-[#6B6B68] border border-[#EAEAE8] hover:text-[#111111]'
              }`}
            >
              Thermal {w} mm
            </button>
          ))}
        </div>

        <ThermalReceiptPaper
          receipt={receipt}
          paperWidth={paperWidth}
          isReprint={isReprint}
          printable
        />

        <div className="flex items-center gap-2 pt-1 no-print">
          <Button
            type="button"
            variant="outline"
            className="flex-1"
            onClick={onFinish ?? onClose}
          >
            Selesai
          </Button>
          <Button
            type="button"
            className="flex-1"
            onClick={() => window.print()}
          >
            <Printer className="h-4 w-4" />
            Cetak Struk ({paperWidth}mm)
          </Button>
        </div>
      </div>
    </div>
  );
}
