'use client';

import * as React from 'react';
import {
  AlertCircle,
  Check,
  Loader2,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/utils/api-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface EmployeeRow {
  id: string;
  displayName: string;
  phone: string;
  notes: string;
  isActive: boolean;
  branchId: string;
  branchName: string;
  userRole: string;
}

interface BranchOpt {
  id: string;
  code: string;
  name: string;
}

export default function OwnerEmployeesPage() {
  const [employees, setEmployees] = React.useState<EmployeeRow[]>([]);
  const [branches, setBranches] = React.useState<BranchOpt[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const [modalOpen, setModalOpen] = React.useState(false);
  const [editingEmployee, setEditingEmployee] =
    React.useState<EmployeeRow | null>(null);
  const [displayName, setDisplayName] = React.useState('');
  const [branchId, setBranchId] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [isActive, setIsActive] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = React.useState<EmployeeRow | null>(
    null
  );
  const [deleting, setDeleting] = React.useState(false);
  const [actionNotice, setActionNotice] = React.useState<string | null>(null);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{
        employees: EmployeeRow[];
        branches: BranchOpt[];
      }>('/api/internal/owner/employees');
      setEmployees(res.employees || []);
      setBranches(res.branches || []);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat daftar karyawan.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCreateModal = () => {
    setEditingEmployee(null);
    setDisplayName('');
    setBranchId(branches[0]?.id ?? '');
    setPhone('');
    setNotes('');
    setIsActive(true);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (emp: EmployeeRow) => {
    setEditingEmployee(emp);
    setDisplayName(emp.displayName);
    setBranchId(emp.branchId);
    setPhone(emp.phone || '');
    setNotes(emp.notes || '');
    setIsActive(emp.isActive);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setFormError(null);
    setActionNotice(null);
    try {
      if (editingEmployee) {
        await apiFetch(`/api/internal/owner/employees/${editingEmployee.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            displayName: displayName.trim(),
            branchId,
            phone: phone.trim(),
            notes: notes.trim(),
            isActive,
          }),
        });
        setActionNotice(
          `Data karyawan "${displayName.trim()}" berhasil diperbarui dan disinkronkan ke Manajemen Cabang.`
        );
      } else {
        await apiFetch('/api/internal/owner/employees', {
          method: 'POST',
          body: JSON.stringify({
            displayName: displayName.trim(),
            branchId,
            phone: phone.trim(),
            notes: notes.trim(),
          }),
        });
        setActionNotice(
          `Karyawan "${displayName.trim()}" berhasil ditambahkan.`
        );
      }
      setModalOpen(false);
      setEditingEmployee(null);
      setDisplayName('');
      setPhone('');
      setNotes('');
      await loadData();
    } catch (err) {
      setFormError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menyimpan data karyawan.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setErrorMsg(null);
    setActionNotice(null);
    try {
      const res = await apiFetch<{
        id: string;
        displayName: string;
        mode: 'deleted' | 'archived';
      }>(`/api/internal/owner/employees/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      setActionNotice(
        res.mode === 'archived'
          ? `Karyawan "${res.displayName}" dihapus dari daftar aktif (diarsipkan). Seluruh catatan transaksi lama atas namanya tetap utuh.`
          : `Karyawan "${res.displayName}" berhasil dihapus permanen.`
      );
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menghapus karyawan.'
      );
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleToggle = async (emp: EmployeeRow) => {
    try {
      await apiFetch(`/api/internal/owner/employees/${emp.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !emp.isActive }),
      });
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal mengubah status karyawan.'
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#6B6B68]">
            Daftar PIC Kasir per Cabang
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111111] mt-1">
            Manajemen{' '}
            <span className="font-bold">Karyawan</span>
          </h1>
          <p className="text-sm text-[#6B6B68] mt-1">
            Karyawan aktif tampil sebagai pilihan PIC saat sesi kasir dibuka.
            Untuk mengganti PIN bersama cabang, buka menu Manajemen Cabang.
          </p>
        </div>
        <Button type="button" onClick={openCreateModal}>
          <Plus className="h-4 w-4" />
          Tambah Karyawan / PIC
        </Button>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {actionNotice && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#D1FAE5] bg-[#ECFDF5] px-4 py-3 text-sm text-[#065F46]">
          <span>{actionNotice}</span>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="text-xs font-medium underline underline-offset-2 shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {!loading &&
        (() => {
          const ownerDefaults = employees.filter((e) => e.userRole === 'owner');
          if (ownerDefaults.length === 0) return null;
          return (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <ShieldCheck className="h-4 w-4" />
                  Akses Default Owner (Semua Cabang)
                </CardTitle>
                <p className="text-xs text-[#6B6B68]">
                  Akun Owner secara default otomatis memiliki akses penuh ke
                  seluruh cabang tanpa perlu didaftarkan di menu Karyawan.
                  Kelola akun Owner melalui menu Pengaturan.
                </p>
              </CardHeader>
              <CardContent>
                <div className="divide-y divide-[#EAEAE8] rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-4">
                  {ownerDefaults.map((own) => (
                    <div
                      key={own.id}
                      className="py-3 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[#111111]">
                            {own.displayName}
                          </span>
                          <Badge variant="default">
                            Default • Semua Cabang
                          </Badge>
                          <Badge variant="success">Aktif</Badge>
                        </div>
                        {own.phone && (
                          <p className="text-xs text-[#6B6B68] tabular-nums">
                            {own.phone}
                          </p>
                        )}
                      </div>
                      <span className="text-[11px] text-[#6B6B68]">
                        Akses otomatis via PIN Owner
                      </span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          );
        })()}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-4 w-4" />
            Daftar PIC Kasir / Karyawan
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#6B6B68]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Memuat daftar karyawan...
            </div>
          ) : (() => {
            const staffOnly = employees.filter((e) => e.userRole !== 'owner');
            if (staffOnly.length === 0) {
              return (
                <p className="py-8 text-center text-sm text-[#6B6B68]">
                  Belum ada karyawan cabang terdaftar. Klik{' '}
                  <strong>Tambah Karyawan / PIC</strong> untuk menambahkan staf
                  kasir.
                </p>
              );
            }
            return (
              <div className="divide-y divide-[#EAEAE8]">
                {staffOnly.map((emp) => (
                  <div
                    key={emp.id}
                    className="py-3.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-[#111111]">
                          {emp.displayName}
                        </span>
                        <Badge variant="secondary">{emp.branchName}</Badge>
                        <Badge variant={emp.isActive ? 'success' : 'danger'}>
                          {emp.isActive ? 'Aktif' : 'Nonaktif'}
                        </Badge>
                      </div>
                      <p className="text-xs text-[#6B6B68]">
                        {[emp.phone, emp.notes].filter(Boolean).join(' • ') ||
                          'PIC Kasir Aktif'}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openEditModal(emp)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Ubah
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void handleToggle(emp)}
                      >
                        {emp.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setDeleteTarget(emp)}
                        className="px-2.5 border-[#FEE2E2] text-[#991B1B] hover:bg-[#FEF2F2] hover:text-[#991B1B]"
                        title="Hapus karyawan"
                        aria-label={`Hapus ${emp.displayName}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            );
          })()}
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
                {editingEmployee
                  ? 'Ubah Data & Lokasi Kerja Karyawan'
                  : 'Tambah Karyawan / PIC Kasir'}
              </h2>
              <button
                type="button"
                onClick={() => !saving && setModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#EAEAE8]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                  Nama Lengkap / Panggilan PIC *
                </label>
                <Input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Contoh: Siti Rahma"
                  required
                  disabled={saving}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                  Cabang Tugas *
                </label>
                <select
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="h-11 w-full rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-3 text-sm"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                  No. HP (Opsional)
                </label>
                <Input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0812..."
                  disabled={saving}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                  Catatan (Opsional)
                </label>
                <Input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Shift Pagi"
                  disabled={saving}
                />
              </div>

              {editingEmployee && (
                <label className="flex items-center justify-between rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-3.5 py-2.5 cursor-pointer">
                  <div>
                    <p className="text-xs font-semibold text-[#111111]">
                      Status Karyawan Aktif
                    </p>
                    <p className="text-[11px] text-[#6B6B68]">
                      Jika nonaktif, nama tidak tampil di pilihan PIC kasir.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    disabled={saving}
                    className="h-4 w-4 accent-[#111111]"
                  />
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
                    : editingEmployee
                      ? 'Simpan Perubahan'
                      : 'Simpan Karyawan'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus Karyawan */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#111111]/45 backdrop-blur-[1px]"
            onClick={() => !deleting && setDeleteTarget(null)}
          />
          <div className="relative z-10 w-full max-w-md rounded-3xl border border-[#EAEAE8] bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#FEF2F2] text-[#991B1B]">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-[#111111]">
                  Hapus Karyawan &ldquo;{deleteTarget.displayName}&rdquo;?
                </h2>
                <p className="text-xs text-[#6B6B68] mt-1 leading-relaxed">
                  Karyawan akan dihapus dari daftar Manajemen Karyawan,
                  Manajemen Cabang, dan pilihan PIC Kasir. Jika karyawan pernah
                  mencatat transaksi (misal resign),{' '}
                  <strong>
                    seluruh transaksi lama atas namanya tetap tampil utuh
                  </strong>{' '}
                  di catatan transaksi dan laporan keuangan.
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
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
                onClick={() => void handleConfirmDelete()}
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
                    Ya, Hapus Karyawan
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
