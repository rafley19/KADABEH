'use client';

import * as React from 'react';
import {
  AlertCircle,
  Building2,
  Check,
  ImagePlus,
  Loader2,
  Plus,
  Wallet,
  X,
} from 'lucide-react';
import { apiFetch, apiUploadImage, ApiClientError } from '@/lib/utils/api-client';
import {
  formatRupiah,
  formatThousandsId,
  formatWibDateTime,
  parseThousandsDigits,
} from '@/lib/money';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface ExpenseRow {
  id: string;
  branchName: string;
  categoryName: string;
  amountIdr: string;
  expenseDate: string;
  paymentMethod: string;
  notes: string;
  proofUrl: string;
}

interface BranchOption {
  id: string;
  code: string;
  name: string;
}

export default function OwnerExpensesPage() {
  const [branches, setBranches] = React.useState<BranchOption[]>([]);
  const [selectedBranchId, setSelectedBranchId] = React.useState('');
  const [categories, setCategories] = React.useState<
    Array<{ id: string; name: string }>
  >([]);
  const [expenses, setExpenses] = React.useState<ExpenseRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const [modalOpen, setModalOpen] = React.useState(false);
  const [categoryId, setCategoryId] = React.useState('');
  const [amountIdr, setAmountIdr] = React.useState('');
  const [paymentMethod, setPaymentMethod] = React.useState<
    'cash' | 'bank_transfer' | 'qris'
  >('cash');
  const [notes, setNotes] = React.useState('');
  const [proofUrl, setProofUrl] = React.useState('');
  const [uploadingProof, setUploadingProof] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [branchRes, res] = await Promise.all([
        apiFetch<{
          activeBranchId: string;
          branches: BranchOption[];
        }>('/api/internal/owner/active-branch'),
        apiFetch<{
          categories: Array<{ id: string; name: string }>;
          expenses: ExpenseRow[];
        }>('/api/internal/owner/expenses'),
      ]);
      if (branchRes.branches) {
        setBranches(branchRes.branches);
      }
      if (branchRes.activeBranchId) {
        setSelectedBranchId((prev) => prev || branchRes.activeBranchId);
      }
      setCategories(res.categories || []);
      setExpenses(res.expenses || []);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat data pengeluaran.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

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

  const openModal = () => {
    setCategoryId(categories[0]?.id ?? '');
    setAmountIdr('');
    setPaymentMethod('cash');
    setNotes('');
    setProofUrl('');
    setFormError(null);
    setModalOpen(true);
  };

  const handleUploadProof = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingProof(true);
    try {
      const res = await apiUploadImage(file, 'expense-proofs');
      setProofUrl(res.url);
    } catch (err) {
      setFormError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal mengunggah foto bukti.'
      );
    } finally {
      setUploadingProof(false);
      e.target.value = '';
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setFormError(null);
    try {
      await apiFetch('/api/internal/owner/expenses', {
        method: 'POST',
        body: JSON.stringify({
          branchId: selectedBranchId || undefined,
          categoryId,
          amountIdr: amountIdr.replace(/[^\d]/g, ''),
          paymentMethod,
          notes: notes.trim(),
          proofUrl,
        }),
      });
      setModalOpen(false);
      await loadData();
    } catch (err) {
      setFormError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal mencatat pengeluaran.'
      );
    } finally {
      setSaving(false);
    }
  };

  const totalExpenses = React.useMemo(
    () => expenses.reduce((sum, e) => sum + Number(e.amountIdr || 0), 0),
    [expenses]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#6B6B68]">
            Biaya Operasional Toko
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111111] mt-1">
            Catatan{' '}
            <span className="font-bold">Pengeluaran</span>
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {branches.length > 0 && (
            <div className="flex items-center gap-2 rounded-full border border-[#EAEAE8] bg-white px-3.5 py-2">
              <Building2 className="h-4 w-4 text-[#6B6B68] shrink-0" />
              <select
                value={selectedBranchId}
                onChange={(e) => void handleSelectBranch(e.target.value)}
                aria-label="Pilih cabang pengeluaran"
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
          <div className="rounded-2xl border border-[#EAEAE8] bg-white px-4 py-2 text-right tabular-nums">
            <p className="text-[10px] text-[#6B6B68]">Total Tercatat</p>
            <p className="text-sm font-bold text-[#111111]">
              {formatRupiah(totalExpenses)}
            </p>
          </div>
          <Button type="button" onClick={openModal}>
            <Plus className="h-4 w-4" />
            Catat Pengeluaran
          </Button>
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
            <Wallet className="h-4 w-4" />
            Daftar Pengeluaran Operasional
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#6B6B68]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Memuat pengeluaran...
            </div>
          ) : expenses.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#6B6B68]">
              Belum ada pengeluaran operasional tercatat.
            </p>
          ) : (
            <div className="divide-y divide-[#EAEAE8]">
              {expenses.map((ex) => (
                <div
                  key={ex.id}
                  className="py-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">{ex.categoryName}</Badge>
                      <span className="text-sm font-medium text-[#111111]">
                        {ex.notes}
                      </span>
                    </div>
                    <p className="text-xs text-[#6B6B68] tabular-nums">
                      {formatWibDateTime(ex.expenseDate)} • {ex.branchName} •{' '}
                      {ex.paymentMethod}
                    </p>
                  </div>
                  <span className="text-sm font-bold text-[#991B1B] tabular-nums">
                    -{formatRupiah(ex.amountIdr)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#111111]/35"
            onClick={() => !saving && setModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-md rounded-3xl border border-[#EAEAE8] bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#111111]">
                Catat Pengeluaran Baru
              </h2>
              <button
                type="button"
                onClick={() => !saving && setModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#EAEAE8]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                  Kategori *
                </label>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="h-11 w-full rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-3 text-sm"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                    Nominal (Rp) *
                  </label>
                  <Input
                    inputMode="numeric"
                    value={formatThousandsId(amountIdr)}
                    onChange={(e) =>
                      setAmountIdr(parseThousandsDigits(e.target.value))
                    }
                    placeholder="50.000"
                    className="tabular-nums"
                    required
                    disabled={saving}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                    Metode Bayar
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) =>
                      setPaymentMethod(
                        e.target.value as 'cash' | 'bank_transfer' | 'qris'
                      )
                    }
                    className="h-11 w-full rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-3 text-sm"
                  >
                    <option value="cash">Tunai (Laci Kas)</option>
                    <option value="bank_transfer">Transfer Bank</option>
                    <option value="qris">QRIS</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                  Keterangan *
                </label>
                <Input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Contoh: Beli plastik kresek & es batu"
                  required
                  disabled={saving}
                />
              </div>
              <label className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-[#EAEAE8] bg-[#FAFAF9] px-3 py-2.5 text-xs font-medium text-[#111111]">
                <ImagePlus className="h-4 w-4" />
                {uploadingProof
                  ? 'Mengunggah...'
                  : proofUrl
                    ? 'Bukti Terunggah ✓'
                    : 'Upload Foto Struk / Bukti (Opsional)'}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  disabled={uploadingProof || saving}
                  onChange={handleUploadProof}
                />
              </label>

              {formError && (
                <p className="text-xs text-[#991B1B]">{formError}</p>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setModalOpen(false)}
                  disabled={saving}
                >
                  Batal
                </Button>
                <Button type="submit" disabled={saving || uploadingProof}>
                  <Check className="h-4 w-4" />
                  {saving ? 'Menyimpan...' : 'Simpan'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
