'use client';

import * as React from 'react';
import { AlertCircle, Check, Loader2, Percent, Plus, X } from 'lucide-react';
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
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface DiscountRow {
  id: string;
  name: string;
  code: string;
  discountType: 'fixed' | 'percentage';
  value: string;
  maxUses: number | null;
  usedCount: number;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
  createdAt: string;
}

export default function OwnerDiscountsPage() {
  const [discounts, setDiscounts] = React.useState<DiscountRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const [modalOpen, setModalOpen] = React.useState(false);
  const [name, setName] = React.useState('');
  const [code, setCode] = React.useState('');
  const [discountType, setDiscountType] = React.useState<'fixed' | 'percentage'>(
    'fixed'
  );
  const [value, setValue] = React.useState('');
  const [maxUses, setMaxUses] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ discounts: DiscountRow[] }>(
        '/api/internal/owner/discounts'
      );
      setDiscounts(res.discounts || []);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat kode diskon.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);
    setSaving(true);
    try {
      await apiFetch('/api/internal/owner/discounts', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          code: code.trim().toUpperCase(),
          discountType,
          value: value.replace(/[^\d.]/g, ''),
          maxUses: maxUses ? Number(maxUses) : null,
        }),
      });
      setModalOpen(false);
      setName('');
      setCode('');
      setValue('');
      setMaxUses('');
      await loadData();
    } catch (err) {
      setFormError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal membuat kode diskon.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (d: DiscountRow) => {
    try {
      await apiFetch(`/api/internal/owner/discounts/${d.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !d.isActive }),
      });
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal mengubah status diskon.'
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#6B6B68]">
            Promo &amp; Voucher Kasir
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111111] mt-1">
            Manajemen{' '}
            <span className="font-bold">Diskon</span>
          </h1>
          <p className="text-sm text-[#6B6B68] mt-1">
            Buat kode diskon yang bisa digunakan kasir di layar POS dengan
            validasi kuota otomatis di server.
          </p>
        </div>
        <Button
          type="button"
          onClick={() => {
            setFormError(null);
            setModalOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
          Buat Kode Diskon
        </Button>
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
            <Percent className="h-4 w-4" />
            Daftar Kode Diskon
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#6B6B68]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Memuat kode diskon...
            </div>
          ) : discounts.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#6B6B68]">
              Belum ada kode diskon. Klik <strong>Buat Kode Diskon</strong> untuk
              menambahkan promo.
            </p>
          ) : (
            <div className="divide-y divide-[#EAEAE8]">
              {discounts.map((d) => (
                <div
                  key={d.id}
                  className="py-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold text-[#111111] bg-[#F5F5F4] border border-[#EAEAE8] rounded-lg px-2 py-0.5">
                        {d.code}
                      </span>
                      <span className="text-sm font-semibold text-[#111111]">
                        {d.name}
                      </span>
                      <Badge variant={d.isActive ? 'success' : 'secondary'}>
                        {d.isActive ? 'Aktif' : 'Nonaktif'}
                      </Badge>
                    </div>
                    <p className="text-xs text-[#6B6B68] tabular-nums">
                      Potongan:{' '}
                      <strong>
                        {d.discountType === 'percentage'
                          ? `${Number(d.value)}%`
                          : formatRupiah(d.value)}
                      </strong>{' '}
                      • Terpakai: {d.usedCount}
                      {d.maxUses ? ` / ${d.maxUses}` : ' (tanpa batas)'} • Dibuat{' '}
                      {formatWibDateTime(d.createdAt)}
                    </p>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void handleToggle(d)}
                  >
                    {d.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                  </Button>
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
                Buat Kode Diskon Baru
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
                  Nama Promo *
                </label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: Promo Jumat Berkah"
                  required
                  disabled={saving}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                  Kode Diskon *
                </label>
                <Input
                  value={code}
                  onChange={(e) =>
                    setCode(e.target.value.toUpperCase().replace(/\s+/g, ''))
                  }
                  placeholder="JUMAT5RB"
                  required
                  disabled={saving}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                    Tipe Potongan
                  </label>
                  <select
                    value={discountType}
                    onChange={(e) => {
                      const nextType = e.target.value as 'fixed' | 'percentage';
                      setDiscountType(nextType);
                      if (nextType === 'fixed') {
                        setValue((prev) => parseThousandsDigits(prev));
                      }
                    }}
                    className="h-11 w-full rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-3 text-sm"
                  >
                    <option value="fixed">Nominal (Rp)</option>
                    <option value="percentage">Persentase (%)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                    Nilai ({discountType === 'percentage' ? '%' : 'Rp'}) *
                  </label>
                  <Input
                    inputMode={discountType === 'fixed' ? 'numeric' : 'decimal'}
                    value={
                      discountType === 'fixed'
                        ? formatThousandsId(value)
                        : value
                    }
                    onChange={(e) =>
                      setValue(
                        discountType === 'fixed'
                          ? parseThousandsDigits(e.target.value)
                          : e.target.value
                      )
                    }
                    placeholder={discountType === 'percentage' ? '10' : '5.000'}
                    className="tabular-nums"
                    required
                    disabled={saving}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                  Batas Kuota Pemakaian (Kosongkan = Unlimited)
                </label>
                <Input
                  inputMode="numeric"
                  value={maxUses}
                  onChange={(e) =>
                    setMaxUses(e.target.value.replace(/[^\d]/g, ''))
                  }
                  placeholder="Contoh: 50"
                  className="tabular-nums"
                  disabled={saving}
                />
              </div>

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
                <Button type="submit" disabled={saving}>
                  <Check className="h-4 w-4" />
                  {saving ? 'Menyimpan...' : 'Simpan Diskon'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
