'use client';

import * as React from 'react';
import {
  AlertCircle,
  Check,
  Loader2,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/utils/api-client';
import { computeOrderLinePricing, formatRupiah } from '@/lib/money';
import type { CashierProductView } from '@/server/services/catalog.service';
import type { ReceiptSnapshotData } from '@/server/services/order.service';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface ReviseLine {
  productId: string;
  unitId: string;
  qtyInput: string;
}

const REASON_CATEGORIES = [
  'Salah Timbangan / Jumlah',
  'Salah Input Produk',
  'Pelanggan Ubah Pesanan',
  'Salah Metode Pembayaran',
  'Lainnya',
];

export function ReviseOrderModal({
  sourceOrderId,
  sourceOrderNumber,
  onClose,
  onSuccess,
}: {
  sourceOrderId: string;
  sourceOrderNumber: string;
  onClose: () => void;
  onSuccess: (result: {
    receipt: ReceiptSnapshotData;
    paymentDeltaIdr: string;
    adjustmentType: 'refund' | 'additional_payment' | 'no_change';
  }) => void;
}) {
  const [products, setProducts] = React.useState<CashierProductView[]>([]);
  const [retailMarkupPercent, setRetailMarkupPercent] = React.useState<number>(10);
  const [loading, setLoading] = React.useState(true);
  const [lines, setLines] = React.useState<ReviseLine[]>([]);
  const [reasonCategory, setReasonCategory] = React.useState(REASON_CATEGORIES[0]);
  const [description, setDescription] = React.useState('');
  const [paymentMethod, setPaymentMethod] = React.useState<
    'cash' | 'qris' | 'bank_transfer'
  >('cash');
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const [catalogRes, receiptRes] = await Promise.all([
          apiFetch<{
            products: CashierProductView[];
            retailMarkupPercent?: number;
          }>('/api/internal/cashier/products'),
          apiFetch<ReceiptSnapshotData>(
            `/api/internal/orders/${sourceOrderId}/receipt`
          ),
        ]);
        if (!active) return;
        const prods = catalogRes.products || [];
        setProducts(prods);
        if (typeof catalogRes.retailMarkupPercent === 'number') {
          setRetailMarkupPercent(catalogRes.retailMarkupPercent);
        }
        setPaymentMethod(receiptRes.payment.method);

        const initialLines: ReviseLine[] = [];
        for (const item of receiptRes.items) {
          const matchedProd = prods.find((p) => p.sku === item.sku);
          if (matchedProd) {
            const matchedOpt =
              matchedProd.saleOptions.find(
                (o) => o.unitCode === item.unitCode
              ) ?? matchedProd.saleOptions[0];
            if (matchedOpt) {
              initialLines.push({
                productId: matchedProd.id,
                unitId: matchedOpt.unitId,
                qtyInput: String(Number(item.qtyInput)),
              });
            }
          }
        }
        if (initialLines.length === 0 && prods[0]?.saleOptions[0]) {
          initialLines.push({
            productId: prods[0].id,
            unitId: prods[0].saleOptions[0].unitId,
            qtyInput: '1',
          });
        }
        setLines(initialLines);
      } catch (err) {
        if (!active) return;
        setErrorMsg(
          err instanceof ApiClientError
            ? err.message
            : 'Gagal memuat detail transaksi untuk revisi.'
        );
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [sourceOrderId]);

  const addLine = () => {
    const first = products[0];
    if (!first || !first.saleOptions[0]) return;
    setLines((prev) => [
      ...prev,
      {
        productId: first.id,
        unitId: first.saleOptions[0].unitId,
        qtyInput: '1',
      },
    ]);
  };

  const updateLine = (idx: number, patch: Partial<ReviseLine>) => {
    setLines((prev) =>
      prev.map((l, i) => (i === idx ? { ...l, ...patch } : l))
    );
  };

  const removeLine = (idx: number) => {
    setLines((prev) => prev.filter((_, i) => i !== idx));
  };

  const estimatedTotal = React.useMemo(() => {
    return lines.reduce((sum, l) => {
      const p = products.find((x) => x.id === l.productId);
      const opt = p?.saleOptions.find((o) => o.unitId === l.unitId);
      const qtyNum = Number((l.qtyInput || '0').replace(',', '.'));
      if (!Number.isFinite(qtyNum) || qtyNum <= 0 || !opt) return sum;
      const { lineSubtotal } = computeOrderLinePricing({
        qtyInput: qtyNum,
        unitPriceIdr: opt.salePriceIdr || '0',
        unitCode: opt.unitCode,
        isDefaultSaleUnit: opt.isDefaultSaleUnit,
        markupPercent: retailMarkupPercent,
        categoryName: p?.categoryName,
        productName: p?.name,
      });
      return sum + Number(lineSubtotal.toFixed(2));
    }, 0);
  }, [lines, products, retailMarkupPercent]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);
    if (lines.length === 0) {
      setErrorMsg('Minimal harus ada 1 item produk pada revisi.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{
        receipt: ReceiptSnapshotData;
        revisionNumber: number;
        paymentDeltaIdr: string;
        adjustmentType: 'refund' | 'additional_payment' | 'no_change';
      }>(`/api/internal/orders/${sourceOrderId}/revise`, {
        method: 'POST',
        body: JSON.stringify({
          reasonCategory,
          description: description.trim(),
          items: lines.map((l) => ({
            productId: l.productId,
            unitId: l.unitId,
            qtyInput: l.qtyInput.replace(',', '.'),
          })),
          paymentMethod,
        }),
      });
      onSuccess(res);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menyimpan transaksi revisi.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-[#111111]/40 backdrop-blur-[1px]"
        onClick={() => !submitting && onClose()}
      />
      <div className="relative z-10 w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-3xl border border-[#EAEAE8] bg-white p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-lg font-semibold text-[#111111]">
              Laporkan &amp; Buat Revisi Transaksi #{sourceOrderNumber}
            </h2>
            <p className="text-xs text-[#6B6B68] mt-0.5">
              Transaksi lama ditandai superseded; hanya transaksi revisi baru
              yang dihitung dalam omzet, stok (delta), dan selisih refund/tambah
              bayar.
            </p>
          </div>
          <button
            type="button"
            onClick={() => !submitting && onClose()}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#EAEAE8]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#6B6B68]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Memuat item transaksi...
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                  Kategori Kesalahan
                </label>
                <select
                  value={reasonCategory}
                  onChange={(e) => setReasonCategory(e.target.value)}
                  disabled={submitting}
                  className="h-11 w-full rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-3.5 text-sm text-[#111111]"
                >
                  {REASON_CATEGORIES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                  Metode Pembayaran Akhir
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) =>
                    setPaymentMethod(
                      e.target.value as 'cash' | 'qris' | 'bank_transfer'
                    )
                  }
                  disabled={submitting}
                  className="h-11 w-full rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-3.5 text-sm text-[#111111]"
                >
                  <option value="cash">Tunai</option>
                  <option value="qris">QRIS</option>
                  <option value="bank_transfer">Transfer Bank</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                Keterangan Revisi *
              </label>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Contoh: Timbangan aktual 1.2 kg bukan 1.5 kg"
                required
                disabled={submitting}
              />
            </div>

            {/* Revised Item Lines */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[#111111]">
                  Daftar Item Revisi Final
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={addLine}
                  disabled={submitting || products.length === 0}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Item
                </Button>
              </div>

              {lines.map((line, idx) => {
                const prod = products.find((p) => p.id === line.productId);
                return (
                  <div
                    key={idx}
                    className="grid grid-cols-12 gap-2 items-center rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] p-2.5"
                  >
                    <select
                      value={line.productId}
                      onChange={(e) => {
                        const nextProd = products.find(
                          (p) => p.id === e.target.value
                        );
                        updateLine(idx, {
                          productId: e.target.value,
                          unitId: nextProd?.saleOptions[0]?.unitId ?? '',
                        });
                      }}
                      disabled={submitting}
                      className="col-span-5 h-9 rounded-xl border border-[#EAEAE8] bg-white px-2.5 text-xs text-[#111111]"
                    >
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>

                    <select
                      value={line.unitId}
                      onChange={(e) =>
                        updateLine(idx, { unitId: e.target.value })
                      }
                      disabled={submitting}
                      className="col-span-3 h-9 rounded-xl border border-[#EAEAE8] bg-white px-2 text-xs text-[#111111]"
                    >
                      {(prod?.saleOptions || []).map((opt) => (
                        <option key={opt.unitId} value={opt.unitId}>
                          {opt.unitCode} ({formatRupiah(opt.salePriceIdr)})
                        </option>
                      ))}
                    </select>

                    <Input
                      value={line.qtyInput}
                      onChange={(e) =>
                        updateLine(idx, { qtyInput: e.target.value })
                      }
                      inputMode="decimal"
                      className="col-span-3 h-9 text-xs tabular-nums bg-white"
                      disabled={submitting}
                    />

                    <button
                      type="button"
                      onClick={() => removeLine(idx)}
                      disabled={submitting || lines.length <= 1}
                      className="col-span-1 flex justify-center text-[#9A9A95] hover:text-[#991B1B] disabled:opacity-40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}

              <div className="flex items-center justify-between rounded-2xl border border-[#EAEAE8] bg-[#F5F5F4] px-4 py-2.5 text-sm">
                <span className="text-xs font-medium text-[#6B6B68]">
                  Estimasi Total Revisi
                </span>
                <span className="font-bold text-[#111111] tabular-nums">
                  {formatRupiah(estimatedTotal)}
                </span>
              </div>
            </div>

            {errorMsg && (
              <div className="flex items-start gap-2 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={submitting}
              >
                Batal
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Memproses Revisi...
                  </>
                ) : (
                  <>
                    <Check className="h-4 w-4" />
                    Simpan Transaksi Revisi
                  </>
                )}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
