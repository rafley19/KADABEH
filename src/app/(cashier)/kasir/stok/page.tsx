'use client';

import * as React from 'react';
import { AlertCircle, Boxes, Loader2, Search } from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/utils/api-client';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface CashierStockRow {
  productId: string;
  sku: string;
  productName: string;
  categoryName: string;
  unitCode: string;
  qtyOnHandBase: string;
  lowStockThresholdBase: string;
  status: 'habis' | 'menipis' | 'aman';
}

function formatQty(val: string): string {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
}

export default function CashierStockPage() {
  const [items, setItems] = React.useState<CashierStockRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [search, setSearch] = React.useState('');

  React.useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const res = await apiFetch<{ items: CashierStockRow[] }>(
          '/api/internal/cashier/inventory'
        );
        if (!active) return;
        setItems(res.items || []);
      } catch (err) {
        if (!active) return;
        setErrorMsg(
          err instanceof ApiClientError
            ? err.message
            : 'Gagal memuat saldo stok cabang.'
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
    if (!q) return items;
    return items.filter(
      (i) =>
        i.productName.toLowerCase().includes(q) ||
        i.sku.toLowerCase().includes(q) ||
        i.categoryName.toLowerCase().includes(q)
    );
  }, [items, search]);

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#6B6B68]">
          Informasi Kasir • Baca Saja
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-[#111111] mt-1">
          Stok{' '}
          <span className="font-serif italic font-normal">Cabang</span>
        </h1>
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

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Boxes className="h-4 w-4" />
            Ketersediaan Stok Saat Ini
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#6B6B68]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Memuat stok...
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
                    <th className="pb-2.5 font-medium">Kategori</th>
                    <th className="pb-2.5 font-medium text-right">Sisa Stok</th>
                    <th className="pb-2.5 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAEAE8]">
                  {filtered.map((item) => (
                    <tr key={item.productId}>
                      <td className="py-3 pr-3">
                        <p className="font-semibold text-[#111111]">
                          {item.productName}
                        </p>
                        <p className="text-xs text-[#9A9A95] tabular-nums">
                          {item.sku}
                        </p>
                      </td>
                      <td className="py-3 pr-3">
                        <Badge variant="secondary">{item.categoryName}</Badge>
                      </td>
                      <td className="py-3 pr-3 text-right font-bold tabular-nums text-[#111111]">
                        {formatQty(item.qtyOnHandBase)} {item.unitCode}
                      </td>
                      <td className="py-3 text-right">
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
                              : 'Tersedia'}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
