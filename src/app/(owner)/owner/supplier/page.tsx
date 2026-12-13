'use client';

import * as React from 'react';
import {
  AlertCircle,
  Check,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/utils/api-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface SupplierRow {
  id: string;
  name: string;
  phone: string;
  contactPerson: string;
  address: string;
  notes: string;
  isActive: boolean;
}

export default function OwnerSuppliersPage() {
  const [suppliers, setSuppliers] = React.useState<SupplierRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const [modalOpen, setModalOpen] = React.useState(false);
  const [editingSupplier, setEditingSupplier] =
    React.useState<SupplierRow | null>(null);
  const [name, setName] = React.useState('');
  const [contactPerson, setContactPerson] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [address, setAddress] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [isActive, setIsActive] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [actionNotice, setActionNotice] = React.useState<string | null>(null);
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [bulkDeleteOpen, setBulkDeleteOpen] = React.useState(false);
  const [deletingBulk, setDeletingBulk] = React.useState(false);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ suppliers: SupplierRow[] }>(
        '/api/internal/owner/suppliers'
      );
      setSuppliers(res.suppliers || []);
      setSelectedIds([]);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat daftar supplier.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCreateModal = () => {
    setEditingSupplier(null);
    setName('');
    setContactPerson('');
    setPhone('');
    setAddress('');
    setNotes('');
    setIsActive(true);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (s: SupplierRow) => {
    setEditingSupplier(s);
    setName(s.name);
    setContactPerson(s.contactPerson || '');
    setPhone(s.phone || '');
    setAddress(s.address || '');
    setNotes(s.notes || '');
    setIsActive(s.isActive);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setFormError(null);
    setActionNotice(null);
    try {
      const payload = {
        name: name.trim(),
        contactPerson: contactPerson.trim(),
        phone: phone.trim(),
        address: address.trim(),
        notes: notes.trim(),
        isActive,
      };
      if (editingSupplier) {
        await apiFetch(`/api/internal/owner/suppliers/${editingSupplier.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setActionNotice(`Data supplier "${payload.name}" berhasil diperbarui.`);
      } else {
        await apiFetch('/api/internal/owner/suppliers', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setActionNotice(`Supplier "${payload.name}" berhasil ditambahkan.`);
      }
      setModalOpen(false);
      setEditingSupplier(null);
      setName('');
      setContactPerson('');
      setPhone('');
      setAddress('');
      setNotes('');
      await loadData();
    } catch (err) {
      setFormError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menyimpan supplier.'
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
    suppliers.length > 0 && selectedIds.length === suppliers.length;

  const toggleSelectAll = () => {
    setSelectedIds(allSelected ? [] : suppliers.map((s) => s.id));
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0 || deletingBulk) return;
    setDeletingBulk(true);
    setErrorMsg(null);
    setActionNotice(null);
    try {
      const res = await apiFetch<{ deletedCount: number }>(
        '/api/internal/owner/suppliers/bulk-delete',
        {
          method: 'POST',
          body: JSON.stringify({ ids: selectedIds }),
        }
      );
      setBulkDeleteOpen(false);
      setActionNotice(`${res.deletedCount} supplier berhasil dihapus.`);
      await loadData();
    } catch (err) {
      setBulkDeleteOpen(false);
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menghapus supplier terpilih.'
      );
    } finally {
      setDeletingBulk(false);
    }
  };

  const handleToggle = async (s: SupplierRow) => {
    try {
      await apiFetch(`/api/internal/owner/suppliers/${s.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !s.isActive }),
      });
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal mengubah status supplier.'
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#6B6B68]">
            Pemasok Ayam &amp; Telur
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111111] mt-1">
            Manajemen{' '}
            <span className="font-bold">Supplier</span>
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
            Tambah Supplier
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
            <Truck className="h-4 w-4" />
            Daftar Supplier
          </CardTitle>
          {suppliers.length > 0 && (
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
              Memuat supplier...
            </div>
          ) : suppliers.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#6B6B68]">
              Belum ada supplier terdaftar. Tambahkan pemasok peternakan/agen
              Anda terlebih dahulu.
            </p>
          ) : (
            <div className="divide-y divide-[#EAEAE8]">
              {suppliers.map((s) => (
                <div
                  key={s.id}
                  className="py-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(s.id)}
                      onChange={() => toggleSelectId(s.id)}
                      aria-label={`Pilih supplier ${s.name}`}
                      className="mt-1 h-4 w-4 accent-[#111111]"
                    />
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-[#111111]">
                          {s.name}
                        </span>
                        <Badge variant={s.isActive ? 'success' : 'secondary'}>
                          {s.isActive ? 'Aktif' : 'Nonaktif'}
                        </Badge>
                      </div>
                      <p className="text-xs text-[#6B6B68]">
                        {[s.contactPerson, s.phone, s.address]
                          .filter(Boolean)
                          .join(' • ') || 'Tanpa detail kontak'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => openEditModal(s)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Ubah
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void handleToggle(s)}
                    >
                      {s.isActive ? 'Nonaktifkan' : 'Aktifkan'}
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
                {editingSupplier ? 'Edit Supplier' : 'Tambah Supplier Baru'}
              </h2>
              <button
                type="button"
                onClick={() => !saving && setModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#EAEAE8]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSupplier} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                  Nama Supplier / Peternakan *
                </label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: Peternakan Berkah Jaya"
                  required
                  disabled={saving}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                    Nama Kontak
                  </label>
                  <Input
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                    placeholder="Pak Hendra"
                    disabled={saving}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                    No. Telepon
                  </label>
                  <Input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0812..."
                    disabled={saving}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                  Alamat
                </label>
                <Input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Alamat kandang / agen"
                  disabled={saving}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                  Catatan
                </label>
                <Input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Pengiriman tiap subuh"
                  disabled={saving}
                />
              </div>

              {editingSupplier && (
                <label className="flex items-center gap-2 text-xs text-[#111111] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="h-4 w-4 accent-[#111111]"
                    disabled={saving}
                  />
                  Supplier aktif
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
                    : editingSupplier
                      ? 'Simpan Perubahan'
                      : 'Simpan'}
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
              Hapus {selectedIds.length} Supplier Terpilih?
            </h2>
            <p className="text-xs text-[#6B6B68] leading-relaxed">
              Supplier yang belum pernah tercatat di riwayat pembelian akan dihapus
              permanen. Supplier yang masih terhubung dengan riwayat pembelian tidak
              dapat dihapus sebelum riwayat pembeliannya dihapus.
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
