'use client';

import * as React from 'react';
import {
  AlertCircle,
  Building2,
  Check,
  KeyRound,
  Loader2,
  MapPin,
  Navigation,
  Plus,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/utils/api-client';
import { readBestBrowserGpsPosition } from '@/lib/geo/browser-gps';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface BranchEmployeeBrief {
  id: string;
  displayName: string;
  isActive: boolean;
  userRole: string;
}

interface AllEmployeeOption {
  id: string;
  displayName: string;
  branchId: string;
  branchName: string;
  isActive: boolean;
  userRole: string;
}

interface BranchRow {
  id: string;
  code: string;
  name: string;
  address: string;
  phone: string;
  latitude: string;
  longitude: string;
  radiusMeters: number;
  maxGpsAccuracyMeters: number;
  allowNegativeStock: boolean;
  isActive: boolean;
  hasActiveEmployeePin: boolean;
  employees?: BranchEmployeeBrief[];
}

export default function OwnerBranchesPage() {
  const [branches, setBranches] = React.useState<BranchRow[]>([]);
  const [allEmployees, setAllEmployees] = React.useState<AllEmployeeOption[]>(
    []
  );
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  // Edit GPS / Config Modal
  const [editTarget, setEditTarget] = React.useState<BranchRow | null>(null);
  const [editCode, setEditCode] = React.useState('');
  const [editName, setEditName] = React.useState('');
  const [editLat, setEditLat] = React.useState('');
  const [editLng, setEditLng] = React.useState('');
  const [editRadius, setEditRadius] = React.useState('50');
  const [editAccuracy, setEditAccuracy] = React.useState('600');
  const [gpsStatusNote, setGpsStatusNote] = React.useState<string | null>(null);
  const [editAllowNeg, setEditAllowNeg] = React.useState(false);
  const [editAddress, setEditAddress] = React.useState('');
  const [editAssignedEmpIds, setEditAssignedEmpIds] = React.useState<string[]>(
    []
  );
  const [savingEdit, setSavingEdit] = React.useState(false);
  const [editError, setEditError] = React.useState<string | null>(null);
  const [locatingGps, setLocatingGps] = React.useState(false);

  // Rotate Branch PIN Modal
  const [pinTarget, setPinTarget] = React.useState<BranchRow | null>(null);
  const [newBranchPin, setNewBranchPin] = React.useState('');
  const [savingPin, setSavingPin] = React.useState(false);
  const [pinSuccess, setPinSuccess] = React.useState<string | null>(null);

  // Create Branch Modal
  const [createOpen, setCreateOpen] = React.useState(false);
  const [cCode, setCCode] = React.useState('');
  const [cName, setCName] = React.useState('');
  const [cAddress, setCAddress] = React.useState('');
  const [cLat, setCLat] = React.useState('-6.2000000');
  const [cLng, setCLng] = React.useState('106.8166667');
  const [cPin, setCPin] = React.useState('');
  const [savingCreate, setSavingCreate] = React.useState(false);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [branchRes, empRes] = await Promise.all([
        apiFetch<{ branches: BranchRow[] }>('/api/internal/owner/branches'),
        apiFetch<{ employees: AllEmployeeOption[] }>(
          '/api/internal/owner/employees'
        ),
      ]);
      setBranches(branchRes.branches || []);
      setAllEmployees(empRes.employees || []);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat daftar cabang.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const openEdit = (b: BranchRow) => {
    setEditTarget(b);
    setEditCode(b.code);
    setEditName(b.name);
    setEditLat(b.latitude);
    setEditLng(b.longitude);
    setEditRadius(String(b.radiusMeters));
    setEditAccuracy(String(b.maxGpsAccuracyMeters));
    setGpsStatusNote(null);
    setEditAllowNeg(b.allowNegativeStock);
    setEditAddress(b.address);
    setEditAssignedEmpIds(
      allEmployees
        .filter((e) => e.branchId === b.id && e.isActive)
        .map((e) => e.id)
    );
    setEditError(null);
    setErrorMsg(null);
  };

  const toggleBranchEmployee = (empId: string) => {
    setEditAssignedEmpIds((prev) =>
      prev.includes(empId)
        ? prev.filter((id) => id !== empId)
        : [...prev, empId]
    );
  };

  const captureCurrentGps = async (
    onResult: (lat: string, lng: string, accuracyMeters: number) => void
  ) => {
    setLocatingGps(true);
    setErrorMsg(null);
    setGpsStatusNote(null);
    try {
      const reading = await readBestBrowserGpsPosition({
        sampleWindowMs: 2500,
        targetAccuracyMeters: 12,
      });
      onResult(
        reading.latitude.toFixed(7),
        reading.longitude.toFixed(7),
        reading.accuracy
      );
      setGpsStatusNote(
        `Titik GPS berhasil dibaca (akurasi perangkat ±${Math.round(reading.accuracy)} m).`
      );
    } catch (geoErr) {
      const errObj = geoErr as { code?: number; PERMISSION_DENIED?: number };
      const isDenied =
        typeof errObj?.code === 'number' &&
        errObj.code === (errObj.PERMISSION_DENIED ?? 1);
      setErrorMsg(
        isDenied
          ? 'Izin lokasi ditolak browser. Aktifkan izin lokasi untuk situs ini lalu coba kembali.'
          : 'Gagal membaca GPS. Pastikan GPS/Lokasi perangkat menyala lalu coba lagi.'
      );
    } finally {
      setLocatingGps(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget || savingEdit) return;
    setSavingEdit(true);
    setEditError(null);
    setErrorMsg(null);
    setPinSuccess(null);
    try {
      const targetCode = editCode.trim().toUpperCase();
      const updated = await apiFetch<{ code?: string; name?: string }>(
        '/api/internal/owner/branches',
        {
          method: 'PATCH',
          body: JSON.stringify({
            branchId: editTarget.id,
            code: targetCode,
            name: editName.trim(),
            address: editAddress.trim(),
            latitude: editLat.trim(),
            longitude: editLng.trim(),
            radiusMeters: Number(editRadius) || 50,
            maxGpsAccuracyMeters: Number(editAccuracy) || 600,
            allowNegativeStock: editAllowNeg,
            assignedEmployeeIds: editAssignedEmpIds,
          }),
        }
      );
      setEditTarget(null);
      setPinSuccess(
        `Cabang "${updated?.name || editName.trim()}" (${updated?.code || targetCode}) berhasil diperbarui.`
      );
      await loadData();
      window.dispatchEvent(new CustomEvent('owner-branches-updated'));
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menyimpan konfigurasi cabang.';
      setEditError(msg);
      setErrorMsg(msg);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSaveBranchPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinTarget || savingPin) return;
    setSavingPin(true);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/internal/owner/branches/${pinTarget.id}/pin`, {
        method: 'POST',
        body: JSON.stringify({ newPin: newBranchPin.trim() }),
      });
      setPinSuccess(
        `PIN bersama karyawan untuk ${pinTarget.name} berhasil diperbarui.`
      );
      setPinTarget(null);
      setNewBranchPin('');
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memperbarui PIN cabang.'
      );
    } finally {
      setSavingPin(false);
    }
  };

  const nextDefaultBranchCode = React.useMemo(() => {
    const usedSet = new Set(branches.map((b) => b.code.toUpperCase()));
    let maxKabNum = 0;
    for (const b of branches) {
      const m = b.code.trim().match(/^KAB-(\d+)$/i);
      if (m) {
        const n = parseInt(m[1], 10);
        if (Number.isFinite(n) && n > maxKabNum) maxKabNum = n;
      }
    }
    let nextNum = Math.max(maxKabNum, branches.length) + 1;
    let candidate = `KAB-${String(nextNum).padStart(2, '0')}`;
    while (usedSet.has(candidate)) {
      nextNum += 1;
      candidate = `KAB-${String(nextNum).padStart(2, '0')}`;
    }
    return candidate;
  }, [branches]);

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingCreate) return;
    setSavingCreate(true);
    setErrorMsg(null);
    try {
      await apiFetch('/api/internal/owner/branches', {
        method: 'POST',
        body: JSON.stringify({
          code: cCode.trim().toUpperCase() || undefined,
          name: cName.trim(),
          address: cAddress.trim(),
          latitude: cLat.trim(),
          longitude: cLng.trim(),
          radiusMeters: 50,
          maxGpsAccuracyMeters: 600,
          employeePin: cPin.trim() || undefined,
        }),
      });
      setCreateOpen(false);
      setCCode('');
      setCName('');
      setCAddress('');
      setCPin('');
      await loadData();
      window.dispatchEvent(new CustomEvent('owner-branches-updated'));
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Gagal menambah cabang.'
      );
    } finally {
      setSavingCreate(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#6B6B68]">
            Lokasi GPS, Radius &amp; PIN Karyawan Cabang
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111111] mt-1">
            Manajemen{' '}
            <span className="font-bold">Cabang</span>
          </h1>
          <p className="text-sm text-[#6B6B68] mt-1">
            Kalibrasi titik koordinat toko, batas radius GPS (default 50m), dan
            PIN bersama karyawan per cabang.
          </p>
        </div>
        <Button
          type="button"
          onClick={() => {
            setCCode(nextDefaultBranchCode);
            setCreateOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
          Tambah Cabang
        </Button>
      </div>

      {pinSuccess && (
        <div className="rounded-2xl border border-[#DCFCE7] bg-[#ECFDF3] px-4 py-3 text-sm text-[#166534]">
          {pinSuccess}
        </div>
      )}

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {loading ? (
        <Card className="p-10 flex items-center justify-center gap-2 text-sm text-[#6B6B68]">
          <Loader2 className="h-4 w-4 animate-spin" />
          Memuat cabang...
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {branches.map((b) => (
            <Card key={b.id}>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <Building2 className="h-4 w-4" />
                      {b.name}
                    </CardTitle>
                    <p className="text-xs text-[#6B6B68] mt-1">{b.address}</p>
                  </div>
                  <Badge variant={b.isActive ? 'success' : 'secondary'}>
                    {b.code}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] p-3.5 text-xs space-y-1.5 tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-[#6B6B68]">Koordinat GPS</span>
                    <span className="font-mono font-medium text-[#111111]">
                      {b.latitude}, {b.longitude}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#6B6B68]">Batas Radius Masuk</span>
                    <span className="font-semibold text-[#111111]">
                      ≤ {b.radiusMeters} meter
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#6B6B68]">Batas Akurasi GPS</span>
                    <span className="font-semibold text-[#111111]">
                      ≤ {b.maxGpsAccuracyMeters} meter
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#6B6B68]">Stok Negatif</span>
                    <span>{b.allowNegativeStock ? 'Diizinkan' : 'Diblokir'}</span>
                  </div>
                </div>

                {/* Integrated Active Employee List for this Branch */}
                {(() => {
                  const activeEmps = (b.employees ?? []).filter(
                    (emp) => emp.isActive
                  );
                  return (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-medium text-[#6B6B68] flex items-center gap-1.5">
                        <Users className="h-3.5 w-3.5" />
                        Karyawan / PIC Aktif Cabang ({activeEmps.length})
                      </p>
                      {activeEmps.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {activeEmps.map((emp) => (
                            <Badge
                              key={emp.id}
                              variant={
                                emp.userRole === 'owner' ? 'default' : 'secondary'
                              }
                            >
                              {emp.displayName}
                              {emp.userRole === 'owner' ? ' • Semua Cabang' : ''}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-[#9A9A95]">
                          Belum ada karyawan aktif ditugaskan di cabang ini.
                        </p>
                      )}
                    </div>
                  );
                })()}

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => openEdit(b)}
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    Kalibrasi GPS &amp; Aturan
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setPinTarget(b);
                      setNewBranchPin('');
                      setPinSuccess(null);
                    }}
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    Ganti PIN Karyawan
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Modal Kalibrasi GPS */}
      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#111111]/35"
            onClick={() => !savingEdit && setEditTarget(null)}
          />
          <div className="relative z-10 w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl border border-[#EAEAE8] bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#111111]">
                Ubah Cabang &amp; Kalibrasi GPS
              </h2>
              <button
                type="button"
                onClick={() => !savingEdit && setEditTarget(null)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#EAEAE8]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <Button
              type="button"
              variant="secondary"
              className="w-full"
              disabled={locatingGps}
              onClick={() =>
                captureCurrentGps((lat, lng, acc) => {
                  setEditLat(lat);
                  setEditLng(lng);
                  const currentAccLimit = Number(editAccuracy) || 0;
                  if (acc > currentAccLimit) {
                    setEditAccuracy(
                      String(Math.min(5000, Math.ceil(acc / 50) * 50 + 100))
                    );
                  }
                })
              }
            >
              <Navigation className="h-4 w-4" />
              {locatingGps
                ? 'Membaca GPS Perangkat...'
                : 'Gunakan Lokasi GPS Perangkat Saat Ini'}
            </Button>

            {gpsStatusNote && (
              <p className="text-[11px] text-[#166534] bg-[#DCFCE7]/50 border border-[#BBF7D0] rounded-xl px-3 py-1.5">
                {gpsStatusNote}
              </p>
            )}

            <form onSubmit={handleSaveEdit} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                    Kode Cabang *
                  </label>
                  <Input
                    value={editCode}
                    onChange={(e) =>
                      setEditCode(
                        e.target.value
                          .toUpperCase()
                          .replace(/[^A-Z0-9_-]/g, '')
                          .slice(0, 20)
                      )
                    }
                    placeholder="CBG-01"
                    className="font-mono uppercase"
                    required
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                    Nama Cabang *
                  </label>
                  <Input
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    placeholder="Contoh: Cabang Utama / Cabang Bekasi"
                    required
                  />
                </div>
              </div>
              <p className="text-[11px] text-[#6B6B68] -mt-1.5">
                Kode Cabang tampil di nomor sesi kasir (
                <span className="font-mono">
                  SES-{editCode || 'CBG-01'}-...
                </span>
                ), badge cabang, dan seluruh dropdown cabang.
              </p>
              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                  Alamat Cabang
                </label>
                <Input
                  value={editAddress}
                  onChange={(e) => setEditAddress(e.target.value)}
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                    Latitude
                  </label>
                  <Input
                    value={editLat}
                    onChange={(e) => setEditLat(e.target.value)}
                    className="tabular-nums"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                    Longitude
                  </label>
                  <Input
                    value={editLng}
                    onChange={(e) => setEditLng(e.target.value)}
                    className="tabular-nums"
                    required
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                    Batas Radius (meter)
                  </label>
                  <Input
                    inputMode="numeric"
                    value={editRadius}
                    onChange={(e) =>
                      setEditRadius(e.target.value.replace(/[^\d]/g, ''))
                    }
                    className="tabular-nums"
                    required
                  />
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {['15', '50', '100', '250'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setEditRadius(preset)}
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium border ${
                          editRadius === preset
                            ? 'bg-[#111111] text-white border-[#111111]'
                            : 'bg-[#F5F5F4] text-[#6B6B68] border-[#EAEAE8]'
                        }`}
                      >
                        {preset}m
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                    Maks. Akurasi GPS (m)
                  </label>
                  <Input
                    inputMode="numeric"
                    value={editAccuracy}
                    onChange={(e) =>
                      setEditAccuracy(e.target.value.replace(/[^\d]/g, ''))
                    }
                    className="tabular-nums"
                    required
                  />
                  <p className="text-[10px] text-[#6B6B68] mt-1">
                    Laptop/Wi-Fi biasanya ±500 m (rekomendasi: 600 m).
                  </p>
                </div>
              </div>
              {/* Integrated Employee Assignment Picker */}
              <div className="rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] p-3.5 space-y-2">
                <div>
                  <p className="text-xs font-semibold text-[#111111]">
                    Pilih Karyawan / PIC di Cabang Ini
                  </p>
                  <p className="text-[11px] text-[#6B6B68]">
                    Terintegrasi dengan Manajemen Karyawan. Karyawan cabang lain
                    yang dicentang akan otomatis dipindahkan ke cabang ini.
                  </p>
                </div>
                {allEmployees.length === 0 ? (
                  <p className="text-xs text-[#9A9A95]">
                    Belum ada karyawan terdaftar di Manajemen Karyawan.
                  </p>
                ) : (
                  <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                    {allEmployees.map((emp) => {
                      const isOwner = emp.userRole === 'owner';
                      const checked =
                        isOwner || editAssignedEmpIds.includes(emp.id);
                      const isOtherBranch = emp.branchId !== editTarget.id;
                      return (
                        <label
                          key={emp.id}
                          className={`flex items-center justify-between gap-2 rounded-xl border border-[#EAEAE8] bg-white px-3 py-2 text-xs ${
                            isOwner
                              ? 'opacity-80 cursor-default'
                              : 'cursor-pointer hover:bg-[#FAFAF9]'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={isOwner}
                              onChange={() =>
                                !isOwner && toggleBranchEmployee(emp.id)
                              }
                              className="h-4 w-4 accent-[#111111] shrink-0"
                            />
                            <span className="font-medium text-[#111111] truncate">
                              {emp.displayName}
                            </span>
                          </span>
                          <span className="text-[10px] text-[#6B6B68] shrink-0">
                            {isOwner
                              ? 'Default Semua Cabang'
                              : isOtherBranch
                                ? `Saat ini: ${emp.branchName}`
                                : 'Cabang ini'}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs text-[#111111]">
                <input
                  type="checkbox"
                  checked={editAllowNeg}
                  onChange={(e) => setEditAllowNeg(e.target.checked)}
                  className="h-4 w-4 accent-[#111111]"
                />
                Izinkan penjualan saat stok habis (stok negatif)
              </label>

              {editError && (
                <div className="flex items-start gap-2 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{editError}</span>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditTarget(null)}
                >
                  Batal
                </Button>
                <Button type="submit" disabled={savingEdit}>
                  <Check className="h-4 w-4" />
                  {savingEdit ? 'Menyimpan...' : 'Simpan'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Ganti PIN Cabang */}
      {pinTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#111111]/35"
            onClick={() => !savingPin && setPinTarget(null)}
          />
          <div className="relative z-10 w-full max-w-sm rounded-3xl border border-[#EAEAE8] bg-white p-6 shadow-xl space-y-4">
            <h2 className="text-base font-semibold text-[#111111]">
              Ganti PIN Karyawan — {pinTarget.name}
            </h2>
            <p className="text-xs text-[#6B6B68]">
              PIN lama cabang ini langsung dinonaktifkan dan diganti dengan PIN
              baru dalam bentuk hash terenkripsi.
            </p>
            <form onSubmit={handleSaveBranchPin} className="space-y-4">
              <Input
                type="password"
                inputMode="numeric"
                placeholder="PIN baru (4–12 digit angka)"
                value={newBranchPin}
                onChange={(e) =>
                  setNewBranchPin(e.target.value.replace(/\D/g, '').slice(0, 12))
                }
                className="text-center text-xl tracking-[0.35em] tabular-nums"
                required
              />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setPinTarget(null)}
                >
                  Batal
                </Button>
                <Button
                  type="submit"
                  disabled={savingPin || newBranchPin.length < 4}
                >
                  {savingPin ? 'Menyimpan...' : 'Simpan PIN Baru'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Tambah Cabang */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#111111]/35"
            onClick={() => !savingCreate && setCreateOpen(false)}
          />
          <div className="relative z-10 w-full max-w-md rounded-3xl border border-[#EAEAE8] bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#111111]">
                Tambah Cabang Baru
              </h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#EAEAE8]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateBranch} className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <Input
                  value={cCode}
                  onChange={(e) =>
                    setCCode(
                      e.target.value
                        .toUpperCase()
                        .replace(/[^A-Z0-9_-]/g, '')
                        .slice(0, 20)
                    )
                  }
                  placeholder={nextDefaultBranchCode}
                  className="font-mono uppercase"
                />
                <Input
                  value={cName}
                  onChange={(e) => setCName(e.target.value)}
                  placeholder="Nama Cabang"
                  className="col-span-2"
                  required
                />
              </div>
              <Input
                value={cAddress}
                onChange={(e) => setCAddress(e.target.value)}
                placeholder="Alamat lengkap cabang"
                required
              />
              <div className="grid grid-cols-2 gap-2">
                <Input
                  value={cLat}
                  onChange={(e) => setCLat(e.target.value)}
                  placeholder="Latitude"
                  required
                />
                <Input
                  value={cLng}
                  onChange={(e) => setCLng(e.target.value)}
                  placeholder="Longitude"
                  required
                />
              </div>
              <Input
                type="password"
                inputMode="numeric"
                value={cPin}
                onChange={(e) =>
                  setCPin(e.target.value.replace(/\D/g, '').slice(0, 12))
                }
                placeholder="PIN Karyawan Cabang (4–12 digit, opsional)"
              />
              <div className="flex justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCreateOpen(false)}
                >
                  Batal
                </Button>
                <Button type="submit" disabled={savingCreate}>
                  {savingCreate ? 'Menyimpan...' : 'Buat Cabang'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
