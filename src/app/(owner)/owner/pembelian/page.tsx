'use client';

import * as React from 'react';
import {
  AlertCircle,
  Building2,
  Check,
  CheckCircle2,
  ImagePlus,
  Loader2,
  PackageCheck,
  Pencil,
  Plus,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, apiUploadImage, ApiClientError } from '@/lib/utils/api-client';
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
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface PurchaseRow {
  id: string;
  purchaseNumber: string;
  branchName: string;
  supplierName: string;
  purchaseDate: string;
  totalIdr: string;
  paymentMethod: string;
  paymentStatus: string;
  receiveStatus: string;
  proofUrl: string;
  notes: string;
}

interface SupplierOpt {
  id: string;
  name: string;
  isActive: boolean;
}

interface PurchaseLine {
  productId: string;
  unitId: string;
  qtyInput: string;
  unitCostInputIdr: string;
}

interface BranchOption {
  id: string;
  code: string;
  name: string;
}

export default function OwnerPurchasesPage() {
  const [branches, setBranches] = React.useState<BranchOption[]>([]);
  const [selectedBranchId, setSelectedBranchId] = React.useState('');
  const [purchases, setPurchases] = React.useState<PurchaseRow[]>([]);
  const [suppliers, setSuppliers] = React.useState<SupplierOpt[]>([]);
  const [products, setProducts] = React.useState<OwnerProductView[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [actingId, setActingId] = React.useState<string | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editingPurchaseId, setEditingPurchaseId] = React.useState<
    string | null
  >(null);
  const [editingPurchaseNumber, setEditingPurchaseNumber] = React.useState('');
  const [loadingEditId, setLoadingEditId] = React.useState<string | null>(null);
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [bulkDeleteOpen, setBulkDeleteOpen] = React.useState(false);
  const [deletingBulk, setDeletingBulk] = React.useState(false);
  const [actionNotice, setActionNotice] = React.useState<string | null>(null);
  const [supplierId, setSupplierId] = React.useState('');
  const [paymentMethod, setPaymentMethod] = React.useState<
    'cash' | 'bank_transfer' | 'qris'
  >('cash');
  const [paymentStatus, setPaymentStatus] = React.useState<
    'paid' | 'unpaid' | 'partial'
  >('paid');
  const [receiveImmediately, setReceiveImmediately] = React.useState(true);
  const [notes, setNotes] = React.useState('');
  const [proofUrl, setProofUrl] = React.useState('');
  const [uploadingProof, setUploadingProof] = React.useState(false);
  const [lines, setLines] = React.useState<PurchaseLine[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);

  const loadData = React.useCallback(async (branchIdOverride?: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const targetBranch = branchIdOverride ?? selectedBranchId;
      const prodUrl = targetBranch
        ? `/api/internal/owner/products?branchId=${encodeURIComponent(targetBranch)}`
        : '/api/internal/owner/products';
      const [branchRes, poRes, supRes, prodRes] = await Promise.all([
        apiFetch<{
          activeBranchId: string;
          branches: BranchOption[];
        }>('/api/internal/owner/active-branch'),
        apiFetch<{ purchases: PurchaseRow[] }>('/api/internal/owner/purchases'),
        apiFetch<{ suppliers: SupplierOpt[] }>('/api/internal/owner/suppliers'),
        apiFetch<{ products: OwnerProductView[] }>(prodUrl),
      ]);
      if (branchRes.branches) {
        setBranches(branchRes.branches);
      }
      if (!targetBranch && branchRes.activeBranchId) {
        setSelectedBranchId(branchRes.activeBranchId);
      }
      setPurchases(poRes.purchases || []);
      setSelectedIds([]);
      setSuppliers((supRes.suppliers || []).filter((s) => s.isActive));
      setProducts(prodRes.products || []);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat data pembelian.'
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

  const openCreateModal = () => {
    setEditingPurchaseId(null);
    setEditingPurchaseNumber('');
    setSupplierId(suppliers[0]?.id ?? '');
    setPaymentMethod('cash');
    setPaymentStatus('paid');
    setReceiveImmediately(true);
    setNotes('');
    setProofUrl('');
    setFormError(null);
    const first = products[0];
    setLines(
      first?.saleOptions[0]
        ? [
            {
              productId: first.id,
              unitId: first.saleOptions[0].unitId,
              qtyInput: '10',
              unitCostInputIdr: String(
                Math.round(Number(first.wacCostPerBaseUnitIdr || 0))
              ),
            },
          ]
        : []
    );
    setModalOpen(true);
  };

  const addLine = () => {
    const first = products[0];
    if (!first?.saleOptions[0]) return;
    setLines((prev) => [
      ...prev,
      {
        productId: first.id,
        unitId: first.saleOptions[0].unitId,
        qtyInput: '10',
        unitCostInputIdr: String(
          Math.round(Number(first.wacCostPerBaseUnitIdr || 0))
        ),
      },
    ]);
  };

  const handleUploadProof = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingProof(true);
    try {
      const res = await apiUploadImage(file, 'purchase-proofs');
      setProofUrl(res.url);
    } catch (err) {
      setFormError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal mengunggah foto nota pembelian.'
      );
    } finally {
      setUploadingProof(false);
      e.target.value = '';
    }
  };

  const openEditModal = async (po: PurchaseRow) => {
    if (loadingEditId) return;
    setLoadingEditId(po.id);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{
        purchase: {
          id: string;
          purchaseNumber: string;
          supplierId: string;
          paymentMethod: 'cash' | 'bank_transfer' | 'qris';
          paymentStatus: 'unpaid' | 'partial' | 'paid';
          proofUrl: string;
          notes: string;
          items: Array<{
            productId: string;
            unitId: string;
            qtyInput: string;
            unitCostInputIdr: string;
          }>;
        };
      }>(`/api/internal/owner/purchases/${po.id}`);
      const d = res.purchase;
      setEditingPurchaseId(d.id);
      setEditingPurchaseNumber(d.purchaseNumber);
      setSupplierId(d.supplierId);
      setPaymentMethod(d.paymentMethod);
      setPaymentStatus(d.paymentStatus);
      setProofUrl(d.proofUrl || '');
      setNotes(d.notes || '');
      setLines(
        d.items.map((it) => ({
          productId: it.productId,
          unitId: it.unitId,
          qtyInput: String(Number(it.qtyInput)),
          unitCostInputIdr: String(Math.round(Number(it.unitCostInputIdr || 0))),
        }))
      );
      setFormError(null);
      setModalOpen(true);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat detail pembelian.'
      );
    } finally {
      setLoadingEditId(null);
    }
  };

  const handleSavePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);
    setActionNotice(null);
    if (!supplierId) {
      setFormError('Pilih supplier terlebih dahulu (tambahkan di menu Supplier).');
      return;
    }
    if (lines.length === 0) {
      setFormError('Tambahkan minimal 1 barang pembelian.');
      return;
    }

    setSaving(true);
    try {
      const cleanItems = lines.map((l) => ({
        productId: l.productId,
        unitId: l.unitId,
        qtyInput: l.qtyInput.replace(',', '.'),
        unitCostInputIdr: l.unitCostInputIdr.replace(/[^\d]/g, '') || '0',
      }));
      if (editingPurchaseId) {
        await apiFetch(`/api/internal/owner/purchases/${editingPurchaseId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            supplierId,
            paymentMethod,
            paymentStatus,
            proofUrl,
            notes: notes.trim(),
            items: cleanItems,
          }),
        });
        setActionNotice(
          `Pembelian ${editingPurchaseNumber} berhasil diperbarui.`
        );
      } else {
        await apiFetch('/api/internal/owner/purchases', {
          method: 'POST',
          body: JSON.stringify({
            branchId: selectedBranchId || undefined,
            supplierId,
            paymentMethod,
            paymentStatus,
            receiveImmediately,
            proofUrl,
            notes: notes.trim(),
            items: cleanItems,
          }),
        });
        setActionNotice('Pembelian stok baru berhasil dicatat.');
      }
      setModalOpen(false);
      setEditingPurchaseId(null);
      await loadData();
    } catch (err) {
      setFormError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menyimpan data pembelian.'
      );
    } finally {
      setSaving(false);
    }
  };

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const allSelected =
    purchases.length > 0 && selectedIds.length === purchases.length;

  const toggleSelectAll = () => {
    setSelectedIds(allSelected ? [] : purchases.map((p) => p.id));
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0 || deletingBulk) return;
    setDeletingBulk(true);
    setErrorMsg(null);
    setActionNotice(null);
    try {
      const res = await apiFetch<{ deletedCount: number }>(
        '/api/internal/owner/purchases/bulk-delete',
        {
          method: 'POST',
          body: JSON.stringify({ ids: selectedIds }),
        }
      );
      setBulkDeleteOpen(false);
      setActionNotice(
        `${res.deletedCount} riwayat pembelian berhasil dihapus dan stok terkait telah disesuaikan.`
      );
      await loadData();
    } catch (err) {
      setBulkDeleteOpen(false);
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menghapus riwayat pembelian terpilih.'
      );
    } finally {
      setDeletingBulk(false);
    }
  };

  const handleReceive = async (id: string) => {
    setActingId(id);
    try {
      await apiFetch(`/api/internal/owner/purchases/${id}/receive`, {
        method: 'POST',
      });
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menerima barang pembelian.'
      );
    } finally {
      setActingId(null);
    }
  };

  const handleMarkPaid = async (id: string) => {
    setActingId(id);
    try {
      await apiFetch(`/api/internal/owner/purchases/${id}/mark-paid`, {
        method: 'POST',
      });
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memperbarui status pembayaran.'
      );
    } finally {
      setActingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#6B6B68]">
            Stok Masuk &amp; Kalkulasi HPP (WAC)
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111111] mt-1">
            Pembelian{' '}
            <span className="font-bold">Stok</span>
          </h1>
          <p className="text-sm text-[#6B6B68] mt-1">
            Saat barang ditandai diterima, stok bertambah otomatis dan Harga
            Modal Rata-Rata Tertimbang (WAC) dihitung ulang secara presisi.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {branches.length > 0 && (
            <div className="flex items-center gap-2 rounded-full border border-[#EAEAE8] bg-white px-3.5 py-2">
              <Building2 className="h-4 w-4 text-[#6B6B68] shrink-0" />
              <select
                value={selectedBranchId}
                onChange={(e) => void handleSelectBranch(e.target.value)}
                aria-label="Pilih cabang pembelian"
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
          {selectedIds.length > 0 && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setBulkDeleteOpen(true)}
              className="text-[#991B1B] border-[#FECACA] hover:bg-[#FEF2F2]"
            >
              <Trash2 className="h-4 w-4" />
              Hapus Terpilih ({selectedIds.length})
            </Button>
          )}
          <Button type="button" onClick={openCreateModal}>
            <Plus className="h-4 w-4" />
            Catat Pembelian
          </Button>
        </div>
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
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            <ShoppingBag className="h-4 w-4" />
            Riwayat Pembelian Supplier
          </CardTitle>
          {purchases.length > 0 && (
            <label className="flex items-center gap-2 text-xs font-medium text-[#6B6B68] cursor-pointer">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={toggleSelectAll}
                className="h-4 w-4 accent-[#111111]"
              />
              Pilih Semua
            </label>
          )}
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#6B6B68]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Memuat pembelian...
            </div>
          ) : purchases.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#6B6B68]">
              Belum ada pembelian tercatat.
            </p>
          ) : (
            <div className="divide-y divide-[#EAEAE8]">
              {purchases.map((po) => (
                <div
                  key={po.id}
                  className="py-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(po.id)}
                      onChange={() => toggleSelectId(po.id)}
                      aria-label={`Pilih pembelian ${po.purchaseNumber}`}
                      className="mt-1 h-4 w-4 accent-[#111111]"
                    />
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-[#111111] tabular-nums">
                          {po.purchaseNumber}
                        </span>
                        <span className="text-sm font-medium text-[#111111]">
                          {po.supplierName}
                        </span>
                        <Badge
                          variant={
                            po.receiveStatus === 'received'
                              ? 'success'
                              : 'warning'
                          }
                        >
                          {po.receiveStatus === 'received'
                            ? 'Diterima (Stok & WAC Updated)'
                            : 'Menunggu Terima'}
                        </Badge>
                        <Badge
                          variant={
                            po.paymentStatus === 'paid' ? 'success' : 'secondary'
                          }
                        >
                          {po.paymentStatus === 'paid' ? 'Lunas' : po.paymentStatus}
                        </Badge>
                      </div>
                      <p className="text-xs text-[#6B6B68] tabular-nums">
                        {formatWibDateTime(po.purchaseDate)} • {po.branchName}
                        {po.notes ? ` • ${po.notes}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-[#111111] tabular-nums mr-1">
                      {formatRupiah(po.totalIdr)}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void openEditModal(po)}
                      disabled={loadingEditId === po.id || actingId === po.id}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      {loadingEditId === po.id ? 'Memuat...' : 'Ubah'}
                    </Button>
                    {po.receiveStatus !== 'received' && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void handleReceive(po.id)}
                        disabled={actingId === po.id}
                      >
                        <PackageCheck className="h-3.5 w-3.5" />
                        Terima Barang
                      </Button>
                    )}
                    {po.paymentStatus !== 'paid' && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void handleMarkPaid(po.id)}
                        disabled={actingId === po.id}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Lunas
                      </Button>
                    )}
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
          <div className="relative z-10 w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-3xl border border-[#EAEAE8] bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#111111]">
                {editingPurchaseId
                  ? `Edit Pembelian ${editingPurchaseNumber}`
                  : 'Catat Pembelian Baru'}
              </h2>
              <button
                type="button"
                onClick={() => !saving && setModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#EAEAE8]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSavePurchase} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                    Supplier *
                  </label>
                  <select
                    value={supplierId}
                    onChange={(e) => setSupplierId(e.target.value)}
                    className="h-11 w-full rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-3 text-sm"
                  >
                    {suppliers.length === 0 ? (
                      <option value="">Belum ada supplier</option>
                    ) : (
                      suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))
                    )}
                  </select>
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
                    <option value="cash">Tunai</option>
                    <option value="bank_transfer">Transfer Bank</option>
                    <option value="qris">QRIS</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                    Status Bayar
                  </label>
                  <select
                    value={paymentStatus}
                    onChange={(e) =>
                      setPaymentStatus(
                        e.target.value as 'paid' | 'unpaid' | 'partial'
                      )
                    }
                    className="h-11 w-full rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-3 text-sm"
                  >
                    <option value="paid">Lunas</option>
                    <option value="unpaid">Belum Bayar (Tempo)</option>
                    <option value="partial">DP / Sebagian</option>
                  </select>
                </div>
              </div>

              {/* Lines */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-[#111111]">
                    Daftar Barang Masuk
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={addLine}
                    disabled={products.length === 0}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Tambah Baris
                  </Button>
                </div>

                {lines.map((line, idx) => {
                  const prod = products.find((p) => p.id === line.productId);
                  return (
                    <div
                      key={idx}
                      className="grid grid-cols-12 gap-2 items-center rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] p-2.5"
                    >
                      <select
                        value={line.productId}
                        onChange={(e) => {
                          const p = products.find((x) => x.id === e.target.value);
                          setLines((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    productId: e.target.value,
                                    unitId: p?.saleOptions[0]?.unitId ?? '',
                                  }
                                : x
                            )
                          );
                        }}
                        className="col-span-4 h-9 rounded-xl border border-[#EAEAE8] bg-white px-2 text-xs"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>

                      <select
                        value={line.unitId}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, unitId: e.target.value } : x
                            )
                          )
                        }
                        className="col-span-2 h-9 rounded-xl border border-[#EAEAE8] bg-white px-2 text-xs"
                      >
                        {(prod?.saleOptions || []).map((o) => (
                          <option key={o.unitId} value={o.unitId}>
                            {o.unitCode}
                          </option>
                        ))}
                      </select>

                      <Input
                        value={line.qtyInput}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, qtyInput: e.target.value } : x
                            )
                          )
                        }
                        placeholder="Qty"
                        className="col-span-2 h-9 text-xs tabular-nums bg-white"
                      />

                      <Input
                        inputMode="numeric"
                        value={formatThousandsId(line.unitCostInputIdr)}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    unitCostInputIdr: parseThousandsDigits(
                                      e.target.value
                                    ),
                                  }
                                : x
                            )
                          )
                        }
                        placeholder="Harga beli/satuan"
                        className="col-span-3 h-9 text-xs tabular-nums bg-white"
                      />

                      <button
                        type="button"
                        onClick={() =>
                          setLines((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="col-span-1 flex justify-center text-[#9A9A95] hover:text-[#991B1B]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {!editingPurchaseId && (
                <label className="flex items-center gap-2.5 text-xs text-[#111111] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={receiveImmediately}
                    onChange={(e) => setReceiveImmediately(e.target.checked)}
                    className="h-4 w-4 rounded accent-[#111111]"
                  />
                  <span>
                    Langsung terima barang sekarang (otomatis tambah stok &amp;
                    hitung ulang HPP WAC)
                  </span>
                </label>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <Input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Catatan nota / surat jalan"
                  disabled={saving}
                />
                <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-[#EAEAE8] bg-[#FAFAF9] px-3 py-2.5 text-xs font-medium text-[#111111]">
                  <ImagePlus className="h-4 w-4" />
                  {uploadingProof
                    ? 'Mengunggah...'
                    : proofUrl
                      ? 'Nota Terunggah ✓'
                      : 'Upload Foto Nota (Opsional)'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={uploadingProof || saving}
                    onChange={handleUploadProof}
                  />
                </label>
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
                <Button type="submit" disabled={saving || uploadingProof}>
                  <Check className="h-4 w-4" />
                  {saving
                    ? 'Menyimpan...'
                    : editingPurchaseId
                      ? 'Simpan Perubahan'
                      : 'Simpan Pembelian'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {bulkDeleteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#111111]/35"
            onClick={() => !deletingBulk && setBulkDeleteOpen(false)}
          />
          <div className="relative z-10 w-full max-w-sm rounded-3xl border border-[#EAEAE8] bg-white p-6 shadow-xl space-y-4">
            <h2 className="text-base font-semibold text-[#111111]">
              Hapus {selectedIds.length} Pembelian Terpilih?
            </h2>
            <p className="text-xs text-[#6B6B68] leading-relaxed">
              Riwayat pembelian yang sudah diterima stoknya akan otomatis menarik
              kembali penambahan stok cabang terkait dan mencatat mutasi
              penyesuaian.
            </p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setBulkDeleteOpen(false)}
                disabled={deletingBulk}
              >
                Batal
              </Button>
              <Button
                type="button"
                onClick={() => void handleBulkDelete()}
                disabled={deletingBulk}
                className="bg-[#991B1B] hover:bg-[#7F1D1D] text-white"
              >
                <Trash2 className="h-4 w-4" />
                {deletingBulk ? 'Menghapus...' : 'Ya, Hapus'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
