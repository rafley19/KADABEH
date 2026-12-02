'use client';

import * as React from 'react';
import { AlertCircle, Loader2, Search, Tag } from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/utils/api-client';
import { formatRupiah } from '@/lib/money';
import type { CashierProductView } from '@/server/services/catalog.service';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default function CashierPricesPage() {
  const [products, setProducts] = React.useState<CashierProductView[]>([]);
  const [categories, setCategories] = React.useState<
    Array<{ id: string; name: string }>
  >([]);
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [search, setSearch] = React.useState('');
  const [selectedCat, setSelectedCat] = React.useState('all');

  React.useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const res = await apiFetch<{
          products: CashierProductView[];
          categories: Array<{ id: string; name: string }>;
        }>('/api/internal/cashier/products');
        if (!active) return;
        setProducts(res.products || []);
        setCategories(res.categories || []);
      } catch (err) {
        if (!active) return;
        setErrorMsg(
          err instanceof ApiClientError
            ? err.message
            : 'Gagal memuat daftar harga produk.'
        );
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCat !== 'all' && p.categoryId !== selectedCat) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.categoryName.toLowerCase().includes(q)
      );
    });
  }, [products, search, selectedCat]);

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#6B6B68]">
          Informasi Kasir • Baca Saja
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-[#111111] mt-1">
          Daftar Harga{' '}
          <span className="font-serif italic font-normal">Produk</span>
        </h1>
      </div>

      <Card className="p-4 space-y-3">
        <div className="relative">
          <Search className="h-4 w-4 text-[#9A9A95] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama ayam, telur, atau SKU..."
            className="pl-10"
          />
        </div>
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedCat('all')}
            className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
              selectedCat === 'all'
                ? 'bg-[#111111] text-white'
                : 'bg-[#F5F5F4] text-[#6B6B68]'
            }`}
          >
            Semua
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setSelectedCat(c.id)}
              className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
                selectedCat === c.id
                  ? 'bg-[#111111] text-white'
                  : 'bg-[#F5F5F4] text-[#6B6B68]'
              }`}
            >
              {c.name}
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
            <Tag className="h-4 w-4" />
            Harga Jual Berlaku
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#6B6B68]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Memuat harga produk...
            </div>
          ) : filtered.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#6B6B68]">
              Belum ada produk aktif.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#EAEAE8] text-xs text-[#6B6B68]">
                    <th className="pb-2.5 font-medium">Produk</th>
                    <th className="pb-2.5 font-medium">Kategori</th>
                    <th className="pb-2.5 font-medium">Satuan</th>
                    <th className="pb-2.5 font-medium text-right">Harga Jual</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAEAE8]">
                  {filtered.flatMap((prod) =>
                    prod.saleOptions.map((opt) => (
                      <tr key={`${prod.id}-${opt.unitId}`}>
                        <td className="py-3 pr-3">
                          <p className="font-semibold text-[#111111]">
                            {prod.name}
                          </p>
                          <p className="text-xs text-[#9A9A95] tabular-nums">
                            {prod.sku}
                          </p>
                        </td>
                        <td className="py-3 pr-3">
                          <Badge variant="secondary">{prod.categoryName}</Badge>
                        </td>
                        <td className="py-3 pr-3 text-[#6B6B68]">
                          per {opt.unitName} ({opt.unitCode})
                        </td>
                        <td className="py-3 text-right font-bold text-[#111111] tabular-nums">
                          {formatRupiah(opt.salePriceIdr)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
