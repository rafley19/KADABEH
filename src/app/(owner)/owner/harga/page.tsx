'use client';

import * as React from 'react';
import {
  AlertCircle,
  Check,
  History,
  Loader2,
  Pencil,
  Percent,
  Search,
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

export default function OwnerPricesPage() {
  const [products, setProducts] = React.useState<OwnerProductView[]>([]);
  const [history, setHistory] = React.useState<PriceHistoryItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [search, setSearch] = React.useState('');
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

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
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{
        products: OwnerProductView[];
        history: PriceHistoryItem[];
        retailMarkupPercent?: number;
      }>('/api/internal/owner/prices');
      setProducts(res.products || []);
      setHistory(res.history || []);
      if (typeof res.retailMarkupPercent === 'number') {
        setRetailMarkupPercent(res.retailMarkupPercent);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat daftar harga produk.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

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
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <History className="h-4 w-4" />
            Riwayat Perubahan Harga Terbaru
          </CardTitle>
        </CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <p className="text-sm text-[#6B6B68]">Belum ada riwayat harga.</p>
          ) : (
            <div className="space-y-2">
              {history.slice(0, 20).map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-4 py-2.5 text-xs"
                >
                  <div>
                    <span className="font-semibold text-[#111111]">
                      {item.productName}
                    </span>{' '}
                    <span className="text-[#6B6B68]">/ {item.unitCode}</span>
                    <p className="text-[11px] text-[#6B6B68] tabular-nums mt-0.5">
                      Berlaku sejak {formatWibDateTime(item.effectiveFrom)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="font-bold text-sm text-[#111111] tabular-nums">
                      {formatRupiah(item.salePriceIdr)}
                    </span>
                    <Badge variant={item.isActive ? 'success' : 'secondary'}>
                      {item.isActive ? 'Aktif' : 'Riwayat'}
                    </Badge>
                  </div>
                </div>
              ))}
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
