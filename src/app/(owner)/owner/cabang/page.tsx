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
  X,
} from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/utils/api-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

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
}

export default function OwnerBranchesPage() {
  const [branches, setBranches] = React.useState<BranchRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  // Edit GPS / Config Modal
  const [editTarget, setEditTarget] = React.useState<BranchRow | null>(null);
  const [editLat, setEditLat] = React.useState('');
  const [editLng, setEditLng] = React.useState('');
  const [editRadius, setEditRadius] = React.useState('3');
  const [editAccuracy, setEditAccuracy] = React.useState('25');
  const [editAllowNeg, setEditAllowNeg] = React.useState(false);
  const [editAddress, setEditAddress] = React.useState('');
  const [savingEdit, setSavingEdit] = React.useState(false);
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
      const res = await apiFetch<{ branches: BranchRow[] }>(
        '/api/internal/owner/branches'
      );
      setBranches(res.branches || []);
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
    setEditLat(b.latitude);
    setEditLng(b.longitude);
    setEditRadius(String(b.radiusMeters));
    setEditAccuracy(String(b.maxGpsAccuracyMeters));
    setEditAllowNeg(b.allowNegativeStock);
    setEditAddress(b.address);
    setErrorMsg(null);
  };

  const captureCurrentGps = (onResult: (lat: string, lng: string) => void) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setErrorMsg('Browser perangkat ini tidak mendukung GPS.');
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onResult(
          pos.coords.latitude.toFixed(7),
          pos.coords.longitude.toFixed(7)
        );
        setLocatingGps(false);
      },
      () => {
        setErrorMsg('Gagal membaca GPS. Pastikan izin lokasi browser aktif.');
        setLocatingGps(false);
      },
      { enableHighAccuracy: true, timeout: 15000 }
    );
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget || savingEdit) return;
    setSavingEdit(true);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/internal/owner/branches/${editTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          address: editAddress.trim(),
          latitude: editLat.trim(),
          longitude: editLng.trim(),
          radiusMeters: Number(editRadius) || 3,
          maxGpsAccuracyMeters: Number(editAccuracy) || 25,
          allowNegativeStock: editAllowNeg,
        }),
      });
      setEditTarget(null);
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menyimpan konfigurasi cabang.'
      );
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

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingCreate) return;
    setSavingCreate(true);
    setErrorMsg(null);
    try {
      await apiFetch('/api/internal/owner/branches', {
        method: 'POST',
        body: JSON.stringify({
          code: cCode.trim().toUpperCase(),
          name: cName.trim(),
          address: cAddress.trim(),
          latitude: cLat.trim(),
          longitude: cLng.trim(),
          radiusMeters: 3,
          maxGpsAccuracyMeters: 25,
          employeePin: cPin.trim() || undefined,
        }),
      });
      setCreateOpen(false);
      setCCode('');
      setCName('');
      setCAddress('');
      setCPin('');
      await loadData();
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
            <span className="font-serif italic font-normal">Cabang</span>
          </h1>
          <p className="text-sm text-[#6B6B68] mt-1">
            Kalibrasi titik koordinat toko, batas radius GPS (default 3m), dan
            PIN bersama karyawan per cabang.
          </p>
        </div>
        <Button type="button" onClick={() => setCreateOpen(true)}>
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
          <div className="relative z-10 w-full max-w-md rounded-3xl border border-[#EAEAE8] bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#111111]">
                Kalibrasi GPS — {editTarget.name}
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
                captureCurrentGps((lat, lng) => {
                  setEditLat(lat);
                  setEditLng(lng);
                })
              }
            >
              <Navigation className="h-4 w-4" />
              {locatingGps
                ? 'Membaca GPS Perangkat...'
                : 'Gunakan Lokasi GPS Perangkat Saat Ini'}
            </Button>

            <form onSubmit={handleSaveEdit} className="space-y-3.5">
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
                </div>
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
                  onChange={(e) => setCCode(e.target.value.toUpperCase())}
                  placeholder="CBG-02"
                  required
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
