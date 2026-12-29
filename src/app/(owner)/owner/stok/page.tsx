'use client';

import * as React from 'react';
import {
  AlertCircle,
  ArrowDownUp,
  Boxes,
  Building2,
  Check,
  Loader2,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/utils/api-client';
import {
  formatRupiah,
  formatThousandsId,
  formatWibDateTime,
  parseThousandsDigits,
} from '@/lib/money';
import type { StockAdjustmentMode } from '@/server/services/inventory.service';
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

interface OwnerStockItem {
  inventoryId: string;
  productId: string;
  sku: string;
  productName: string;
  categoryName: string;
  unitCode: string;
  allowDecimal: boolean;
  qtyOnHandBase: string;
  wacCostPerBaseUnitIdr: string;
  lowStockThresholdBase: string;
  stockValueIdr: string;
  status: 'habis' | 'menipis' | 'aman';
  isActive: boolean;
  updatedAt: string;
}

interface StockMovementRow {
  id: string;
  productName: string;
  sku: string;
  unitCode: string;
  movementType: string;
  qtyDeltaBase: string;
  qtyBeforeBase: string;
  qtyAfterBase: string;
  unitCostIdr: string;
  reason: string;
  createdAt: string;
}

function formatQty(val: string): string {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
}

const MODE_LABELS: Record<StockAdjustmentMode, string> = {
  add: 'Tambah Stok (+)',
  subtract: 'Kurangi Stok (−)',
  set: 'Stock Opname (Set Aktual)',
  damaged: 'Barang Rusak / Pecah (−)',
  expired: 'Kedaluwarsa / Basi (−)',
};

interface BranchOption {
  id: string;
  code: string;
  name: string;
}

export default function OwnerStockPage() {
  const [branchName, setBranchName] = React.useState('Cabang Utama');
  const [branches, setBranches] = React.useState<BranchOption[]>([]);
  const [selectedBranchId, setSelectedBranchId] = React.useState<string>('');
  const [items, setItems] = React.useState<OwnerStockItem[]>([]);
  const [movements, setMovements] = React.useState<StockMovementRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [search, setSearch] = React.useState('');

  // Adjustment modal
  const [target, setTarget] = React.useState<OwnerStockItem | null>(null);
  const [mode, setMode] = React.useState<StockAdjustmentMode>('add');
  const [quantity, setQuantity] = React.useState('');
  const [newWac, setNewWac] = React.useState('');
  const [reason, setReason] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [modalError, setModalError] = React.useState<string | null>(null);

  // Bulk delete ledger movements
  const [selectedMovementIds, setSelectedMovementIds] = React.useState<
    string[]
  >([]);
  const [confirmDeleteMovements, setConfirmDeleteMovements] =
    React.useState(false);
  const [deletingMovements, setDeletingMovements] = React.useState(false);
  const [ledgerNotice, setLedgerNotice] = React.useState<string | null>(null);

  const loadData = React.useCallback(async (branchIdOverride?: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const targetBranch = branchIdOverride ?? selectedBranchId;
      const url = targetBranch
        ? `/api/internal/owner/inventory?branchId=${encodeURIComponent(targetBranch)}`
        : '/api/internal/owner/inventory';
      const res = await apiFetch<{
        branch: { id: string; name: string };
        branches?: BranchOption[];
        items: OwnerStockItem[];
        movements: StockMovementRow[];
      }>(url);
      setBranchName(res.branch?.name || 'Cabang Utama');
      if (res.branches && res.branches.length > 0) {
        setBranches(res.branches);
      }
      if (!targetBranch && res.branch?.id) {
        setSelectedBranchId(res.branch.id);
      }
      setItems(res.items || []);
      setMovements(res.movements || []);
      setSelectedMovementIds([]);
      setConfirmDeleteMovements(false);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat data stok produk.'
      );
    } finally {
      setLoading(false);
    }
  }, [selectedBranchId]);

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
      // Tetap muat data cabang yang dipilih di halaman ini
    }
  };

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const openAdjust = (item: OwnerStockItem) => {
    setTarget(item);
    setMode('add');
    setQuantity('');
    setNewWac('');
    setReason('');
    setModalError(null);
  };

  const handleSubmitAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target || saving) return;
    setModalError(null);

    const cleanedQty = quantity.replace(',', '.').trim();
    if (!cleanedQty || Number.isNaN(Number(cleanedQty))) {
      setModalError('Masukkan angka jumlah stok yang valid.');
      return;
    }
    if (reason.trim().length < 3) {
      setModalError('Alasan penyesuaian wajib diisi (min. 3 karakter).');
      return;
    }

    setSaving(true);
    try {
      await apiFetch('/api/internal/owner/inventory', {
        method: 'POST',
        body: JSON.stringify({
          branchId: selectedBranchId || undefined,
          productId: target.productId,
          mode,
          quantityBase: cleanedQty,
          newWacCostIdr: newWac.replace(/[^\d]/g, '') || undefined,
          reason: reason.trim(),
        }),
      });
      setTarget(null);
      await loadData();
    } catch (err) {
      setModalError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menyimpan penyesuaian stok.'
      );
    } finally {
      setSaving(false);
    }
  };

  const visibleMovements = React.useMemo(
    () => movements.slice(0, 25),
    [movements]
  );

  const allMovementsSelected =
    visibleMovements.length > 0 &&
    selectedMovementIds.length === visibleMovements.length;

  const toggleMovementSelect = (id: string) => {
    setSelectedMovementIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
    setConfirmDeleteMovements(false);
  };

  const toggleSelectAllMovements = () => {
    if (allMovementsSelected) {
      setSelectedMovementIds([]);
    } else {
      setSelectedMovementIds(visibleMovements.map((m) => m.id));
    }
    setConfirmDeleteMovements(false);
  };

  const handleBulkDeleteMovements = async () => {
    if (deletingMovements || selectedMovementIds.length === 0) return;
    setDeletingMovements(true);
    setErrorMsg(null);
    setLedgerNotice(null);
    try {
      const res = await apiFetch<{ deletedCount: number }>(
        '/api/internal/owner/inventory',
        {
          method: 'DELETE',
          body: JSON.stringify({
            ids: selectedMovementIds,
            branchId: selectedBranchId || undefined,
          }),
        }
      );
      setSelectedMovementIds([]);
      setConfirmDeleteMovements(false);
      setLedgerNotice(
        `${res.deletedCount} catatan mutasi stok berhasil dihapus (saldo stok saat ini tidak berubah).`
      );
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menghapus catatan mutasi stok.'
      );
      setConfirmDeleteMovements(false);
    } finally {
      setDeletingMovements(false);
    }
  };

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.productName.toLowerCase().includes(q) ||
        i.sku.toLowerCase().includes(q) ||
        i.categoryName.toLowerCase().includes(q)
    );
  }, [items, search]);

  const totalInventoryValue = React.useMemo(() => {
    return items.reduce((acc, i) => acc + Number(i.stockValueIdr || 0), 0);
  }, [items]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#6B6B68]">
            Inventori &amp; Kartu Mutasi • {branchName}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111111] mt-1">
            Stok{' '}
            <span className="font-bold">Produk</span>
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {branches.length > 0 && (
            <div className="flex items-center gap-2 rounded-2xl border border-[#EAEAE8] bg-white px-3 py-2">
              <Building2 className="h-4 w-4 text-[#6B6B68] shrink-0" />
              <select
                value={selectedBranchId}
                onChange={(e) => void handleSelectBranch(e.target.value)}
                aria-label="Pilih cabang stok"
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
          <div className="rounded-2xl border border-[#EAEAE8] bg-white px-4 py-2.5 text-right">
            <p className="text-[11px] text-[#6B6B68]">Estimasi Nilai Persediaan</p>
            <p className="text-lg font-bold text-[#111111] tabular-nums">
              {formatRupiah(totalInventoryValue)}
            </p>
          </div>
        </div>
      </div>

      <Card className="p-4">
        <div className="relative">
          <Search className="h-4 w-4 text-[#9A9A95] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari produk atau SKU..."
            className="pl-10"
          />
        </div>
      </Card>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Stock Table */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Boxes className="h-4 w-4" />
            Saldo Stok Saat Ini
          </CardTitle>
          <CardDescription>
            Setiap penjualan kasir otomatis mengurangi stok 1× secara atomik.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#6B6B68]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Memuat saldo stok...
            </div>
          ) : filtered.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#6B6B68]">
              Belum ada data stok produk.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#EAEAE8] text-xs text-[#6B6B68]">
                    <th className="pb-2.5 font-medium">Produk</th>
                    <th className="pb-2.5 font-medium text-right">Saldo Stok</th>
                    <th className="pb-2.5 font-medium text-right">Modal (WAC)</th>
                    <th className="pb-2.5 font-medium text-right">Nilai Stok</th>
                    <th className="pb-2.5 font-medium">Status</th>
                    <th className="pb-2.5 font-medium text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAEAE8]">
                  {filtered.map((item) => (
                    <tr key={item.inventoryId}>
                      <td className="py-3 pr-3">
                        <p className="font-semibold text-[#111111]">
                          {item.productName}
                        </p>
                        <p className="text-xs text-[#6B6B68]">
                          {item.categoryName} • {item.sku}
                        </p>
                      </td>
                      <td className="py-3 pr-3 text-right font-bold tabular-nums text-[#111111]">
                        {formatQty(item.qtyOnHandBase)} {item.unitCode}
                      </td>
                      <td className="py-3 pr-3 text-right tabular-nums text-[#6B6B68]">
                        {formatRupiah(item.wacCostPerBaseUnitIdr)}
                      </td>
                      <td className="py-3 pr-3 text-right font-medium tabular-nums text-[#111111]">
                        {formatRupiah(item.stockValueIdr)}
                      </td>
                      <td className="py-3 pr-3">
                        <Badge
                          variant={
                            item.status === 'habis'
                              ? 'danger'
                              : item.status === 'menipis'
                                ? 'warning'
                                : 'success'
                          }
                        >
                          {item.status === 'habis'
                            ? 'Habis'
                            : item.status === 'menipis'
                              ? 'Menipis'
                              : 'Aman'}
                        </Badge>
                      </td>
                      <td className="py-3 text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => openAdjust(item)}
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                          Sesuaikan
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Inventory Ledger */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <ArrowDownUp className="h-4 w-4" />
              Kartu Mutasi Stok Terbaru (Ledger)
            </CardTitle>
            <CardDescription className="mt-1">
              Catatan riwayat stok masuk, penjualan kasir, dan opname. Menghapus
              catatan mutasi tidak mengubah saldo stok saat ini.
            </CardDescription>
          </div>

          {visibleMovements.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <label className="inline-flex items-center gap-1.5 rounded-full border border-[#EAEAE8] bg-[#FAFAF9] px-3 py-1.5 text-xs text-[#111111] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={allMovementsSelected}
                  onChange={toggleSelectAllMovements}
                  className="h-3.5 w-3.5 accent-[#111111]"
                />
                <span>Pilih Semua</span>
              </label>

              {selectedMovementIds.length > 0 &&
                (confirmDeleteMovements ? (
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      disabled={deletingMovements}
                      onClick={() => void handleBulkDeleteMovements()}
                      className="h-8 bg-[#991B1B] hover:bg-[#7F1D1D] text-white text-xs"
                    >
                      {deletingMovements
                        ? 'Menghapus...'
                        : `Ya, Hapus (${selectedMovementIds.length})`}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={deletingMovements}
                      onClick={() => setConfirmDeleteMovements(false)}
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
                    onClick={() => setConfirmDeleteMovements(true)}
                    className="h-8 text-xs border-[#FECACA] text-[#991B1B] hover:bg-[#FEF2F2]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Hapus Terpilih ({selectedMovementIds.length})
                  </Button>
                ))}
            </div>
          )}
        </CardHeader>
        <CardContent className="space-y-3">
          {ledgerNotice && (
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#BBF7D0] bg-[#DCFCE7]/50 px-3.5 py-2.5 text-xs text-[#166534]">
              <span>{ledgerNotice}</span>
              <button
                type="button"
                onClick={() => setLedgerNotice(null)}
                className="underline shrink-0"
              >
                Tutup
              </button>
            </div>
          )}

          {visibleMovements.length === 0 ? (
            <p className="text-sm text-[#6B6B68]">Belum ada mutasi stok.</p>
          ) : (
            <div className="space-y-2">
              {visibleMovements.map((m) => {
                const delta = Number(m.qtyDeltaBase);
                const isSelected = selectedMovementIds.includes(m.id);
                return (
                  <label
                    key={m.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-xs cursor-pointer transition-colors ${
                      isSelected
                        ? 'border-[#111111] bg-[#F5F5F4]'
                        : 'border-[#EAEAE8] bg-[#FAFAF9] hover:bg-[#F5F5F4]/60'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleMovementSelect(m.id)}
                        aria-label={`Pilih mutasi ${m.productName}`}
                        className="h-4 w-4 accent-[#111111] shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-[#111111]">
                          {m.productName}{' '}
                          <span className="font-normal text-[#6B6B68]">
                            ({m.movementType})
                          </span>
                        </p>
                        <p className="text-[#6B6B68] mt-0.5">
                          {m.reason || '-'} • {formatWibDateTime(m.createdAt)}
                        </p>
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <p
                        className={`font-bold text-sm ${
                          delta >= 0 ? 'text-[#166534]' : 'text-[#991B1B]'
                        }`}
                      >
                        {delta >= 0 ? '+' : ''}
                        {formatQty(m.qtyDeltaBase)} {m.unitCode}
                      </p>
                      <p className="text-[11px] text-[#6B6B68]">
                        {formatQty(m.qtyBeforeBase)} →{' '}
                        <strong>{formatQty(m.qtyAfterBase)}</strong>{' '}
                        {m.unitCode}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Stock Adjustment Modal */}
      {target && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#111111]/35 backdrop-blur-[1px]"
            onClick={() => !saving && setTarget(null)}
          />
          <div className="relative z-10 w-full max-w-md rounded-3xl border border-[#EAEAE8] bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-base font-semibold text-[#111111]">
                  Penyesuaian Stok Produk
                </h2>
                <p className="text-xs text-[#6B6B68] mt-0.5 tabular-nums">
                  {target.productName} • Saat ini:{' '}
                  <strong>
                    {formatQty(target.qtyOnHandBase)} {target.unitCode}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => !saving && setTarget(null)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#EAEAE8]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitAdjust} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                  Jenis Penyesuaian
                </label>
                <select
                  value={mode}
                  onChange={(e) =>
                    setMode(e.target.value as StockAdjustmentMode)
                  }
                  disabled={saving}
                  className="h-11 w-full rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-3.5 text-sm text-[#111111]"
                >
                  {(Object.keys(MODE_LABELS) as StockAdjustmentMode[]).map(
                    (k) => (
                      <option key={k} value={k}>
                        {MODE_LABELS[k]}
                      </option>
                    )
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                  {mode === 'set'
                    ? `Stok Fisik Aktual (${target.unitCode})`
                    : `Jumlah (${target.unitCode})`}
                </label>
                <Input
                  inputMode="decimal"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  placeholder="Contoh: 15 atau 2.5"
                  className="tabular-nums"
                  required
                  disabled={saving}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                  Perbarui Harga Modal / WAC per {target.unitCode} (Opsional)
                </label>
                <Input
                  inputMode="numeric"
                  value={formatThousandsId(newWac)}
                  onChange={(e) =>
                    setNewWac(parseThousandsDigits(e.target.value))
                  }
                  placeholder={`Kosongkan untuk tetap ${formatRupiah(
                    target.wacCostPerBaseUnitIdr
                  )}`}
                  className="tabular-nums"
                  disabled={saving}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                  Alasan / Catatan Wajib *
                </label>
                <Input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Contoh: Restok pagi dari kandang / Telur pecah 5 butir"
                  required
                  disabled={saving}
                />
              </div>

              {modalError && (
                <p className="text-xs text-[#991B1B]">{modalError}</p>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setTarget(null)}
                  disabled={saving}
                >
                  Batal
                </Button>
                <Button type="submit" disabled={saving}>
                  <Check className="h-4 w-4" />
                  {saving ? 'Menyimpan...' : 'Simpan Stok'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
