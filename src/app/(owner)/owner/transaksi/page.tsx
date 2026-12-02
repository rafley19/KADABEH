'use client';

import * as React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  Loader2,
  Printer,
  Receipt,
  Search,
} from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/utils/api-client';
import { formatRupiah, formatWibDateTime } from '@/lib/money';
import type { ReceiptSnapshotData } from '@/server/services/order.service';
import {
  DUMMY_RECEIPT_PREVIEW,
  ReceiptPrintModal,
} from '@/components/pos/ThermalReceipt';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface OwnerOrderRow {
  id: string;
  orderNumber: string;
  orderStatus: string;
  paymentStatus: string;
  isFinalActive: boolean;
  subtotalIdr: string;
  discountAmountIdr: string;
  totalIdr: string;
  totalCogsIdr: string;
  grossProfitIdr: string;
  branchName: string;
  picName: string;
  sessionNumber: string;
  paymentMethod: string;
  proofUrl: string;
  verifiedAt: string | null;
  createdAt: string;
}

function methodText(m: string): string {
  if (m === 'bank_transfer') return 'Transfer Bank';
  if (m === 'qris') return 'QRIS';
  return 'Tunai';
}

export default function OwnerTransactionsPage() {
  const [orders, setOrders] = React.useState<OwnerOrderRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [filterPayment, setFilterPayment] = React.useState<string>('all');
  const [search, setSearch] = React.useState('');

  const [verifyingId, setVerifyingId] = React.useState<string | null>(null);
  const [proofViewerUrl, setProofViewerUrl] = React.useState<string | null>(null);
  const [receiptModal, setReceiptModal] = React.useState<{
    data: ReceiptSnapshotData;
    isReprint: boolean;
  } | null>(null);
  const [loadingReceiptId, setLoadingReceiptId] = React.useState<string | null>(
    null
  );

  const loadOrders = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const query =
        filterPayment !== 'all'
          ? `?paymentStatus=${encodeURIComponent(filterPayment)}`
          : '';
      const res = await apiFetch<{ orders: OwnerOrderRow[] }>(
        `/api/internal/owner/orders${query}`
      );
      setOrders(res.orders || []);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat daftar transaksi.'
      );
    } finally {
      setLoading(false);
    }
  }, [filterPayment]);

  React.useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const handleVerifyTransfer = async (orderId: string) => {
    setVerifyingId(orderId);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/internal/owner/orders/${orderId}/verify-payment`, {
        method: 'POST',
      });
      await loadOrders();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memverifikasi pembayaran transfer.'
      );
    } finally {
      setVerifyingId(null);
    }
  };

  const handleOpenReprint = async (orderId: string) => {
    setLoadingReceiptId(orderId);
    try {
      const data = await apiFetch<ReceiptSnapshotData>(
        `/api/internal/orders/${orderId}/receipt`
      );
      setReceiptModal({ data, isReprint: true });
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat snapshot struk.'
      );
    } finally {
      setLoadingReceiptId(null);
    }
  };

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter(
      (o) =>
        o.orderNumber.toLowerCase().includes(q) ||
        o.picName.toLowerCase().includes(q) ||
        o.branchName.toLowerCase().includes(q)
    );
  }, [orders, search]);

  const totals = React.useMemo(() => {
    return filtered.reduce(
      (acc, o) => {
        if (o.isFinalActive && o.orderStatus === 'completed') {
          acc.revenue += Number(o.totalIdr || 0);
          acc.profit += Number(o.grossProfitIdr || 0);
          acc.count += 1;
        }
        return acc;
      },
      { revenue: 0, profit: 0, count: 0 }
    );
  }, [filtered]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#6B6B68]">
            Riwayat Penjualan &amp; Rekonsiliasi
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111111] mt-1">
            Daftar{' '}
            <span className="font-serif italic font-normal">Transaksi</span>
          </h1>
        </div>

        <Button
          type="button"
          variant="outline"
          onClick={() =>
            setReceiptModal({
              data: DUMMY_RECEIPT_PREVIEW,
              isReprint: false,
            })
          }
        >
          <Printer className="h-4 w-4" />
          Uji Template Struk (58/80mm)
        </Button>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-4">
          <p className="text-xs text-[#6B6B68]">Transaksi Final Aktif</p>
          <p className="text-2xl font-bold text-[#111111] tabular-nums mt-1">
            {totals.count}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-[#6B6B68]">Total Omzet</p>
          <p className="text-2xl font-bold text-[#111111] tabular-nums mt-1">
            {formatRupiah(totals.revenue)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-[#6B6B68]">Estimasi Laba Kotor</p>
          <p className="text-2xl font-bold text-[#166534] tabular-nums mt-1">
            {formatRupiah(totals.profit)}
          </p>
        </Card>
      </div>

      {/* Filters */}
      <Card className="p-4 space-y-3">
        <div className="relative">
          <Search className="h-4 w-4 text-[#9A9A95] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nomor struk, PIC kasir, atau cabang..."
            className="pl-10"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'all', label: 'Semua Status' },
            { id: 'waiting_verification', label: 'Perlu Verifikasi Transfer' },
            { id: 'paid', label: 'Lunas' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterPayment(tab.id)}
              className={`rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
                filterPayment === tab.id
                  ? 'bg-[#111111] text-white'
                  : 'bg-[#F5F5F4] text-[#6B6B68] hover:text-[#111111]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </Card>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Receipt className="h-4 w-4" />
            Transaksi Tercatat
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#6B6B68]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Memuat transaksi...
            </div>
          ) : filtered.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#6B6B68]">
              Belum ada transaksi yang sesuai filter.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#EAEAE8] text-xs text-[#6B6B68]">
                    <th className="pb-2.5 font-medium">No. Struk &amp; Waktu</th>
                    <th className="pb-2.5 font-medium">PIC / Cabang</th>
                    <th className="pb-2.5 font-medium">Pembayaran</th>
                    <th className="pb-2.5 font-medium text-right">Total</th>
                    <th className="pb-2.5 font-medium text-right">Laba Kotor</th>
                    <th className="pb-2.5 font-medium text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAEAE8]">
                  {filtered.map((ord) => (
                    <tr key={ord.id}>
                      <td className="py-3 pr-3 tabular-nums">
                        <p className="font-bold text-[#111111]">
                          #{ord.orderNumber}
                        </p>
                        <p className="text-[11px] text-[#6B6B68]">
                          {formatWibDateTime(ord.createdAt)}
                        </p>
                      </td>
                      <td className="py-3 pr-3">
                        <p className="font-medium text-[#111111]">
                          {ord.picName}
                        </p>
                        <p className="text-xs text-[#6B6B68]">
                          {ord.branchName}
                        </p>
                      </td>
                      <td className="py-3 pr-3 space-y-1">
                        <p className="text-xs font-medium text-[#111111]">
                          {methodText(ord.paymentMethod)}
                        </p>
                        <Badge
                          variant={
                            ord.paymentStatus === 'paid'
                              ? 'success'
                              : ord.paymentStatus === 'waiting_verification'
                                ? 'warning'
                                : 'secondary'
                          }
                        >
                          {ord.paymentStatus === 'paid'
                            ? 'Lunas'
                            : ord.paymentStatus === 'waiting_verification'
                              ? 'Cek Bukti Transfer'
                              : ord.paymentStatus}
                        </Badge>
                      </td>
                      <td className="py-3 pr-3 text-right font-bold tabular-nums text-[#111111]">
                        {formatRupiah(ord.totalIdr)}
                      </td>
                      <td className="py-3 pr-3 text-right font-medium tabular-nums text-[#166534]">
                        {formatRupiah(ord.grossProfitIdr)}
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {ord.proofUrl && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setProofViewerUrl(ord.proofUrl)}
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Bukti
                            </Button>
                          )}
                          {ord.paymentStatus === 'waiting_verification' && (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => void handleVerifyTransfer(ord.id)}
                              disabled={verifyingId === ord.id}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {verifyingId === ord.id ? '...' : 'Verifikasi'}
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => void handleOpenReprint(ord.id)}
                            disabled={loadingReceiptId === ord.id}
                          >
                            <Printer className="h-3.5 w-3.5" />
                            Struk
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Transfer Proof Photo Viewer */}
      {proofViewerUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#111111]/50"
            onClick={() => setProofViewerUrl(null)}
          />
          <div className="relative z-10 max-w-md w-full rounded-3xl border border-[#EAEAE8] bg-white p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-[#111111]">
                Foto Bukti Transfer Pelanggan
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setProofViewerUrl(null)}
              >
                Tutup
              </Button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={proofViewerUrl}
              alt="Bukti Transfer"
              className="w-full max-h-[70vh] object-contain rounded-2xl border border-[#EAEAE8]"
            />
          </div>
        </div>
      )}

      {receiptModal && (
        <ReceiptPrintModal
          receipt={receiptModal.data}
          isReprint={receiptModal.isReprint}
          onClose={() => setReceiptModal(null)}
        />
      )}
    </div>
  );
}
