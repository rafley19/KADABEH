'use client';

import * as React from 'react';
import {
  AlertCircle,
  Check,
  History,
  Loader2,
  Pencil,
  Percent,
  RotateCcw,
  Search,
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
import type { OwnerProductView } from '@/server/services/catalog.service';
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

interface PriceHistoryItem {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  unitCode: string;
  salePriceIdr: string;
  isActive: boolean;
  effectiveFrom: string;
  effectiveUntil: string | null;
}

const MONTH_OPTIONS = [
  { value: '1', label: 'Januari' },
  { value: '2', label: 'Februari' },
  { value: '3', label: 'Maret' },
  { value: '4', label: 'April' },
  { value: '5', label: 'Mei' },
  { value: '6', label: 'Juni' },
  { value: '7', label: 'Juli' },
  { value: '8', label: 'Agustus' },
  { value: '9', label: 'September' },
  { value: '10', label: 'Oktober' },
  { value: '11', label: 'November' },
  { value: '12', label: 'Desember' },
];

export default function OwnerPricesPage() {
  const [products, setProducts] = React.useState<OwnerProductView[]>([]);
  const [history, setHistory] = React.useState<PriceHistoryItem[]>([]);
  const [historyYears, setHistoryYears] = React.useState<number[]>([]);
  const [historyTotal, setHistoryTotal] = React.useState<number>(0);
  const [loading, setLoading] = React.useState(true);
  const [historyLoading, setHistoryLoading] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  // Price history filters
  const [historyYear, setHistoryYear] = React.useState('');
  const [historyMonth, setHistoryMonth] = React.useState('');
  const [historyProductId, setHistoryProductId] = React.useState('');
  const [historySort, setHistorySort] = React.useState<
    'newest' | 'highest' | 'lowest'
  >('newest');
  const [selectedHistoryIds, setSelectedHistoryIds] = React.useState<string[]>(
    []
  );
  const [confirmDeleteHistory, setConfirmDeleteHistory] = React.useState(false);
  const [deletingHistory, setDeletingHistory] = React.useState(false);
  const [historyNotice, setHistoryNotice] = React.useState<string | null>(null);
  const initialLoadedRef = React.useRef(false);

  // Edit price modal
  const [target, setTarget] = React.useState<{
    productId: string;
    productName: string;
    unitId: string;
    unitCode: string;
    currentPrice: string;
  } | null>(null);
  const [newPrice, setNewPrice] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [modalError, setModalError] = React.useState<string | null>(null);

  // Retail eceran markup % modal
  const [retailMarkupPercent, setRetailMarkupPercent] = React.useState<number>(10);
  const [markupModalOpen, setMarkupModalOpen] = React.useState(false);
  const [markupInput, setMarkupInput] = React.useState('10');
  const [savingMarkup, setSavingMarkup] = React.useState(false);
  const [markupError, setMarkupError] = React.useState<string | null>(null);
  const [markupNotice, setMarkupNotice] = React.useState<string | null>(null);

  const loadData = React.useCallback(async () => {
    const isInitial = !initialLoadedRef.current;
    if (isInitial) {
      setLoading(true);
    } else {
      setHistoryLoading(true);
    }
    setErrorMsg(null);
    try {
      const qs = new URLSearchParams();
      if (historyYear) qs.set('historyYear', historyYear);
      if (historyMonth) qs.set('historyMonth', historyMonth);
      if (historyProductId) qs.set('historyProductId', historyProductId);
      if (historySort !== 'newest') qs.set('historySort', historySort);
      const url = qs.toString()
        ? `/api/internal/owner/prices?${qs.toString()}`
        : '/api/internal/owner/prices';

      const res = await apiFetch<{
        products: OwnerProductView[];
        history: PriceHistoryItem[];
        historyYears?: number[];
        historyTotal?: number;
        retailMarkupPercent?: number;
      }>(url);
      setProducts(res.products || []);
      setHistory(res.history || []);
      setSelectedHistoryIds([]);
      setConfirmDeleteHistory(false);
      setHistoryYears(res.historyYears || []);
      setHistoryTotal(
        typeof res.historyTotal === 'number'
          ? res.historyTotal
          : (res.history || []).length
      );
      if (typeof res.retailMarkupPercent === 'number') {
        setRetailMarkupPercent(res.retailMarkupPercent);
      }
      initialLoadedRef.current = true;
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat daftar harga produk.'
      );
    } finally {
      setLoading(false);
      setHistoryLoading(false);
    }
  }, [historyYear, historyMonth, historyProductId, historySort]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSavePrice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target || saving) return;
    const cleaned = newPrice.replace(/[^\d]/g, '');
    if (!cleaned) {
      setModalError('Masukkan nominal harga baru.');
      return;
    }

    setSaving(true);
    setModalError(null);
    try {
      await apiFetch('/api/internal/owner/prices', {
        method: 'POST',
        body: JSON.stringify({
          productId: target.productId,
          unitId: target.unitId,
          salePriceIdr: cleaned,
        }),
      });
      setTarget(null);
      await loadData();
    } catch (err) {
      setModalError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menyimpan perubahan harga.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveMarkup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingMarkup) return;
    const pct = Number(markupInput.replace(',', '.').trim());
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      setMarkupError('Persentase harus antara 0 hingga 100%.');
      return;
    }

    setSavingMarkup(true);
    setMarkupError(null);
    setMarkupNotice(null);
    try {
      const res = await apiFetch<{ percent: number }>(
        '/api/internal/owner/prices',
        {
          method: 'PATCH',
          body: JSON.stringify({ percent: pct }),
        }
      );
      setRetailMarkupPercent(res.percent);
      setMarkupModalOpen(false);
      setMarkupNotice(
        res.percent > 0
          ? `Kenaikan harga eceran (< 1 kg / satuan default) disetel menjadi +${res.percent}% untuk semua kategori.`
          : 'Kenaikan harga eceran (< 1 kg / satuan default) dinonaktifkan (0%).'
      );
    } catch (err) {
      setMarkupError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menyimpan persentase kenaikan harga.'
      );
    } finally {
      setSavingMarkup(false);
    }
  };

  const toggleHistorySelect = (id: string) => {
    setSelectedHistoryIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
    setConfirmDeleteHistory(false);
  };

  const allHistorySelected =
    history.length > 0 && selectedHistoryIds.length === history.length;

  const toggleSelectAllHistory = () => {
    if (allHistorySelected) {
      setSelectedHistoryIds([]);
    } else {
      setSelectedHistoryIds(history.map((h) => h.id));
    }
    setConfirmDeleteHistory(false);
  };

  const handleBulkDeleteHistory = async () => {
    if (deletingHistory || selectedHistoryIds.length === 0) return;
    setDeletingHistory(true);
    setErrorMsg(null);
    setHistoryNotice(null);
    try {
      const res = await apiFetch<{
        deletedCount: number;
        protectedCount: number;
      }>('/api/internal/owner/prices', {
        method: 'DELETE',
        body: JSON.stringify({ ids: selectedHistoryIds }),
      });
      setSelectedHistoryIds([]);
      setConfirmDeleteHistory(false);
      setHistoryNotice(
        res.protectedCount > 0
          ? `${res.deletedCount} riwayat harga dihapus (${res.protectedCount} harga Aktif tunggal dipertahankan agar harga jual produk tidak menjadi Rp 0).`
          : `${res.deletedCount} riwayat perubahan harga berhasil dihapus.`
      );
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menghapus riwayat perubahan harga.'
      );
      setConfirmDeleteHistory(false);
    } finally {
      setDeletingHistory(false);
    }
  };

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.categoryName.toLowerCase().includes(q)
    );
  }, [products, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#6B6B68]">
            Kontrol Harga &amp; Margin
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111111] mt-1">
            Harga{' '}
            <span className="font-bold">Produk</span>
          </h1>
          <p className="text-sm text-[#6B6B68] mt-1">
            Ubah harga jual harian (ayam/telur fluktuatif) kapan saja. Setiap
            perubahan tercatat dalam histori tanpa mengubah transaksi lama.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setMarkupInput(String(retailMarkupPercent));
            setMarkupError(null);
            setMarkupModalOpen(true);
          }}
          className="shrink-0 self-start sm:self-auto"
        >
          <Percent className="h-4 w-4" />
          Atur Kenaikan Eceran (+{retailMarkupPercent}%)
        </Button>
      </div>

      {markupNotice && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#BBF7D0] bg-[#DCFCE7]/50 px-4 py-3 text-sm text-[#166534]">
          <span>{markupNotice}</span>
          <button
            type="button"
            onClick={() => setMarkupNotice(null)}
            className="text-xs underline"
          >
            Tutup
          </button>
        </div>
      )}

      <Card className="p-4">
        <div className="relative">
          <Search className="h-4 w-4 text-[#9A9A95] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama produk atau kategori..."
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

      <Card>
        <CardHeader>
          <CardTitle>Daftar Harga Jual Aktif</CardTitle>
          <CardDescription>
            Harga modal (WAC) dan margin hanya tampil pada akun Owner.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#6B6B68]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Memuat harga produk...
            </div>
          ) : filtered.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#6B6B68]">
              Belum ada produk. Tambahkan produk terlebih dahulu di menu Produk.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#EAEAE8] text-xs text-[#6B6B68]">
                    <th className="pb-2.5 font-medium">Produk</th>
                    <th className="pb-2.5 font-medium">Satuan</th>
                    <th className="pb-2.5 font-medium text-right">Harga Jual</th>
                    <th className="pb-2.5 font-medium text-right">Modal (WAC)</th>
                    <th className="pb-2.5 font-medium text-right">Margin</th>
                    <th className="pb-2.5 font-medium text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAEAE8]">
                  {filtered.flatMap((prod) =>
                    prod.saleOptions.map((opt) => {
                      const sale = Number(opt.salePriceIdr);
                      const cost =
                        Number(prod.wacCostPerBaseUnitIdr) *
                        Number(opt.toBaseMultiplier);
                      const margin = sale - cost;
                      const marginPct =
                        sale > 0 ? Math.round((margin / sale) * 100) : 0;

                      return (
                        <tr key={`${prod.id}-${opt.unitId}`}>
                          <td className="py-3 pr-3">
                            <p className="font-semibold text-[#111111]">
                              {prod.name}
                            </p>
                            <p className="text-xs text-[#6B6B68]">
                              {prod.categoryName} • {prod.sku}
                            </p>
                          </td>
                          <td className="py-3 pr-3">
                            <Badge variant="secondary">{opt.unitCode}</Badge>
                          </td>
                          <td className="py-3 pr-3 text-right font-bold tabular-nums text-[#111111]">
                            {formatRupiah(sale)}
                          </td>
                          <td className="py-3 pr-3 text-right tabular-nums text-[#6B6B68]">
                            {formatRupiah(cost)}
                          </td>
                          <td
                            className={`py-3 pr-3 text-right font-medium tabular-nums ${
                              margin >= 0 ? 'text-[#166534]' : 'text-[#991B1B]'
                            }`}
                          >
                            {formatRupiah(margin)}{' '}
                            <span className="text-[11px] opacity-80">
                              ({marginPct}%)
                            </span>
                          </td>
                          <td className="py-3 text-right">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setTarget({
                                  productId: prod.id,
                                  productName: prod.name,
                                  unitId: opt.unitId,
                                  unitCode: opt.unitCode,
                                  currentPrice: String(Math.round(sale)),
                                });
                                setNewPrice(String(Math.round(sale)));
                                setModalError(null);
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Ubah Harga
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Price History */}
      <Card>
        <CardHeader className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <History className="h-4 w-4" />
              Riwayat Perubahan Harga Terbaru
              <Badge variant="secondary" className="text-[11px] tabular-nums">
                {historyTotal} data
              </Badge>
            </CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              {history.length > 0 && (
                <label className="inline-flex items-center gap-1.5 rounded-full border border-[#EAEAE8] bg-[#FAFAF9] px-3 py-1.5 text-xs text-[#111111] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={allHistorySelected}
                    onChange={toggleSelectAllHistory}
                    className="h-3.5 w-3.5 accent-[#111111]"
                  />
                  <span>Pilih Semua</span>
                </label>
              )}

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

              {(historyYear ||
                historyMonth ||
                historyProductId ||
                historySort !== 'newest') && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setHistoryYear('');
                    setHistoryMonth('');
                    setHistoryProductId('');
                    setHistorySort('newest');
                  }}
                  className="h-8 text-xs"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Filter
                </Button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <select
              aria-label="Filter Tahun"
              value={historyYear}
              onChange={(e) => setHistoryYear(e.target.value)}
              className="h-9 rounded-2xl border border-[#EAEAE8] bg-white px-3 text-xs text-[#111111] focus:outline-none focus:ring-2 focus:ring-[#111111]/15"
            >
              <option value="">Semua Tahun</option>
              {historyYears.map((yr) => (
                <option key={yr} value={String(yr)}>
                  Tahun {yr}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter Bulan"
              value={historyMonth}
              onChange={(e) => setHistoryMonth(e.target.value)}
              className="h-9 rounded-2xl border border-[#EAEAE8] bg-white px-3 text-xs text-[#111111] focus:outline-none focus:ring-2 focus:ring-[#111111]/15"
            >
              <option value="">Semua Bulan</option>
              {MONTH_OPTIONS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter Item Produk"
              value={historyProductId}
              onChange={(e) => setHistoryProductId(e.target.value)}
              className="h-9 rounded-2xl border border-[#EAEAE8] bg-white px-3 text-xs text-[#111111] focus:outline-none focus:ring-2 focus:ring-[#111111]/15"
            >
              <option value="">Semua Item</option>
              {[...products]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>

            <select
              aria-label="Urutan Harga"
              value={historySort}
              onChange={(e) =>
                setHistorySort(
                  e.target.value as 'newest' | 'highest' | 'lowest'
                )
              }
              className="h-9 rounded-2xl border border-[#EAEAE8] bg-white px-3 text-xs text-[#111111] focus:outline-none focus:ring-2 focus:ring-[#111111]/15"
            >
              <option value="newest">Urutkan: Terbaru</option>
              <option value="highest">Urutkan: Harga Tertinggi</option>
              <option value="lowest">Urutkan: Harga Terendah</option>
            </select>
          </div>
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

          {historyLoading ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#6B6B68]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Menyaring riwayat harga...
            </div>
          ) : history.length === 0 ? (
            <p className="text-sm text-[#6B6B68]">
              Tidak ada riwayat harga yang cocok dengan filter yang dipilih.
            </p>
          ) : (
            <div className="space-y-2">
              {history.map((item) => {
                const isSelected = selectedHistoryIds.includes(item.id);
                return (
                  <label
                    key={item.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-2.5 text-xs cursor-pointer transition-colors ${
                      isSelected
                        ? 'border-[#111111] bg-[#F5F5F4]'
                        : 'border-[#EAEAE8] bg-[#FAFAF9] hover:bg-[#F5F5F4]/60'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleHistorySelect(item.id)}
                        aria-label={`Pilih riwayat harga ${item.productName}`}
                        className="h-4 w-4 accent-[#111111] shrink-0"
                      />
                      <div className="min-w-0">
                        <span className="font-semibold text-[#111111]">
                          {item.productName}
                        </span>{' '}
                        <span className="text-[#6B6B68]">/ {item.unitCode}</span>
                        <p className="text-[11px] text-[#6B6B68] tabular-nums mt-0.5">
                          Berlaku sejak {formatWibDateTime(item.effectiveFrom)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className="font-bold text-sm text-[#111111] tabular-nums">
                        {formatRupiah(item.salePriceIdr)}
                      </span>
                      <Badge variant={item.isActive ? 'success' : 'secondary'}>
                        {item.isActive ? 'Aktif' : 'Riwayat'}
                      </Badge>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Edit Price Modal */}
      {target && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#111111]/35 backdrop-blur-[1px]"
            onClick={() => !saving && setTarget(null)}
          />
          <div className="relative z-10 w-full max-w-sm rounded-3xl border border-[#EAEAE8] bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-base font-semibold text-[#111111]">
                  Ubah Harga Jual
                </h2>
                <p className="text-xs text-[#6B6B68] mt-0.5">
                  {target.productName} (per {target.unitCode})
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

            <form onSubmit={handleSavePrice} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                  Harga Jual Baru (Rp)
                </label>
                <Input
                  inputMode="numeric"
                  value={formatThousandsId(newPrice)}
                  onChange={(e) =>
                    setNewPrice(parseThousandsDigits(e.target.value))
                  }
                  className="text-lg font-bold tabular-nums"
                  required
                  disabled={saving}
                />
                <p className="text-[11px] text-[#6B6B68] mt-1 tabular-nums">
                  Harga sebelumnya: {formatRupiah(target.currentPrice)}
                </p>
              </div>

              {modalError && (
                <p className="text-xs text-[#991B1B]">{modalError}</p>
              )}

              <div className="flex justify-end gap-2">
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
                  {saving ? 'Menyimpan...' : 'Simpan Harga'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Retail Markup Percentage Modal */}
      {markupModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#111111]/35 backdrop-blur-[1px]"
            onClick={() => !savingMarkup && setMarkupModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-md rounded-3xl border border-[#EAEAE8] bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#111111]">
                  Kenaikan Harga Pembelian Eceran
                </h2>
                <p className="text-xs text-[#6B6B68] mt-0.5">
                  Berlaku untuk pembelian di bawah 1 kg / 1 satuan default pada
                  semua kategori (Ayam, Telur, Daging, Olahan, dll.) dengan
                  pembulatan ke atas ke ribuan utuh.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !savingMarkup && setMarkupModalOpen(false)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#EAEAE8]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveMarkup} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                  Persentase Kenaikan (%)
                </label>
                <Input
                  inputMode="decimal"
                  value={markupInput}
                  onChange={(e) => setMarkupInput(e.target.value)}
                  placeholder="Contoh: 10"
                  className="text-lg font-bold tabular-nums"
                  required
                  disabled={savingMarkup}
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {[
                    { val: '0', label: '0% (Tanpa Kenaikan)' },
                    { val: '5', label: '+5%' },
                    { val: '10', label: '+10%' },
                    { val: '15', label: '+15%' },
                    { val: '20', label: '+20%' },
                  ].map((p) => (
                    <button
                      key={p.val}
                      type="button"
                      onClick={() => setMarkupInput(p.val)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-medium border transition-colors ${
                        markupInput.trim() === p.val
                          ? 'bg-[#111111] text-white border-[#111111]'
                          : 'bg-[#F5F5F4] text-[#6B6B68] border-[#EAEAE8] hover:text-[#111111]'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {markupError && (
                <p className="text-xs text-[#991B1B]">{markupError}</p>
              )}

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setMarkupModalOpen(false)}
                  disabled={savingMarkup}
                >
                  Batal
                </Button>
                <Button type="submit" disabled={savingMarkup}>
                  <Check className="h-4 w-4" />
                  {savingMarkup ? 'Menyimpan...' : 'Simpan Pengaturan'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
