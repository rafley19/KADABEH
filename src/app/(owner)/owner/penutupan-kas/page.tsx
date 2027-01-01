'use client';

import * as React from 'react';
import {
  AlertCircle,
  Building2,
  Check,
  ClipboardList,
  Loader2,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/utils/api-client';
import {
  formatRupiah,
  formatThousandsId,
  formatWibDateTime,
  parseThousandsDigits,
} from '@/lib/money';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

interface CashClosingData {
  branchId: string;
  preview: {
    openingCashIdr: string;
    cashSalesIdr: string;
    nonCashSalesIdr: string;
    cashExpensesIdr: string;
    cashRefundsIdr: string;
    expectedCashIdr: string;
  };
  openSessions: Array<{
    id: string;
    sessionNumber: string;
    picName: string;
  }>;
  history: Array<{
    id: string;
    branchName: string;
    expectedCashIdr: string;
    actualCashIdr: string;
    varianceIdr: string;
    nonCashSalesIdr: string;
    notes: string;
    closedAt: string;
  }>;
}

interface BranchOption {
  id: string;
  code: string;
  name: string;
}

export default function OwnerCashClosingPage() {
  const [branches, setBranches] = React.useState<BranchOption[]>([]);
  const [selectedBranchId, setSelectedBranchId] = React.useState('');
  const [data, setData] = React.useState<CashClosingData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const [actualCash, setActualCash] = React.useState('');
  const [selectedSessionId, setSelectedSessionId] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);

  // Reset opening cash to Rp 0
  const [confirmResetOpening, setConfirmResetOpening] = React.useState(false);
  const [resettingOpening, setResettingOpening] = React.useState(false);
  const [resetNotice, setResetNotice] = React.useState<string | null>(null);

  // Multiple select delete for cash closing history
  const [selectedHistoryIds, setSelectedHistoryIds] = React.useState<string[]>(
    []
  );
  const [confirmDeleteHistory, setConfirmDeleteHistory] = React.useState(false);
  const [deletingHistory, setDeletingHistory] = React.useState(false);
  const [historyNotice, setHistoryNotice] = React.useState<string | null>(null);

  const loadData = React.useCallback(async (branchIdOverride?: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const targetBranch = branchIdOverride ?? selectedBranchId;
      const closingUrl = targetBranch
        ? `/api/internal/owner/cash-closing?branchId=${encodeURIComponent(targetBranch)}`
        : '/api/internal/owner/cash-closing';
      const [branchRes, res] = await Promise.all([
        apiFetch<{
          activeBranchId: string;
          branches: BranchOption[];
        }>('/api/internal/owner/active-branch'),
        apiFetch<CashClosingData>(closingUrl),
      ]);
      if (branchRes.branches) {
        setBranches(branchRes.branches);
      }
      if (!targetBranch && (res.branchId || branchRes.activeBranchId)) {
        setSelectedBranchId(res.branchId || branchRes.activeBranchId);
      }
      setData(res);
      setSelectedHistoryIds([]);
      setConfirmDeleteHistory(false);
      setConfirmResetOpening(false);
      setActualCash(
        String(Math.max(0, Math.round(Number(res.preview.expectedCashIdr))))
      );
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat data penutupan kas.'
      );
    } finally {
      setLoading(false);
    }
  }, [selectedBranchId]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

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
      // Tetap gunakan pilihan cabang di halaman ini
    }
  };

  const variancePreview = React.useMemo(() => {
    if (!data) return 0;
    const act = Number(actualCash.replace(/[^\d]/g, '') || 0);
    const exp = Number(data.preview.expectedCashIdr || 0);
    return act - exp;
  }, [actualCash, data]);

  const historyItems = data?.history ?? [];
  const allHistorySelected =
    historyItems.length > 0 &&
    selectedHistoryIds.length === historyItems.length;

  const toggleHistorySelect = (id: string) => {
    setSelectedHistoryIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
    setConfirmDeleteHistory(false);
  };

  const toggleSelectAllHistory = () => {
    if (allHistorySelected) {
      setSelectedHistoryIds([]);
    } else {
      setSelectedHistoryIds(historyItems.map((h) => h.id));
    }
    setConfirmDeleteHistory(false);
  };

  const handleBulkDeleteHistory = async () => {
    if (deletingHistory || selectedHistoryIds.length === 0) return;
    setDeletingHistory(true);
    setErrorMsg(null);
    setHistoryNotice(null);
    try {
      const res = await apiFetch<{ deletedCount: number }>(
        '/api/internal/owner/cash-closing',
        {
          method: 'DELETE',
          body: JSON.stringify({ ids: selectedHistoryIds }),
        }
      );
      setSelectedHistoryIds([]);
      setConfirmDeleteHistory(false);
      setHistoryNotice(
        `${res.deletedCount} riwayat penutupan kas berhasil dihapus.`
      );
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menghapus riwayat penutupan kas.'
      );
      setConfirmDeleteHistory(false);
    } finally {
      setDeletingHistory(false);
    }
  };

  const handleResetOpeningCash = async () => {
    if (resettingOpening || !data) return;
    setResettingOpening(true);
    setErrorMsg(null);
    setResetNotice(null);
    try {
      await apiFetch('/api/internal/owner/cash-closing', {
        method: 'PATCH',
        body: JSON.stringify({ branchId: data.branchId }),
      });
      setConfirmResetOpening(false);
      setResetNotice('Saldo Kas Awal berhasil direset menjadi Rp 0.');
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal mereset Saldo Kas Awal.'
      );
      setConfirmResetOpening(false);
    } finally {
      setResettingOpening(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !data) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await apiFetch('/api/internal/owner/cash-closing', {
        method: 'POST',
        body: JSON.stringify({
          branchId: data.branchId,
          cashierSessionId: selectedSessionId || null,
          actualCashIdr: actualCash.replace(/[^\d]/g, '') || '0',
          notes: notes.trim(),
        }),
      });
      setNotes('');
      setSelectedSessionId('');
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menyimpan penutupan kas.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#6B6B68]">
            Rekonsiliasi Laci Kasir Harian
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111111] mt-1">
            Penutupan{' '}
            <span className="font-bold">Kas</span>
          </h1>
        </div>
        {branches.length > 0 && (
          <div className="flex items-center gap-2 rounded-full border border-[#EAEAE8] bg-white px-3.5 py-2 self-start sm:self-auto">
            <Building2 className="h-4 w-4 text-[#6B6B68] shrink-0" />
            <select
              value={selectedBranchId}
              onChange={(e) => void handleSelectBranch(e.target.value)}
              aria-label="Pilih cabang penutupan kas"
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
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {loading || !data ? (
        <Card className="p-12 flex items-center justify-center gap-2 text-sm text-[#6B6B68]">
          <Loader2 className="h-4 w-4 animate-spin" />
          Menghitung posisi kas hari ini...
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Form Tutup Kas */}
          <Card>
            <CardHeader>
              <CardTitle>Hitung &amp; Tutup Kas Hari Ini (WIB)</CardTitle>
              <CardDescription>
                Bandingkan kas tunai ekspektasi sistem dengan uang fisik di laci.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {resetNotice && (
                <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#BBF7D0] bg-[#DCFCE7]/50 px-3.5 py-2.5 text-xs text-[#166534]">
                  <span>{resetNotice}</span>
                  <button
                    type="button"
                    onClick={() => setResetNotice(null)}
                    className="underline shrink-0"
                  >
                    Tutup
                  </button>
                </div>
              )}

              <div className="rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] p-4 space-y-2 text-xs tabular-nums">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#6B6B68]">Saldo Kas Awal</span>
                  <div className="flex items-center gap-2">
                    <span className="font-medium">
                      {formatRupiah(data.preview.openingCashIdr)}
                    </span>
                    {Number(data.preview.openingCashIdr) > 0 &&
                      (confirmResetOpening ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={resettingOpening}
                            onClick={() => void handleResetOpeningCash()}
                            className="rounded-full bg-[#991B1B] px-2.5 py-0.5 text-[10px] font-medium text-white hover:bg-[#7F1D1D] disabled:opacity-50"
                          >
                            {resettingOpening ? '...' : 'Ya, Nol-kan'}
                          </button>
                          <button
                            type="button"
                            disabled={resettingOpening}
                            onClick={() => setConfirmResetOpening(false)}
                            className="rounded-full border border-[#EAEAE8] bg-white px-2 py-0.5 text-[10px] text-[#6B6B68] hover:text-[#111111]"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmResetOpening(true)}
                          className="inline-flex items-center gap-1 rounded-full border border-[#FECACA] bg-white px-2 py-0.5 text-[10px] font-medium text-[#991B1B] hover:bg-[#FEF2F2]"
                          title="Reset Saldo Kas Awal menjadi Rp 0"
                        >
                          <RotateCcw className="h-2.5 w-2.5" />
                          Reset Rp 0
                        </button>
                      ))}
                  </div>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B6B68]">Penjualan Tunai</span>
                  <span className="font-medium text-[#166534]">
                    +{formatRupiah(data.preview.cashSalesIdr)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B6B68]">Pengeluaran Tunai</span>
                  <span className="font-medium text-[#991B1B]">
                    -{formatRupiah(data.preview.cashExpensesIdr)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B6B68]">Refund Tunai</span>
                  <span className="font-medium text-[#991B1B]">
                    -{formatRupiah(data.preview.cashRefundsIdr)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#EAEAE8] text-sm font-bold text-[#111111]">
                  <span>Kas Tunai Ekspektasi</span>
                  <span>{formatRupiah(data.preview.expectedCashIdr)}</span>
                </div>
                <div className="flex justify-between text-[11px] text-[#6B6B68] pt-1">
                  <span>Penjualan Non-Tunai (QRIS &amp; Transfer)</span>
                  <span>{formatRupiah(data.preview.nonCashSalesIdr)}</span>
                </div>
              </div>

              <form onSubmit={handleSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                    Uang Fisik Aktual di Laci (Rp) *
                  </label>
                  <Input
                    inputMode="numeric"
                    value={formatThousandsId(actualCash)}
                    onChange={(e) =>
                      setActualCash(parseThousandsDigits(e.target.value))
                    }
                    className="text-lg font-bold tabular-nums"
                    required
                    disabled={submitting}
                  />
                  <p className="text-xs mt-1 tabular-nums">
                    Selisih:{' '}
                    <strong
                      className={
                        variancePreview === 0
                          ? 'text-[#166534]'
                          : variancePreview > 0
                            ? 'text-[#92400E]'
                            : 'text-[#991B1B]'
                      }
                    >
                      {variancePreview > 0 ? '+' : ''}
                      {formatRupiah(variancePreview)}
                    </strong>
                  </p>
                </div>

                {data.openSessions.length > 0 && (
                  <div>
                    <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                      Sekaligus Tutup Sesi Kasir (Opsional)
                    </label>
                    <select
                      value={selectedSessionId}
                      onChange={(e) => setSelectedSessionId(e.target.value)}
                      className="h-11 w-full rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-3 text-sm"
                    >
                      <option value="">Biarkan sesi kasir tetap terbuka</option>
                      {data.openSessions.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.sessionNumber} — PIC: {s.picName}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                    Catatan Penutupan Kas
                  </label>
                  <Input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Contoh: Setoran tunai shift sore cocok"
                    disabled={submitting}
                  />
                </div>

                <Button
                  type="submit"
                  size="lg"
                  className="w-full"
                  disabled={submitting}
                >
                  <Check className="h-4 w-4" />
                  {submitting ? 'Menyimpan...' : 'Simpan Penutupan Kas'}
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Riwayat Tutup Kas */}
          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <CardTitle className="flex items-center gap-2">
                <ClipboardList className="h-4 w-4" />
                Riwayat Penutupan Kas
              </CardTitle>

              {historyItems.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 rounded-full border border-[#EAEAE8] bg-[#FAFAF9] px-3 py-1.5 text-xs text-[#111111] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={allHistorySelected}
                      onChange={toggleSelectAllHistory}
                      className="h-3.5 w-3.5 accent-[#111111]"
                    />
                    <span>Pilih Semua</span>
                  </label>

                  {selectedHistoryIds.length > 0 &&
                    (confirmDeleteHistory ? (
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          disabled={deletingHistory}
                          onClick={() => void handleBulkDeleteHistory()}
                          className="h-8 bg-[#991B1B] hover:bg-[#7F1D1D] text-white text-xs"
                        >
                          {deletingHistory
                            ? 'Menghapus...'
                            : `Ya, Hapus (${selectedHistoryIds.length})`}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={deletingHistory}
                          onClick={() => setConfirmDeleteHistory(false)}
                          className="h-8 text-xs"
                        >
                          Batal
                        </Button>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setConfirmDeleteHistory(true)}
                        className="h-8 text-xs border-[#FECACA] text-[#991B1B] hover:bg-[#FEF2F2]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Hapus Terpilih ({selectedHistoryIds.length})
                      </Button>
                    ))}
                </div>
              )}
            </CardHeader>
            <CardContent className="space-y-3">
              {historyNotice && (
                <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#BBF7D0] bg-[#DCFCE7]/50 px-3.5 py-2.5 text-xs text-[#166534]">
                  <span>{historyNotice}</span>
                  <button
                    type="button"
                    onClick={() => setHistoryNotice(null)}
                    className="underline shrink-0"
                  >
                    Tutup
                  </button>
                </div>
              )}

              {historyItems.length === 0 ? (
                <p className="text-sm text-[#6B6B68]">
                  Belum ada riwayat penutupan kas.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {historyItems.map((h) => {
                    const v = Number(h.varianceIdr);
                    const isSelected = selectedHistoryIds.includes(h.id);
                    return (
                      <label
                        key={h.id}
                        className={`flex items-start gap-3 rounded-2xl border p-3.5 text-xs cursor-pointer transition-colors tabular-nums ${
                          isSelected
                            ? 'border-[#111111] bg-[#F5F5F4]'
                            : 'border-[#EAEAE8] bg-[#FAFAF9] hover:bg-[#F5F5F4]/60'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleHistorySelect(h.id)}
                          aria-label={`Pilih penutupan kas ${h.branchName}`}
                          className="h-4 w-4 mt-0.5 accent-[#111111] shrink-0"
                        />
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[#111111]">
                              {h.branchName} • {formatWibDateTime(h.closedAt)}
                            </span>
                            <Badge
                              variant={
                                v === 0
                                  ? 'success'
                                  : v > 0
                                    ? 'warning'
                                    : 'danger'
                              }
                            >
                              Selisih: {v > 0 ? '+' : ''}
                              {formatRupiah(v)}
                            </Badge>
                          </div>
                          <p className="text-[#6B6B68]">
                            Ekspektasi {formatRupiah(h.expectedCashIdr)} • Fisik{' '}
                            <strong>{formatRupiah(h.actualCashIdr)}</strong>
                          </p>
                          {h.notes && (
                            <p className="text-[#9A9A95]">{h.notes}</p>
                          )}
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
