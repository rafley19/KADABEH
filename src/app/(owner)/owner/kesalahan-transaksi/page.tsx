'use client';

import * as React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/utils/api-client';
import { formatRupiah, formatWibDateTime } from '@/lib/money';
import type { ReceiptSnapshotData } from '@/server/services/order.service';
import { ReviseOrderModal } from '@/components/pos/ReviseOrderModal';
import { ReceiptPrintModal } from '@/components/pos/ThermalReceipt';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

interface IssueReportRow {
  id: string;
  orderNumber: string;
  branchName: string;
  reasonCategory: string;
  description: string;
  status: string;
  reporterPicName: string | null;
  createdAt: string;
}

interface AdjustmentRow {
  id: string;
  sourceOrderNumber: string;
  revisedOrderNumber: string;
  adjustmentType: string;
  paymentMethod: string;
  deltaAmountIdr: string;
  status: string;
  reason: string;
  createdAt: string;
}

interface RevisableOrder {
  id: string;
  orderNumber: string;
  totalIdr: string;
  branchName: string;
  createdAt: string;
}

export default function OwnerTransactionIssuesPage() {
  const [reports, setReports] = React.useState<IssueReportRow[]>([]);
  const [adjustments, setAdjustments] = React.useState<AdjustmentRow[]>([]);
  const [revisableOrders, setRevisableOrders] = React.useState<
    RevisableOrder[]
  >([]);
  const [selectedOrderId, setSelectedOrderId] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [settlingId, setSettlingId] = React.useState<string | null>(null);

  const [reviseTarget, setReviseTarget] = React.useState<{
    id: string;
    orderNumber: string;
  } | null>(null);
  const [receiptModal, setReceiptModal] =
    React.useState<ReceiptSnapshotData | null>(null);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{
        reports: IssueReportRow[];
        adjustments: AdjustmentRow[];
        revisableOrders: RevisableOrder[];
      }>('/api/internal/owner/issues');
      setReports(res.reports || []);
      setAdjustments(res.adjustments || []);
      setRevisableOrders(res.revisableOrders || []);
      if (res.revisableOrders?.[0]) {
        setSelectedOrderId((prev) => prev || res.revisableOrders[0].id);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat laporan kesalahan transaksi.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSettle = async (id: string) => {
    setSettlingId(id);
    try {
      await apiFetch(`/api/internal/owner/payment-adjustments/${id}/settle`, {
        method: 'POST',
      });
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menyelesaikan selisih pembayaran.'
      );
    } finally {
      setSettlingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#6B6B68]">
          Revisi Transaksi &amp; Selisih Pembayaran
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111111] mt-1">
          Laporan Kesalahan{' '}
          <span className="font-serif italic font-normal">Transaksi</span>
        </h1>
        <p className="text-sm text-[#6B6B68] mt-1">
          Karyawan hanya dapat merevisi transaksi dalam ≤ 24 jam. Owner dapat
          melakukan revisi kapan saja (1001 → 1001-S) dan menyelesaikan selisih
          refund / tambah bayar.
        </p>
      </div>

      {/* Owner Direct Revision Picker */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <RotateCcw className="h-4 w-4" />
            Buat Koreksi / Revisi Transaksi (Akses Owner Tanpa Batas 24 Jam)
          </CardTitle>
          <CardDescription>
            Pilih transaksi aktif terakhir untuk membuat revisi baru dengan
            perhitungan delta stok dan selisih pembayaran otomatis.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {revisableOrders.length === 0 ? (
            <p className="text-sm text-[#6B6B68]">
              Belum ada transaksi selesai yang bisa direvisi.
            </p>
          ) : (
            <div className="flex flex-col sm:flex-row gap-3">
              <select
                value={selectedOrderId}
                onChange={(e) => setSelectedOrderId(e.target.value)}
                className="h-11 flex-1 rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-3.5 text-sm text-[#111111] tabular-nums"
              >
                {revisableOrders.map((o) => (
                  <option key={o.id} value={o.id}>
                    #{o.orderNumber} — {formatRupiah(o.totalIdr)} ({o.branchName}{' '}
                    • {formatWibDateTime(o.createdAt)})
                  </option>
                ))}
              </select>
              <Button
                type="button"
                onClick={() => {
                  const found = revisableOrders.find(
                    (o) => o.id === selectedOrderId
                  );
                  if (found) {
                    setReviseTarget({
                      id: found.id,
                      orderNumber: found.orderNumber,
                    });
                  }
                }}
              >
                <RotateCcw className="h-4 w-4" />
                Buat Revisi
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Payment Adjustments (Refund / Additional Payment) */}
      <Card>
        <CardHeader>
          <CardTitle>Selisih Pembayaran (Refund / Tambah Bayar)</CardTitle>
          <CardDescription>
            Setiap revisi otomatis menghitung selisih nominal agar tidak ada
            uang dobel atau terlewat.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-8 flex items-center justify-center gap-2 text-sm text-[#6B6B68]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Memuat data revisi...
            </div>
          ) : adjustments.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#6B6B68]">
              Belum ada selisih pembayaran dari revisi transaksi.
            </p>
          ) : (
            <div className="space-y-2.5">
              {adjustments.map((adj) => {
                const delta = Number(adj.deltaAmountIdr);
                return (
                  <div
                    key={adj.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-4 py-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-[#111111] tabular-nums">
                          #{adj.sourceOrderNumber} → #{adj.revisedOrderNumber}
                        </span>
                        <Badge
                          variant={
                            adj.adjustmentType === 'refund'
                              ? 'danger'
                              : adj.adjustmentType === 'additional_payment'
                                ? 'warning'
                                : 'secondary'
                          }
                        >
                          {adj.adjustmentType === 'refund'
                            ? 'Refund ke Pelanggan'
                            : adj.adjustmentType === 'additional_payment'
                              ? 'Tambah Bayar'
                              : 'Tanpa Selisih'}
                        </Badge>
                      </div>
                      <p className="text-[#6B6B68]">
                        {adj.reason} • {formatWibDateTime(adj.createdAt)}
                      </p>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="text-sm font-bold text-[#111111] tabular-nums">
                        {delta > 0 ? '+' : ''}
                        {formatRupiah(delta)}
                      </span>
                      {adj.status === 'settled' ? (
                        <Badge variant="success">Selesai</Badge>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => void handleSettle(adj.id)}
                          disabled={settlingId === adj.id}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {settlingId === adj.id ? '...' : 'Tandai Selesai'}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Issue Reports Log */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4" />
            Riwayat Laporan Kesalahan
          </CardTitle>
        </CardHeader>
        <CardContent>
          {reports.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#6B6B68]">
              Belum ada laporan kesalahan transaksi.
            </p>
          ) : (
            <div className="space-y-2.5">
              {reports.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-4 py-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-[#111111]">
                      #{r.orderNumber} — {r.reasonCategory}
                    </p>
                    <p className="text-[#6B6B68] mt-0.5">
                      {r.description || '-'} • Pelapor:{' '}
                      {r.reporterPicName || 'Owner'} ({r.branchName})
                    </p>
                  </div>
                  <div className="text-right space-y-1">
                    <Badge variant="secondary">{r.status}</Badge>
                    <p className="text-[11px] text-[#9A9A95] tabular-nums">
                      {formatWibDateTime(r.createdAt)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {reviseTarget && (
        <ReviseOrderModal
          sourceOrderId={reviseTarget.id}
          sourceOrderNumber={reviseTarget.orderNumber}
          onClose={() => setReviseTarget(null)}
          onSuccess={(res) => {
            setReviseTarget(null);
            setReceiptModal(res.receipt);
            void loadData();
          }}
        />
      )}

      {receiptModal && (
        <ReceiptPrintModal
          receipt={receiptModal}
          onClose={() => setReceiptModal(null)}
        />
      )}
    </div>
  );
}
