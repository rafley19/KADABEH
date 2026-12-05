'use client';

import * as React from 'react';
import {
  AlertCircle,
  Check,
  ImagePlus,
  Loader2,
  Package,
  Pencil,
  Plus,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, apiUploadImage, ApiClientError } from '@/lib/utils/api-client';
import { formatRupiah } from '@/lib/money';
import type { OwnerProductView } from '@/server/services/catalog.service';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';

interface CatalogMeta {
  categories: Array<{ id: string; name: string; slug: string; sortOrder: number }>;
  units: Array<{ id: string; code: string; name: string; allowDecimal: boolean }>;
  branches: Array<{ id: string; code: string; name: string }>;
}

function formatQty(val: string): string {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
}

function formatWholeMoney(val: string | number): string {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0';
  return String(Math.round(n));
}

export default function OwnerProductsPage() {
  const [products, setProducts] = React.useState<OwnerProductView[]>([]);
  const [meta, setMeta] = React.useState<CatalogMeta>({
    categories: [],
    units: [],
    branches: [],
  });
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  // Filters
  const [search, setSearch] = React.useState('');
  const [selectedCategory, setSelectedCategory] = React.useState<string>('all');

  // Add/Edit Product Modal
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editingProduct, setEditingProduct] =
    React.useState<OwnerProductView | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = React.useState(false);

  // Form fields
  const [name, setName] = React.useState('');
  const [sku, setSku] = React.useState('');
  const [categoryId, setCategoryId] = React.useState('');
  const [baseUnitId, setBaseUnitId] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [photoUrl, setPhotoUrl] = React.useState('');
  const [salePriceIdr, setSalePriceIdr] = React.useState('');
  const [initialCostWacIdr, setInitialCostWacIdr] = React.useState('');
  const [initialStockBase, setInitialStockBase] = React.useState('10');
  const [lowStockThresholdBase, setLowStockThresholdBase] = React.useState('5');
  const [isActive, setIsActive] = React.useState(true);
  const [extraUnitId, setExtraUnitId] = React.useState('');
  const [extraUnitMultiplier, setExtraUnitMultiplier] = React.useState('');
  const [extraUnitPrice, setExtraUnitPrice] = React.useState('');

  // Delete Confirmation Modal
  const [deleteTarget, setDeleteTarget] =
    React.useState<OwnerProductView | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [actionNotice, setActionNotice] = React.useState<string | null>(null);

  // Quick Add Category Modal
  const [catModalOpen, setCatModalOpen] = React.useState(false);
  const [newCatName, setNewCatName] = React.useState('');
  const [savingCat, setSavingCat] = React.useState(false);
  const [catError, setCatError] = React.useState<string | null>(null);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [metaRes, prodRes] = await Promise.all([
        apiFetch<CatalogMeta>('/api/internal/catalog/meta'),
        apiFetch<{ branchId: string; products: OwnerProductView[] }>(
          '/api/internal/owner/products'
        ),
      ]);
      setMeta(metaRes);
      setProducts(prodRes.products || []);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat daftar produk.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCreateModal = () => {
    setEditingProduct(null);
    setName('');
    setSku('');
    setCategoryId(meta.categories[0]?.id ?? '');
    const kgUnit = meta.units.find((u) => u.code === 'kg') ?? meta.units[0];
    setBaseUnitId(kgUnit?.id ?? '');
    setDescription('');
    setPhotoUrl('');
    setSalePriceIdr('');
    setInitialCostWacIdr('');
    setInitialStockBase('10');
    setLowStockThresholdBase('5');
    setIsActive(true);
    setExtraUnitId('');
    setExtraUnitMultiplier('');
    setExtraUnitPrice('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (prod: OwnerProductView) => {
    const baseOpt =
      prod.saleOptions.find((o) => o.unitId === prod.baseUnitId) ??
      prod.saleOptions[0];
    const extraOpt = prod.saleOptions.find((o) => o.unitId !== prod.baseUnitId);

    setEditingProduct(prod);
    setName(prod.name);
    setSku(prod.sku);
    setCategoryId(prod.categoryId);
    setBaseUnitId(prod.baseUnitId);
    setDescription(prod.description);
    setPhotoUrl(prod.photoUrl);
    setSalePriceIdr(baseOpt ? formatWholeMoney(baseOpt.salePriceIdr) : '');
    setInitialCostWacIdr(formatWholeMoney(prod.wacCostPerBaseUnitIdr));
    setInitialStockBase(formatQty(prod.qtyOnHandBase));
    setLowStockThresholdBase(formatQty(prod.lowStockThresholdBase));
    setIsActive(prod.isActive);
    setExtraUnitId(extraOpt?.unitId ?? '');
    setExtraUnitMultiplier(
      extraOpt ? formatQty(extraOpt.toBaseMultiplier) : ''
    );
    setExtraUnitPrice(
      extraOpt && Number(extraOpt.salePriceIdr) > 0
        ? formatWholeMoney(extraOpt.salePriceIdr)
        : ''
    );
    setFormError(null);
    setModalOpen(true);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    setFormError(null);
    try {
      const uploaded = await apiUploadImage(file, 'products');
      setPhotoUrl(uploaded.url);
    } catch (err) {
      setFormError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal mengunggah foto produk.'
      );
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleSubmitProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);

    if (!name.trim()) {
      setFormError('Nama produk wajib diisi.');
      return;
    }

    const cleanSale = salePriceIdr.replace(/[^\d]/g, '');
    if (!cleanSale) {
      setFormError('Harga jual wajib diisi.');
      return;
    }

    const extraUnits =
      extraUnitId && extraUnitMultiplier.trim()
        ? [
            {
              unitId: extraUnitId,
              toBaseMultiplier: extraUnitMultiplier.replace(',', '.').trim(),
              ...(extraUnitPrice.replace(/[^\d]/g, '')
                ? { salePriceIdr: extraUnitPrice.replace(/[^\d]/g, '') }
                : {}),
            },
          ]
        : editingProduct
          ? []
          : undefined;

    setSubmitting(true);
    try {
      if (editingProduct) {
        await apiFetch(`/api/internal/owner/products/${editingProduct.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: name.trim(),
            sku: sku.trim(),
            categoryId,
            baseUnitId,
            description: description.trim(),
            photoUrl: photoUrl.trim(),
            isActive,
            salePriceIdr: cleanSale,
            costWacIdr: initialCostWacIdr.replace(/[^\d]/g, '') || '0',
            stockQtyBase: initialStockBase.replace(',', '.').trim() || '0',
            lowStockThresholdBase:
              lowStockThresholdBase.replace(',', '.').trim() || '5',
            extraUnits,
          }),
        });
      } else {
        await apiFetch('/api/internal/owner/products', {
          method: 'POST',
          body: JSON.stringify({
            name: name.trim(),
            sku: sku.trim() || undefined,
            categoryId,
            baseUnitId,
            description: description.trim(),
            photoUrl: photoUrl.trim(),
            salePriceIdr: cleanSale,
            initialCostWacIdr: initialCostWacIdr.replace(/[^\d]/g, '') || '0',
            initialStockBase: initialStockBase.replace(',', '.').trim() || '0',
            lowStockThresholdBase:
              lowStockThresholdBase.replace(',', '.').trim() || '5',
            extraUnits,
          }),
        });
      }

      setModalOpen(false);
      await loadData();
    } catch (err) {
      setFormError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menyimpan data produk.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (prod: OwnerProductView) => {
    try {
      await apiFetch(`/api/internal/owner/products/${prod.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !prod.isActive }),
      });
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal mengubah status produk.'
      );
    }
  };

  const handleConfirmDeleteProduct = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setErrorMsg(null);
    setActionNotice(null);
    try {
      const res = await apiFetch<{
        id: string;
        name: string;
        mode: 'deleted' | 'archived';
      }>(`/api/internal/owner/products/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      setActionNotice(
        res.mode === 'archived'
          ? `Produk "${res.name}" diarsipkan & dihapus dari katalog aktif karena sudah memiliki riwayat transaksi/pembelian.`
          : `Produk "${res.name}" berhasil dihapus permanen.`
      );
      if (editingProduct?.id === deleteTarget.id) {
        setModalOpen(false);
        setEditingProduct(null);
      }
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menghapus produk.'
      );
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingCat || !newCatName.trim()) return;
    setSavingCat(true);
    setCatError(null);
    try {
      await apiFetch('/api/internal/owner/categories', {
        method: 'POST',
        body: JSON.stringify({ name: newCatName.trim() }),
      });
      setNewCatName('');
      setCatModalOpen(false);
      await loadData();
    } catch (err) {
      setCatError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menambahkan kategori.'
      );
    } finally {
      setSavingCat(false);
    }
  };

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory !== 'all' && p.categoryId !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.categoryName.toLowerCase().includes(q)
      );
    });
  }, [products, search, selectedCategory]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#6B6B68]">
            Katalog Penjualan
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111111] mt-1">
            Manajemen{' '}
            <span className="font-serif italic font-normal">Produk</span>
          </h1>
          <p className="text-sm text-[#6B6B68] mt-1">
            Tambahkan produk ayam, telur, atau olahan yang ingin dijual. Produk
            aktif langsung muncul di layar Kasir.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setCatError(null);
              setCatModalOpen(true);
            }}
          >
            <Tag className="h-4 w-4" />
            Kategori Baru
          </Button>
          <Button type="button" onClick={openCreateModal}>
            <Plus className="h-4 w-4" />
            Tambah Produk
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <Card className="p-4 space-y-3">
        <div className="relative">
          <Search className="h-4 w-4 text-[#9A9A95] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama produk atau SKU..."
            className="pl-10"
          />
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
              selectedCategory === 'all'
                ? 'bg-[#111111] text-white'
                : 'bg-[#F5F5F4] text-[#6B6B68] hover:text-[#111111]'
            }`}
          >
            Semua ({products.length})
          </button>
          {meta.categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.id)}
              className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
                selectedCategory === cat.id
                  ? 'bg-[#111111] text-white'
                  : 'bg-[#F5F5F4] text-[#6B6B68] hover:text-[#111111]'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>
      </Card>

      {errorMsg && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {actionNotice && (
        <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-[#D1FAE5] bg-[#ECFDF5] px-4 py-3 text-sm text-[#065F46]">
          <div className="flex items-start gap-2">
            <Check className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{actionNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="text-xs font-medium underline underline-offset-2 shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Product Grid */}
      {loading ? (
        <Card className="p-12 flex items-center justify-center gap-2 text-sm text-[#6B6B68]">
          <Loader2 className="h-4 w-4 animate-spin" />
          Memuat katalog produk...
        </Card>
      ) : filtered.length === 0 ? (
        <Card className="p-12 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F5F5F4] border border-[#EAEAE8]">
            <Package className="h-5 w-5 text-[#6B6B68]" />
          </div>
          <div>
            <p className="text-base font-semibold text-[#111111]">
              Belum ada produk terdaftar
            </p>
            <p className="text-sm text-[#6B6B68] mt-1">
              Klik <strong>Tambah Produk</strong> untuk mulai memasukkan daftar
              ayam, telur, dan item dagangan Anda.
            </p>
          </div>
          <Button type="button" onClick={openCreateModal}>
            <Plus className="h-4 w-4" />
            Tambah Produk Pertama
          </Button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((prod) => {
            const defaultOpt = prod.saleOptions[0];
            const salePrice = Number(defaultOpt?.salePriceIdr ?? 0);
            const costWac = Number(prod.wacCostPerBaseUnitIdr ?? 0);
            const estMargin = salePrice - costWac;

            return (
              <Card
                key={prod.id}
                className={`p-4 flex flex-col justify-between gap-4 transition-opacity ${
                  prod.isActive ? '' : 'opacity-65'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start gap-3">
                    {prod.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={prod.photoUrl}
                        alt={prod.name}
                        className="h-16 w-16 shrink-0 rounded-2xl object-cover border border-[#EAEAE8] bg-[#FAFAF9]"
                      />
                    ) : (
                      <div className="h-16 w-16 shrink-0 rounded-2xl border border-[#EAEAE8] bg-[#F5F5F4] flex items-center justify-center text-lg font-serif italic text-[#6B6B68]">
                        {prod.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Badge variant="secondary">{prod.categoryName}</Badge>
                        {!prod.isActive && (
                          <Badge variant="danger">Nonaktif</Badge>
                        )}
                      </div>
                      <h3 className="text-sm font-semibold text-[#111111] mt-1 truncate">
                        {prod.name}
                      </h3>
                      <p className="text-[11px] text-[#9A9A95] tabular-nums">
                        SKU: {prod.sku} • Dasar: {prod.baseUnitCode}
                      </p>
                    </div>
                  </div>

                  {prod.description && (
                    <p className="text-xs text-[#6B6B68] line-clamp-2">
                      {prod.description}
                    </p>
                  )}

                  {/* Pricing & Margin (Owner Only!) */}
                  <div className="grid grid-cols-2 gap-2 rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] p-3 text-xs tabular-nums">
                    <div>
                      <p className="text-[10px] text-[#6B6B68]">
                        Harga Jual / {defaultOpt?.unitCode ?? prod.baseUnitCode}
                      </p>
                      <p className="font-bold text-[#111111] mt-0.5">
                        {formatRupiah(salePrice)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-[#6B6B68]">
                        Modal (WAC) / {prod.baseUnitCode}
                      </p>
                      <p className="font-semibold text-[#111111] mt-0.5">
                        {formatRupiah(costWac)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-[#6B6B68]">Stok Cabang</p>
                      <p className="font-semibold text-[#111111] mt-0.5">
                        {formatQty(prod.qtyOnHandBase)} {prod.baseUnitCode}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-[#6B6B68]">Est. Margin</p>
                      <p
                        className={`font-semibold mt-0.5 ${
                          estMargin >= 0 ? 'text-[#166534]' : 'text-[#991B1B]'
                        }`}
                      >
                        {formatRupiah(estMargin)}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#EAEAE8]">
                  <Badge
                    variant={
                      prod.stockStatus === 'habis'
                        ? 'danger'
                        : prod.stockStatus === 'menipis'
                          ? 'warning'
                          : 'success'
                    }
                  >
                    {prod.stockStatus === 'habis'
                      ? 'Stok Habis'
                      : prod.stockStatus === 'menipis'
                        ? 'Stok Menipis'
                        : 'Stok Aman'}
                  </Badge>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => openEditModal(prod)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Ubah
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => void handleToggleActive(prod)}
                    >
                      {prod.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setDeleteTarget(prod)}
                      className="text-[#991B1B] hover:bg-[#FEF2F2] hover:text-[#991B1B]"
                      title="Hapus produk"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Modal Tambah / Edit Produk */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#111111]/35 backdrop-blur-[1px]"
            onClick={() => !submitting && setModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-3xl border border-[#EAEAE8] bg-white p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-lg font-semibold text-[#111111]">
                  {editingProduct ? 'Ubah Informasi Produk' : 'Tambah Produk Baru'}
                </h2>
                <p className="text-xs text-[#6B6B68] mt-0.5">
                  {editingProduct
                    ? 'Ubah seluruh informasi produk, foto, harga jual, modal, stok, atau satuan.'
                    : 'Produk langsung tersedia di katalog Kasir setelah disimpan.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !submitting && setModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#EAEAE8] text-[#6B6B68] hover:text-[#111111]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitProduct} className="space-y-4">
              {/* Photo Upload */}
              <div className="flex items-center gap-4">
                {photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={photoUrl}
                    alt="Preview"
                    className="h-16 w-16 rounded-2xl object-cover border border-[#EAEAE8]"
                  />
                ) : (
                  <div className="h-16 w-16 rounded-2xl border border-dashed border-[#D4D4D0] bg-[#FAFAF9] flex items-center justify-center text-[#9A9A95]">
                    <ImagePlus className="h-5 w-5" />
                  </div>
                )}
                <div className="flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-[#EAEAE8] bg-[#FAFAF9] px-3.5 py-1.5 text-xs font-medium text-[#111111] hover:bg-[#F0F0ED]">
                      {uploadingPhoto ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Mengunggah...
                        </>
                      ) : (
                        <>
                          <ImagePlus className="h-3.5 w-3.5" />
                          {photoUrl ? 'Ganti Foto Produk' : 'Upload Foto (Opsional)'}
                        </>
                      )}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        disabled={uploadingPhoto || submitting}
                        onChange={handlePhotoUpload}
                      />
                    </label>
                    {photoUrl && (
                      <button
                        type="button"
                        disabled={uploadingPhoto || submitting}
                        onClick={() => setPhotoUrl('')}
                        className="inline-flex items-center gap-1 rounded-full border border-[#FEE2E2] bg-[#FEF2F2] px-3 py-1.5 text-xs font-medium text-[#991B1B] hover:bg-[#FEE2E2]"
                      >
                        <Trash2 className="h-3 w-3" />
                        Hapus Foto
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-[#9A9A95]">
                    JPG/PNG/WebP (otomatis dikompresi). Boleh dikosongkan.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                    Nama Produk *
                  </label>
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Contoh: Ayam Broiler Utuh, Telur Ayam Negeri"
                    required
                    disabled={submitting}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                    Kategori *
                  </label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    disabled={submitting}
                    className="h-11 w-full rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-3.5 text-sm text-[#111111] focus:border-[#111111] focus:bg-white focus:outline-none"
                  >
                    {meta.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                    {editingProduct ? 'SKU Produk' : 'SKU (Kosongkan = Otomatis)'}
                  </label>
                  <Input
                    value={sku}
                    onChange={(e) => setSku(e.target.value.toUpperCase())}
                    placeholder="Contoh: AYM-001"
                    disabled={submitting}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                    Satuan Dasar *
                  </label>
                  <select
                    value={baseUnitId}
                    onChange={(e) => setBaseUnitId(e.target.value)}
                    disabled={submitting}
                    className="h-11 w-full rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-3.5 text-sm text-[#111111] focus:border-[#111111] focus:bg-white focus:outline-none"
                  >
                    {meta.units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.code})
                        {u.allowDecimal ? ' — bisa desimal' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                    Harga Jual per Satuan Dasar (Rp) *
                  </label>
                  <Input
                    inputMode="numeric"
                    value={salePriceIdr}
                    onChange={(e) =>
                      setSalePriceIdr(e.target.value.replace(/[^\d]/g, ''))
                    }
                    placeholder="38000"
                    className="tabular-nums"
                    required
                    disabled={submitting}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                    {editingProduct ? 'Harga Modal / HPP (Rp)' : 'Harga Modal / HPP Awal (Rp)'}
                  </label>
                  <Input
                    inputMode="numeric"
                    value={initialCostWacIdr}
                    onChange={(e) =>
                      setInitialCostWacIdr(e.target.value.replace(/[^\d]/g, ''))
                    }
                    placeholder="32000"
                    className="tabular-nums"
                    disabled={submitting}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                      {editingProduct ? 'Stok Saat Ini' : 'Stok Awal'}
                    </label>
                    <Input
                      inputMode="decimal"
                      value={initialStockBase}
                      onChange={(e) => setInitialStockBase(e.target.value)}
                      placeholder="20"
                      className="tabular-nums"
                      disabled={submitting}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                      Batas Menipis
                    </label>
                    <Input
                      inputMode="decimal"
                      value={lowStockThresholdBase}
                      onChange={(e) => setLowStockThresholdBase(e.target.value)}
                      placeholder="5"
                      className="tabular-nums"
                      disabled={submitting}
                    />
                  </div>
                </div>
              </div>

              {editingProduct && (
                <label className="flex items-center justify-between rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-4 py-3 cursor-pointer">
                  <div>
                    <p className="text-xs font-semibold text-[#111111]">
                      Status Produk Aktif
                    </p>
                    <p className="text-[11px] text-[#6B6B68]">
                      Jika nonaktif, produk disembunyikan dari layar Kasir.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    disabled={submitting}
                    className="h-4 w-4 accent-[#111111]"
                  />
                </label>
              )}

              {/* Optional Secondary Unit Conversion */}
              <div className="rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] p-3.5 space-y-2.5">
                <p className="text-xs font-semibold text-[#111111]">
                  Satuan Jual Tambahan (Opsional)
                </p>
                <p className="text-[11px] text-[#6B6B68]">
                  Contoh: Produk dasar <strong>butir</strong>, tambah satuan{' '}
                  <strong>tray</strong> dengan konversi <strong>30</strong>{' '}
                  butir per tray.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <select
                    value={extraUnitId}
                    onChange={(e) => setExtraUnitId(e.target.value)}
                    disabled={submitting}
                    className="h-10 rounded-xl border border-[#EAEAE8] bg-white px-3 text-xs text-[#111111]"
                  >
                    <option value="">Tidak ada</option>
                    {meta.units
                      .filter((u) => u.id !== baseUnitId)
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({u.code})
                        </option>
                      ))}
                  </select>
                  <Input
                    value={extraUnitMultiplier}
                    onChange={(e) => setExtraUnitMultiplier(e.target.value)}
                    placeholder="Isi dlm satuan dasar"
                    className="h-10 text-xs tabular-nums bg-white"
                    disabled={!extraUnitId || submitting}
                  />
                  <Input
                    value={extraUnitPrice}
                    onChange={(e) =>
                      setExtraUnitPrice(e.target.value.replace(/[^\d]/g, ''))
                    }
                    placeholder="Harga khusus (opsional)"
                    className="h-10 text-xs tabular-nums bg-white"
                    disabled={!extraUnitId || submitting}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                  Deskripsi Singkat (Opsional)
                </label>
                <Input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Contoh: Segar potong pagi, bersih tanpa jeroan"
                  disabled={submitting}
                />
              </div>

              {formError && (
                <div className="flex items-start gap-2 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <div>
                  {editingProduct && (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setDeleteTarget(editingProduct)}
                      disabled={submitting}
                      className="text-[#991B1B] hover:bg-[#FEF2F2] hover:text-[#991B1B]"
                    >
                      <Trash2 className="h-4 w-4" />
                      Hapus Produk
                    </Button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setModalOpen(false)}
                    disabled={submitting}
                  >
                    Batal
                  </Button>
                  <Button type="submit" disabled={submitting || uploadingPhoto}>
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Menyimpan...
                      </>
                    ) : (
                      <>
                        <Check className="h-4 w-4" />
                        {editingProduct ? 'Simpan Perubahan' : 'Simpan Produk'}
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Tambah Kategori */}
      {catModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#111111]/35 backdrop-blur-[1px]"
            onClick={() => !savingCat && setCatModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-sm rounded-3xl border border-[#EAEAE8] bg-white p-6 shadow-xl space-y-4">
            <h2 className="text-base font-semibold text-[#111111]">
              Tambah Kategori Produk
            </h2>
            <form onSubmit={handleCreateCategory} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                  Nama Kategori
                </label>
                <Input
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="Contoh: Ayam Kampung, Bumbu Dapur"
                  required
                  disabled={savingCat}
                />
              </div>

              {catError && (
                <p className="text-xs text-[#991B1B]">{catError}</p>
              )}

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCatModalOpen(false)}
                  disabled={savingCat}
                >
                  Batal
                </Button>
                <Button type="submit" disabled={savingCat || !newCatName.trim()}>
                  {savingCat ? 'Menyimpan...' : 'Tambah'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus Produk */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#111111]/40 backdrop-blur-[1px]"
            onClick={() => !deleting && setDeleteTarget(null)}
          />
          <div className="relative z-10 w-full max-w-md rounded-3xl border border-[#EAEAE8] bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#FEF2F2] text-[#991B1B]">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-[#111111]">
                  Hapus Produk &ldquo;{deleteTarget.name}&rdquo;?
                </h2>
                <p className="text-xs text-[#6B6B68] mt-1 leading-relaxed">
                  Produk yang belum pernah masuk transaksi atau pembelian akan
                  dihapus permanen. Jika sudah memiliki riwayat transaksi, produk
                  akan diarsipkan dan disembunyikan dari katalog agar laporan
                  keuangan tetap akurat.
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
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
                onClick={() => void handleConfirmDeleteProduct()}
                disabled={deleting}
                className="bg-[#991B1B] text-white hover:bg-[#7F1D1D]"
              >
                {deleting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Menghapus...
                  </>
                ) : (
                  <>
                    <Trash2 className="h-4 w-4" />
                    Ya, Hapus Produk
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
