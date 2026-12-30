'use client';

import * as React from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Eye,
  Loader2,
  Printer,
  Receipt,
  Search,
  Trash2,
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
  notes?: string;
  paymentMethod: string;
  proofUrl: string;
  verifiedAt: string | null;
  createdAt: string;
}

interface BranchOption {
  id: string;
  code: string;
  name: string;
}

function methodText(m: string): string {
  if (m === 'bank_transfer') return 'Transfer Bank';
  if (m === 'qris') return 'QRIS';
  return 'Tunai';
}

export default function OwnerTransactionsPage() {
  const [branches, setBranches] = React.useState<BranchOption[]>([]);
  const [selectedBranchId, setSelectedBranchId] = React.useState<string>('');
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

  // Multi-select delete state
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [deleteModalOpen, setDeleteModalOpen] = React.useState(false);
  const [restoreStockOnDelete, setRestoreStockOnDelete] = React.useState(true);
  const [deletingOrders, setDeletingOrders] = React.useState(false);
  const [actionNotice, setActionNotice] = React.useState<string | null>(null);

  const loadOrders = React.useCallback(
    async (branchIdOverride?: string) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const targetBranch = branchIdOverride ?? selectedBranchId;
        const params = new URLSearchParams();
        if (targetBranch) params.set('branchId', targetBranch);
        if (filterPayment !== 'all') params.set('paymentStatus', filterPayment);
        const query = params.toString() ? `?${params.toString()}` : '';

        const [branchRes, res] = await Promise.all([
          apiFetch<{
            activeBranchId: string | null;
            branches: BranchOption[];
          }>('/api/internal/owner/active-branch'),
          apiFetch<{ branchId: string | null; orders: OwnerOrderRow[] }>(
            `/api/internal/owner/orders${query}`
          ),
        ]);
        if (branchRes.branches) {
          setBranches(branchRes.branches);
        }
        const resolvedBranch =
          targetBranch || res.branchId || branchRes.activeBranchId || '';
        if (!targetBranch && resolvedBranch) {
          setSelectedBranchId(resolvedBranch);
        }
        setOrders(res.orders || []);
        setSelectedIds([]);
      } catch (err) {
        setErrorMsg(
          err instanceof ApiClientError
            ? err.message
            : 'Gagal memuat daftar transaksi.'
        );
      } finally {
        setLoading(false);
      }
    },
    [filterPayment, selectedBranchId]
  );

  React.useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  React.useEffect(() => {
    const onBranchChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ branchId?: string }>).detail;
      if (detail?.branchId) {
        setSelectedBranchId(detail.branchId);
      }
    };
    window.addEventListener('owner-branch-changed', onBranchChanged);
    return () =>
      window.removeEventListener('owner-branch-changed', onBranchChanged);
  }, []);

  const handleSelectBranch = async (nextBranchId: string) => {
    setSelectedBranchId(nextBranchId);
    try {
      await apiFetch('/api/internal/owner/active-branch', {
        method: 'PATCH',
        body: JSON.stringify({ branchId: nextBranchId }),
      });
      window.dispatchEvent(
        new CustomEvent('owner-branch-changed', {
          detail: { branchId: nextBranchId },
        })
      );
    } catch {
      // Tetap muat transaksi cabang yang dipilih di halaman ini
    }
  };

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
        o.branchName.toLowerCase().includes(q) ||
        (o.notes || '').toLowerCase().includes(q)
    );
  }, [orders, search]);

  const allVisibleSelected =
    filtered.length > 0 && filtered.every((o) => selectedIds.includes(o.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filtered.map((o) => o.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleConfirmDeleteSelected = async () => {
    if (selectedIds.length === 0 || deletingOrders) return;
    setDeletingOrders(true);
    setErrorMsg(null);
    setActionNotice(null);
    try {
      const res = await apiFetch<{
        deletedCount: number;
        deletedOrderNumbers: string[];
        stockRestored: boolean;
      }>('/api/internal/owner/orders', {
        method: 'DELETE',
        body: JSON.stringify({
          orderIds: selectedIds,
          restoreStock: restoreStockOnDelete,
        }),
      });
      setActionNotice(
        `${res.deletedCount} transaksi (${res.deletedOrderNumbers
          .map((n) => `#${n}`)
          .join(', ')}) berhasil dihapus${
          res.stockRestored ? ' dan stok produk telah dikembalikan.' : '.'
        }`
      );
      setDeleteModalOpen(false);
      setSelectedIds([]);
      await loadOrders();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menghapus transaksi terpilih.'
      );
      setDeleteModalOpen(false);
    } finally {
      setDeletingOrders(false);
    }
  };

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
            <span className="font-bold">Transaksi</span>
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {branches.length > 0 && (
            <div className="flex items-center gap-2 rounded-full border border-[#EAEAE8] bg-white px-3.5 py-2">
              <Building2 className="h-4 w-4 text-[#6B6B68] shrink-0" />
              <select
                value={selectedBranchId}
                onChange={(e) => void handleSelectBranch(e.target.value)}
                aria-label="Pilih cabang transaksi"
                className="bg-transparent text-xs font-medium text-[#111111] focus:outline-none cursor-pointer"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>
          )}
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
            placeholder="Cari nomor struk, PIC kasir, cabang, atau catatan..."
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

      {actionNotice && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#D1FAE5] bg-[#ECFDF5] px-4 py-3 text-sm text-[#065F46]">
          <span>{actionNotice}</span>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="text-xs font-medium underline underline-offset-2 shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2">
            <Receipt className="h-4 w-4" />
            Transaksi Tercatat
          </CardTitle>
          {selectedIds.length > 0 && (
            <Button
              type="button"
              size="sm"
              onClick={() => setDeleteModalOpen(true)}
              className="bg-[#991B1B] text-white hover:bg-[#7F1D1D]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Hapus Terpilih ({selectedIds.length})
            </Button>
          )}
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
                    <th className="pb-2.5 pr-3 w-8">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAll}
                        aria-label="Pilih semua transaksi"
                        className="h-4 w-4 rounded accent-[#111111] cursor-pointer"
                      />
                    </th>
                    <th className="pb-2.5 font-medium">No. Struk &amp; Waktu</th>
                    <th className="pb-2.5 font-medium">PIC / Cabang</th>
                    <th className="pb-2.5 font-medium">Pembayaran</th>
                    <th className="pb-2.5 font-medium text-right">Total</th>
                    <th className="pb-2.5 font-medium text-right">Laba Kotor</th>
                    <th className="pb-2.5 font-medium text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAEAE8]">
                  {filtered.map((ord) => {
                    const isSuperseded =
                      !ord.isFinalActive || ord.orderStatus === 'superseded';
                    const isChecked = selectedIds.includes(ord.id);

                    return (
                      <tr
                        key={ord.id}
                        className={
                          isSuperseded
                            ? 'bg-[#FEF2F2]/60'
                            : isChecked
                              ? 'bg-[#FAFAF9]'
                              : ''
                        }
                      >
                        <td className="py-3 pr-3 align-middle">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectOne(ord.id)}
                            aria-label={`Pilih transaksi #${ord.orderNumber}`}
                            className="h-4 w-4 rounded accent-[#111111] cursor-pointer"
                          />
                        </td>
                        <td className="py-3 pr-3 tabular-nums">
                          <p
                            className={`font-bold ${
                              isSuperseded ? 'text-[#991B1B]' : 'text-[#111111]'
                            }`}
                          >
                            #{ord.orderNumber}
                          </p>
                          <p className="text-[11px] text-[#6B6B68]">
                            {formatWibDateTime(ord.createdAt)}
                          </p>
                          {ord.notes && ord.notes.trim() !== '' && (
                            <p className="mt-1 text-[11px] text-[#444441] bg-[#F5F5F4] border border-[#EAEAE8] rounded-lg px-2 py-0.5 inline-block max-w-[240px] break-words">
                              Catatan: {ord.notes.trim()}
                            </p>
                          )}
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
                          {isSuperseded ? (
                            <Badge variant="danger">Direvisi</Badge>
                          ) : (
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
                          )}
                        </td>
                        <td className="py-3 pr-3 text-right tabular-nums">
                          {isSuperseded ? (
                            <div>
                              <p className="font-bold text-[#991B1B]">Rp 0</p>
                              <p className="text-[11px] text-[#991B1B]/75 line-through">
                                {formatRupiah(ord.totalIdr)}
                              </p>
                            </div>
                          ) : (
                            <span className="font-bold text-[#111111]">
                              {formatRupiah(ord.totalIdr)}
                            </span>
                          )}
                        </td>
                        <td className="py-3 pr-3 text-right tabular-nums">
                          {isSuperseded ? (
                            <div>
                              <p className="font-semibold text-[#991B1B]">
                                Rp 0
                              </p>
                              <p className="text-[10px] text-[#991B1B]/80">
                                Diganti revisi
                              </p>
                            </div>
                          ) : (
                            <span className="font-medium text-[#166534]">
                              {formatRupiah(ord.grossProfitIdr)}
                            </span>
                          )}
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
                            {!isSuperseded &&
                              ord.paymentStatus === 'waiting_verification' && (
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() =>
                                    void handleVerifyTransfer(ord.id)
                                  }
                                  disabled={verifyingId === ord.id}
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  {verifyingId === ord.id
                                    ? '...'
                                    : 'Verifikasi'}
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
                    );
                  })}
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

      {/* Delete Selected Transactions Confirmation Modal */}
      {deleteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#111111]/45 backdrop-blur-[1px]"
            onClick={() => !deletingOrders && setDeleteModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-md rounded-3xl border border-[#EAEAE8] bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#FEF2F2] text-[#991B1B]">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-[#111111]">
                  Hapus {selectedIds.length} Transaksi Terpilih?
                </h2>
                <p className="text-xs text-[#6B6B68] mt-1 leading-relaxed">
                  Transaksi yang dihapus akan dibersihkan permanen beserta data
                  item, pembayaran, dan pasangan revisinya (jika ada). Aksi ini
                  tidak bisa dibatalkan.
                </p>
              </div>
            </div>

            <label className="flex items-start gap-2.5 rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={restoreStockOnDelete}
                onChange={(e) => setRestoreStockOnDelete(e.target.checked)}
                disabled={deletingOrders}
                className="mt-0.5 h-4 w-4 accent-[#111111]"
              />
              <span className="text-xs text-[#111111] leading-snug">
                <strong>Kembalikan stok produk</strong> dari transaksi aktif
                yang dihapus ke inventori cabang.
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeleteModalOpen(false)}
                disabled={deletingOrders}
              >
                Batal
              </Button>
              <Button
                type="button"
                onClick={() => void handleConfirmDeleteSelected()}
                disabled={deletingOrders}
                className="bg-[#991B1B] text-white hover:bg-[#7F1D1D]"
              >
                {deletingOrders ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Menghapus...
                  </>
                ) : (
                  <>
                    <Trash2 className="h-4 w-4" />
                    Ya, Hapus Permanen
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
