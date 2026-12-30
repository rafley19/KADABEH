'use client';

import * as React from 'react';
import { AlertCircle, Clock, Loader2, Printer, RotateCcw } from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/utils/api-client';
import { formatRupiah, formatWibTime } from '@/lib/money';
import type { ReceiptSnapshotData } from '@/server/services/order.service';
import { ReceiptPrintModal } from '@/components/pos/ThermalReceipt';
import { ReviseOrderModal } from '@/components/pos/ReviseOrderModal';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface CashierTodayOrder {
  id: string;
  orderNumber: string;
  orderStatus: string;
  paymentStatus: string;
  isFinalActive: boolean;
  totalIdr: string;
  notes?: string;
  picName: string;
  paymentMethod: string;
  createdAt: string;
}

function methodText(m: string): string {
  if (m === 'bank_transfer') return 'Transfer Bank';
  if (m === 'qris') return 'QRIS';
  return 'Tunai';
}

export default function CashierTodayHistoryPage() {
  const [branchName, setBranchName] = React.useState<string>('');
  const [orders, setOrders] = React.useState<CashierTodayOrder[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [loadingReceiptId, setLoadingReceiptId] = React.useState<string | null>(
    null
  );
  const [receiptModal, setReceiptModal] =
    React.useState<ReceiptSnapshotData | null>(null);
  const [reviseTarget, setReviseTarget] = React.useState<{
    id: string;
    orderNumber: string;
  } | null>(null);

  const loadOrders = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{
        branchName?: string;
        orders: CashierTodayOrder[];
      }>('/api/internal/cashier/orders');
      if (res.branchName) setBranchName(res.branchName);
      setOrders(res.orders || []);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat riwayat transaksi hari ini.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const handleReprint = async (orderId: string) => {
    setLoadingReceiptId(orderId);
    setErrorMsg(null);
    try {
      const data = await apiFetch<ReceiptSnapshotData>(
        `/api/internal/orders/${orderId}/receipt`
      );
      setReceiptModal(data);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat struk transaksi.'
      );
    } finally {
      setLoadingReceiptId(null);
    }
  };

  const todaySummary = React.useMemo(() => {
    return orders.reduce(
      (acc, o) => {
        if (o.isFinalActive && o.orderStatus === 'completed') {
          acc.total += Number(o.totalIdr || 0);
          acc.count += 1;
        }
        return acc;
      },
      { total: 0, count: 0 }
    );
  }, [orders]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#6B6B68]">
            Transaksi Cabang {branchName ? `${branchName} ` : ''}(WIB)
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[#111111] mt-1">
            History{' '}
            <span className="font-bold">Hari Ini</span>
          </h1>
        </div>
        <div className="rounded-2xl border border-[#EAEAE8] bg-white px-4 py-2.5 text-right tabular-nums">
          <p className="text-[11px] text-[#6B6B68]">
            {todaySummary.count} Transaksi Hari Ini
          </p>
          <p className="text-lg font-bold text-[#111111]">
            {formatRupiah(todaySummary.total)}
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Clock className="h-4 w-4" />
            Daftar Struk Hari Ini
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#6B6B68]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Memuat transaksi hari ini...
            </div>
          ) : orders.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#6B6B68]">
              Belum ada transaksi hari ini.
            </p>
          ) : (
            <div className="divide-y divide-[#EAEAE8]">
              {orders.map((ord) => {
                const isSuperseded =
                  !ord.isFinalActive || ord.orderStatus === 'superseded';

                return (
                  <div
                    key={ord.id}
                    className={`py-3.5 px-2 -mx-2 rounded-xl flex flex-wrap items-center justify-between gap-3 ${
                      isSuperseded ? 'bg-[#FEF2F2]/60' : ''
                    }`}
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-sm font-bold tabular-nums ${
                            isSuperseded ? 'text-[#991B1B]' : 'text-[#111111]'
                          }`}
                        >
                          #{ord.orderNumber}
                        </span>
                        <Badge variant="secondary">
                          {methodText(ord.paymentMethod)}
                        </Badge>
                        {isSuperseded ? (
                          <Badge variant="danger">Direvisi</Badge>
                        ) : (
                          <Badge
                            variant={
                              ord.paymentStatus === 'paid'
                                ? 'success'
                                : 'warning'
                            }
                          >
                            {ord.paymentStatus === 'paid'
                              ? 'Lunas'
                              : 'Menunggu Verifikasi'}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-[#6B6B68] tabular-nums">
                        {formatWibTime(ord.createdAt)} • PIC: {ord.picName}
                      </p>
                      {ord.notes && ord.notes.trim() !== '' && (
                        <p className="mt-1 text-[11px] text-[#444441] bg-[#F5F5F4] border border-[#EAEAE8] rounded-lg px-2 py-0.5 inline-block break-words">
                          Catatan: {ord.notes.trim()}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {isSuperseded ? (
                        <div className="text-right mr-1 tabular-nums">
                          <span className="block text-sm font-bold text-[#991B1B]">
                            Rp 0
                          </span>
                          <span className="block text-[10px] text-[#991B1B]/75 line-through">
                            {formatRupiah(ord.totalIdr)}
                          </span>
                        </div>
                      ) : (
                        <span className="text-sm font-bold text-[#111111] tabular-nums mr-1">
                          {formatRupiah(ord.totalIdr)}
                        </span>
                      )}
                      {ord.isFinalActive && ord.orderStatus === 'completed' && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setReviseTarget({
                              id: ord.id,
                              orderNumber: ord.orderNumber,
                            })
                          }
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Revisi
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void handleReprint(ord.id)}
                        disabled={loadingReceiptId === ord.id}
                      >
                        <Printer className="h-3.5 w-3.5" />
                        {loadingReceiptId === ord.id ? '...' : 'Cetak Ulang'}
                      </Button>
                    </div>
                  </div>
                );
              })}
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
            void loadOrders();
          }}
        />
      )}

      {receiptModal && (
        <ReceiptPrintModal
          receipt={receiptModal}
          isReprint
          onClose={() => setReceiptModal(null)}
        />
      )}
    </div>
  );
}
