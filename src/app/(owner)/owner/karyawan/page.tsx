'use client';

import * as React from 'react';
import { AlertCircle, Check, Loader2, Plus, Users, X } from 'lucide-react';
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
  const [displayName, setDisplayName] = React.useState('');
  const [branchId, setBranchId] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);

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

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setFormError(null);
    try {
      await apiFetch('/api/internal/owner/employees', {
        method: 'POST',
        body: JSON.stringify({
          displayName: displayName.trim(),
          branchId,
          phone: phone.trim(),
          notes: notes.trim(),
        }),
      });
      setModalOpen(false);
      setDisplayName('');
      setPhone('');
      setNotes('');
      await loadData();
    } catch (err) {
      setFormError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menambah karyawan.'
      );
    } finally {
      setSaving(false);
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
            <span className="font-serif italic font-normal">Karyawan</span>
          </h1>
          <p className="text-sm text-[#6B6B68] mt-1">
            Karyawan aktif tampil sebagai pilihan PIC saat sesi kasir dibuka.
            Untuk mengganti PIN bersama cabang, buka menu Manajemen Cabang.
          </p>
        </div>
        <Button
          type="button"
          onClick={() => {
            setBranchId(branches[0]?.id ?? '');
            setFormError(null);
            setModalOpen(true);
          }}
        >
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

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-4 w-4" />
            Daftar PIC Kasir
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#6B6B68]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Memuat daftar karyawan...
            </div>
          ) : (
            <div className="divide-y divide-[#EAEAE8]">
              {employees.map((emp) => (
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

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void handleToggle(emp)}
                  >
                    {emp.isActive ? 'Nonaktifkan' : 'Aktifkan'}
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
                Tambah Karyawan / PIC Kasir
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
                  {saving ? 'Menyimpan...' : 'Simpan Karyawan'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
