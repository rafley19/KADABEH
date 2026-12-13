'use client';

import * as React from 'react';
import {
  AlertCircle,
  Check,
  Loader2,
  Pencil,
  Percent,
  Plus,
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
  targetProductId: string | null;
  targetProductName: string | null;
  targetUnitCode: string | null;
  minQtyBase: string | null;
  maxUses: number | null;
  usedCount: number;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
  createdAt: string;
}

interface ProductOption {
  id: string;
  name: string;
  sku: string;
  baseUnitCode: string;
}

export default function OwnerDiscountsPage() {
  const [discounts, setDiscounts] = React.useState<DiscountRow[]>([]);
  const [productsList, setProductsList] = React.useState<ProductOption[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const [modalOpen, setModalOpen] = React.useState(false);
  const [editingDiscount, setEditingDiscount] =
    React.useState<DiscountRow | null>(null);
  const [name, setName] = React.useState('');
  const [code, setCode] = React.useState('');
  const [discountType, setDiscountType] = React.useState<'fixed' | 'percentage'>(
    'fixed'
  );
  const [value, setValue] = React.useState('');
  const [targetProductId, setTargetProductId] = React.useState('');
  const [minQtyBase, setMinQtyBase] = React.useState('');
  const [maxUses, setMaxUses] = React.useState('');
  const [isActive, setIsActive] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [actionNotice, setActionNotice] = React.useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] =
    React.useState<DiscountRow | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [res, prodRes] = await Promise.all([
        apiFetch<{ discounts: DiscountRow[] }>('/api/internal/owner/discounts'),
        apiFetch<{ products: ProductOption[] }>('/api/internal/owner/products'),
      ]);
      setDiscounts(res.discounts || []);
      setProductsList(prodRes.products || []);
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

  const openCreateModal = () => {
    setEditingDiscount(null);
    setName('');
    setCode('');
    setDiscountType('fixed');
    setValue('');
    setTargetProductId(productsList[0]?.id ?? '');
    setMinQtyBase('');
    setMaxUses('');
    setIsActive(true);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (d: DiscountRow) => {
    setEditingDiscount(d);
    setName(d.name);
    setCode(d.code);
    setDiscountType(d.discountType);
    setValue(
      d.discountType === 'fixed'
        ? parseThousandsDigits(String(Math.round(Number(d.value))))
        : String(Number(d.value))
    );
    setTargetProductId(d.targetProductId ?? '');
    setMinQtyBase(
      d.minQtyBase ? String(Number(d.minQtyBase)) : ''
    );
    setMaxUses(d.maxUses !== null ? String(d.maxUses) : '');
    setIsActive(d.isActive);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveDiscount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);
    setActionNotice(null);
    setSaving(true);
    try {
      const cleanMinQty = minQtyBase.replace(',', '.').trim();
      const payload = {
        name: name.trim(),
        code: code.trim().toUpperCase(),
        discountType,
        value: value.replace(/[^\d.]/g, ''),
        targetProductId: targetProductId || null,
        minQtyBase: cleanMinQty || null,
        maxUses: maxUses ? Number(maxUses) : null,
        isActive,
      };
      if (editingDiscount) {
        await apiFetch(`/api/internal/owner/discounts/${editingDiscount.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setActionNotice(`Diskon ${payload.code} berhasil diperbarui.`);
      } else {
        await apiFetch('/api/internal/owner/discounts', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setActionNotice(`Kode diskon ${payload.code} berhasil ditambahkan.`);
      }
      setModalOpen(false);
      setEditingDiscount(null);
      setName('');
      setCode('');
      setValue('');
      setMaxUses('');
      await loadData();
    } catch (err) {
      setFormError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menyimpan data diskon.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDiscount = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setErrorMsg(null);
    setActionNotice(null);
    try {
      const res = await apiFetch<{
        id: string;
        code: string;
        mode: 'deleted' | 'archived';
      }>(`/api/internal/owner/discounts/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      setActionNotice(
        res.mode === 'archived'
          ? `Diskon ${res.code} pernah dipakai pada transaksi sehingga diarsipkan dan dinonaktifkan dari kasir.`
          : `Diskon ${res.code} berhasil dihapus permanen.`
      );
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Gagal menghapus diskon.'
      );
    } finally {
      setDeleting(false);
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
        <Button type="button" onClick={openCreateModal}>
          <Plus className="h-4 w-4" />
          Buat Kode Diskon
        </Button>
      </div>

      {actionNotice && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#BBF7D0] bg-[#DCFCE7]/50 px-4 py-3 text-sm text-[#166534]">
          <span>{actionNotice}</span>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="text-xs underline"
          >
            Tutup
          </button>
        </div>
      )}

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
                      Produk:{' '}
                      <strong>
                        {d.targetProductName
                          ? `${d.targetProductName}${d.minQtyBase ? ` (min. ${Number(d.minQtyBase)} ${d.targetUnitCode || ''})` : ''}`
                          : 'Semua Produk'}
                      </strong>{' '}
                      • Potongan:{' '}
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

                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => openEditModal(d)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Ubah
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void handleToggle(d)}
                    >
                      {d.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setDeleteTarget(d)}
                      className="text-[#991B1B] border-[#FECACA] hover:bg-[#FEF2F2]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Hapus
                    </Button>
                  </div>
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
                {editingDiscount ? 'Edit Kode Diskon' : 'Buat Kode Diskon Baru'}
              </h2>
              <button
                type="button"
                onClick={() => !saving && setModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#EAEAE8]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveDiscount} className="space-y-3.5">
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
                  Produk Target Diskon (Per Item)
                </label>
                <select
                  value={targetProductId}
                  onChange={(e) => setTargetProductId(e.target.value)}
                  disabled={saving}
                  className="h-11 w-full rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-3 text-sm"
                >
                  <option value="">Berlaku untuk Semua Item</option>
                  {productsList.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.baseUnitCode})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                    Minimal Beli (
                    {productsList.find((p) => p.id === targetProductId)
                      ?.baseUnitCode || 'Satuan Dasar'}
                    )
                  </label>
                  <Input
                    inputMode="decimal"
                    value={minQtyBase}
                    onChange={(e) => setMinQtyBase(e.target.value)}
                    placeholder="Contoh: 2 (opsional)"
                    className="tabular-nums"
                    disabled={saving}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                    Batas Kuota (Kosong = Unlimited)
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
              </div>

              {editingDiscount && (
                <label className="flex items-center gap-2 text-xs text-[#111111] cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="h-4 w-4 rounded"
                    disabled={saving}
                  />
                  Diskon aktif dan tersedia di dropdown Kasir POS
                </label>
              )}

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
                  {saving
                    ? 'Menyimpan...'
                    : editingDiscount
                      ? 'Simpan Perubahan'
                      : 'Simpan Diskon'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#111111]/35"
            onClick={() => !deleting && setDeleteTarget(null)}
          />
          <div className="relative z-10 w-full max-w-sm rounded-3xl border border-[#EAEAE8] bg-white p-6 shadow-xl space-y-4">
            <h2 className="text-base font-semibold text-[#111111]">
              Hapus Kode Diskon?
            </h2>
            <p className="text-xs text-[#6B6B68] leading-relaxed">
              Kode diskon <strong>{deleteTarget.code}</strong> ({deleteTarget.name})
              {deleteTarget.usedCount > 0
                ? ' sudah pernah dipakai di riwayat transaksi sehingga akan diarsipkan & disembunyikan dari daftar aktif.'
                : ' belum pernah dipakai dan akan dihapus permanen.'}
            </p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
              >
                Batal
              </Button>
              <Button
                type="button"
                onClick={() => void handleDeleteDiscount()}
                disabled={deleting}
                className="bg-[#991B1B] hover:bg-[#7F1D1D] text-white"
              >
                <Trash2 className="h-4 w-4" />
                {deleting ? 'Menghapus...' : 'Ya, Hapus'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
