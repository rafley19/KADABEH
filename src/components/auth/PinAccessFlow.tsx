'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  CheckCircle2,
  Delete,
  KeyRound,
  Loader2,
  Lock,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Store,
  UserCheck,
  AlertCircle,
} from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/utils/api-client';
import { readBestBrowserGpsPosition } from '@/lib/geo/browser-gps';
import { formatThousandsId, parseThousandsDigits } from '@/lib/money';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

type Step =
  | 'pin'
  | 'owner_choice'
  | 'owner_email'
  | 'verify_location'
  | 'select_pic';

interface BranchInfo {
  id: string;
  code: string;
  name: string;
  address: string;
  radiusMeters: number;
  maxGpsAccuracyMeters: number;
}

interface PinVerifyResponse {
  pinType: 'owner' | 'branch_employee';
  ownerName?: string;
  branches: BranchInfo[];
  branch?: BranchInfo;
}

interface LocationVerifyResponse {
  passed: boolean;
  status: string;
  distanceMeters: number | null;
  radiusLimitMeters: number;
  message: string;
}

interface PicOption {
  id: string;
  userId: string;
  displayName: string;
  phone: string | null;
  branchId: string;
}

interface PicsResponse {
  branchId: string;
  pics: PicOption[];
  isOpeningCashLocked?: boolean;
  lockedOpeningCashIdr?: string | null;
}

export function PinAccessFlow() {
  const router = useRouter();
  const [step, setStep] = React.useState<Step>('pin');
  const [splashPhase, setSplashPhase] = React.useState<
    'visible' | 'fading' | 'done'
  >('visible');

  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('kicked') === '1') {
        setSplashPhase('done');
        setErrorMsg(
          'Sesi kasir di perangkat ini keluar otomatis karena akun atau PIN yang sama digunakan login di perangkat lain.'
        );
        window.history.replaceState({}, '', '/');
        return;
      }
    }
    const fadeTimer = setTimeout(() => {
      setSplashPhase('fading');
    }, 2200);
    const doneTimer = setTimeout(() => {
      setSplashPhase('done');
    }, 2700);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(doneTimer);
    };
  }, []);

  // Shared UI states
  const [loading, setLoading] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  // PIN step
  const [pin, setPin] = React.useState('');

  // Owner context
  const [ownerName, setOwnerName] = React.useState('');
  const [ownerBranches, setOwnerBranches] = React.useState<BranchInfo[]>([]);
  const [selectedBranch, setSelectedBranch] = React.useState<BranchInfo | null>(
    null
  );
  const [isOwnerCashierMode, setIsOwnerCashierMode] = React.useState(false);

  // Owner email/password step
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');

  // GPS verification step
  const [locationChecking, setLocationChecking] = React.useState(false);
  const [locationResult, setLocationResult] =
    React.useState<LocationVerifyResponse | null>(null);

  // PIC selection step
  const [pics, setPics] = React.useState<PicOption[]>([]);
  const [selectedPicId, setSelectedPicId] = React.useState<string>('');
  const [openingCash, setOpeningCash] = React.useState('0');
  const [openingCashLocked, setOpeningCashLocked] = React.useState(false);

  const resetToPin = () => {
    setStep('pin');
    setPin('');
    setErrorMsg(null);
    setLocationResult(null);
    setOpeningCash('0');
    setOpeningCashLocked(false);
    setPics([]);
    setSelectedPicId('');
    setPassword('');
    setIsOwnerCashierMode(false);
    setSelectedBranch(null);
  };

  const handleDigit = (digit: string) => {
    if (loading || pin.length >= 12) return;
    setErrorMsg(null);
    setPin((prev) => prev + digit);
  };

  const handleBackspace = () => {
    if (loading) return;
    setErrorMsg(null);
    setPin((prev) => prev.slice(0, -1));
  };

  const submitPin = React.useCallback(async () => {
    if (loading) return;
    const trimmed = pin.trim();
    if (!/^\d{4,12}$/.test(trimmed)) {
      setErrorMsg('Masukkan PIN 4 hingga 12 digit angka.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await apiFetch<PinVerifyResponse>('/api/internal/auth/pin', {
        method: 'POST',
        body: JSON.stringify({ pin: trimmed }),
      });

      if (data.pinType === 'owner') {
        setOwnerName(data.ownerName || 'Owner');
        setOwnerBranches(data.branches || []);
        setSelectedBranch(data.branches?.[0] ?? null);
        setStep('owner_choice');
      } else if (data.branch) {
        setIsOwnerCashierMode(false);
        setSelectedBranch(data.branch);
        setLocationResult(null);
        setStep('verify_location');
      } else {
        setErrorMsg('Cabang aktif untuk PIN ini tidak ditemukan.');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memverifikasi PIN. Periksa koneksi Anda.'
      );
    } finally {
      setLoading(false);
    }
  }, [loading, pin]);

  const handleVerifyPin = async (event: React.FormEvent) => {
    event.preventDefault();
    await submitPin();
  };

  // Allow typing PIN directly from physical keyboard (0-9, Numpad, Backspace, Escape/Delete, Enter)
  React.useEffect(() => {
    if (step !== 'pin' || splashPhase !== 'done') return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (loading || e.ctrlKey || e.metaKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (isEditable) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setPin('');
          setErrorMsg(null);
        }
        return;
      }

      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        setErrorMsg(null);
        setPin((prev) => (prev.length < 12 ? prev + e.key : prev));
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        setErrorMsg(null);
        setPin((prev) => prev.slice(0, -1));
      } else if (e.key === 'Escape' || e.key === 'Delete') {
        e.preventDefault();
        setErrorMsg(null);
        setPin('');
      } else if (e.key === 'Enter') {
        if (pin.trim().length >= 4) {
          e.preventDefault();
          void submitPin();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [step, splashPhase, loading, pin, submitPin]);

  const loadPicsAndProceed = React.useCallback(async (branchId: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await apiFetch<PicsResponse>(
        `/api/internal/auth/pics?branchId=${encodeURIComponent(branchId)}`,
        { method: 'GET', cache: 'no-store' }
      );
      setPics(data.pics || []);
      setSelectedPicId(data.pics?.[0]?.id ?? '');
      if (data.isOpeningCashLocked && data.lockedOpeningCashIdr) {
        setOpeningCashLocked(true);
        setOpeningCash(
          String(Math.max(0, Math.round(Number(data.lockedOpeningCashIdr))))
        );
      } else {
        setOpeningCashLocked(false);
        setOpeningCash('0');
      }
      setStep('select_pic');
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat daftar PIC aktif cabang.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const handleOwnerChooseCashier = () => {
    if (!selectedBranch) {
      setErrorMsg('Belum ada cabang aktif yang tersedia.');
      return;
    }
    setIsOwnerCashierMode(true);
    setErrorMsg(null);
    setLocationResult(null);
    setStep('verify_location');
  };

  const handleOwnerEmailLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading) return;
    if (!email.trim() || !password) {
      setErrorMsg('Email dan password Owner wajib diisi.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      await apiFetch('/api/internal/auth/owner-login', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password }),
      });
      router.push('/owner/dashboard');
      router.refresh();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal masuk sebagai Owner.'
      );
    } finally {
      setLoading(false);
    }
  };

  const runLocationCheck = React.useCallback(async () => {
    if (!selectedBranch) return;
    setLocationChecking(true);
    setErrorMsg(null);
    setLocationResult(null);

    const submitLocation = async (payload: {
      branchId?: string;
      latitude?: number | null;
      longitude?: number | null;
      accuracyMeters?: number | null;
      clientStatus: 'ok' | 'permission_denied' | 'unavailable';
    }) => {
      try {
        const res = await apiFetch<LocationVerifyResponse>(
          '/api/internal/auth/verify-location',
          {
            method: 'POST',
            body: JSON.stringify({
              ...payload,
              branchId: selectedBranch.id,
            }),
          }
        );
        setLocationResult(res);
        if (res.passed) {
          await loadPicsAndProceed(selectedBranch.id);
        }
      } catch (err) {
        setErrorMsg(
          err instanceof ApiClientError
            ? err.message
            : 'Gagal memverifikasi lokasi cabang ke server.'
        );
      } finally {
        setLocationChecking(false);
      }
    };

    try {
      const reading = await readBestBrowserGpsPosition({
        sampleWindowMs: 2500,
        targetAccuracyMeters: 12,
      });
      await submitLocation({
        latitude: reading.latitude,
        longitude: reading.longitude,
        accuracyMeters: reading.accuracy,
        clientStatus: 'ok',
      });
    } catch (geoErr) {
      const errObj = geoErr as { code?: number; PERMISSION_DENIED?: number };
      const isDenied =
        typeof errObj?.code === 'number' &&
        errObj.code === (errObj.PERMISSION_DENIED ?? 1);
      await submitLocation({
        clientStatus: isDenied ? 'permission_denied' : 'unavailable',
      });
    }
  }, [selectedBranch, loadPicsAndProceed]);

  React.useEffect(() => {
    if (step === 'verify_location' && selectedBranch) {
      void runLocationCheck();
    }
  }, [step, selectedBranch, runLocationCheck]);

  const handleStartCashier = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading) return;
    if (!selectedBranch || !selectedPicId) {
      setErrorMsg('Pilih PIC kasir aktif sebelum memulai sesi.');
      return;
    }

    const cleanedCash = openingCash.replace(/[^\d]/g, '') || '0';

    setLoading(true);
    setErrorMsg(null);
    try {
      await apiFetch('/api/internal/auth/start-cashier', {
        method: 'POST',
        body: JSON.stringify({
          branchId: selectedBranch.id,
          picEmployeeId: selectedPicId,
          openingCashIdr: `${cleanedCash}.00`,
        }),
      });
      router.push('/kasir');
      router.refresh();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memulai sesi kasir.'
      );
    } finally {
      setLoading(false);
    }
  };

  if (splashPhase !== 'done') {
    return (
      <main
        onClick={() => setSplashPhase('done')}
        className="min-h-screen bg-[#F5F5F4] flex flex-col items-center justify-center px-6 cursor-pointer select-none"
      >
        <div
          className={`flex flex-col items-center text-center transition-all duration-500 ${
            splashPhase === 'fading'
              ? 'opacity-0 scale-95'
              : 'opacity-100 scale-100 animate-kandang-splash'
          }`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo-kandang-babeh.png"
            alt="Logo Kandang Ayam Babeh"
            className="w-56 sm:w-64 h-auto object-contain drop-shadow-[0_12px_28px_rgba(17,17,17,0.08)]"
          />
          <p className="mt-5 text-[11px] font-medium uppercase tracking-[0.26em] text-[#6B6B68]">
            Sistem Kasir &amp; Operasional Toko
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#F5F5F4] flex flex-col items-center justify-center px-4 py-10 animate-kandang-content">
      <div className="w-full max-w-[440px]">
        {/* Editorial Brand Header */}
        <header className="text-center mb-7">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo-kandang-babeh.png"
            alt="Kandang Ayam Babeh"
            className="w-16 h-auto mx-auto mb-3 object-contain"
          />
          <p className="text-[11px] font-medium uppercase tracking-[0.22em] text-[#6B6B68] mb-1.5">
            Sistem Kasir &amp; Operasional Toko
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111111]">
            KANDANG AYAM{' '}
            <span className="font-bold text-[#111111]">
              BABEH
            </span>
          </h1>
        </header>

        {/* Main Floating Panel */}
        <section className="rounded-3xl border border-[#EAEAE8] bg-white p-7 shadow-[0_2px_12px_rgba(17,17,17,0.04)]">
          {/* Step 1: PIN Entry */}
          {step === 'pin' && (
            <form onSubmit={handleVerifyPin} className="space-y-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold text-[#111111]">
                  Masukkan PIN Akses
                </h2>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#F5F5F4] border border-[#EAEAE8]">
                  <KeyRound className="h-4 w-4 text-[#111111]" />
                </span>
              </div>

              <div>
                <label
                  htmlFor="pin-input"
                  className="block text-xs font-medium text-[#6B6B68] mb-2"
                >
                  PIN (4–12 digit)
                </label>
                <Input
                  id="pin-input"
                  type="password"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="••••••"
                  value={pin}
                  onChange={(e) => {
                    const digitsOnly = e.target.value.replace(/\D/g, '').slice(0, 12);
                    setErrorMsg(null);
                    setPin(digitsOnly);
                  }}
                  className="text-center text-2xl tracking-[0.45em] font-semibold h-14 tabular-nums"
                  disabled={loading}
                />
              </div>

              {/* Touch-friendly Numeric Keypad */}
              <div className="grid grid-cols-3 gap-2.5">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    onClick={() => handleDigit(digit)}
                    disabled={loading}
                    className="h-12 rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] text-base font-semibold text-[#111111] tabular-nums transition-colors hover:bg-[#F0F0ED] active:bg-[#111111] active:text-white disabled:opacity-50"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setPin('');
                    setErrorMsg(null);
                  }}
                  disabled={loading}
                  className="h-12 rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] text-xs font-medium text-[#6B6B68] transition-colors hover:bg-[#F0F0ED] disabled:opacity-50"
                >
                  Bersihkan
                </button>
                <button
                  type="button"
                  onClick={() => handleDigit('0')}
                  disabled={loading}
                  className="h-12 rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] text-base font-semibold text-[#111111] tabular-nums transition-colors hover:bg-[#F0F0ED] active:bg-[#111111] active:text-white disabled:opacity-50"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={handleBackspace}
                  disabled={loading}
                  aria-label="Hapus satu digit"
                  className="h-12 rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] flex items-center justify-center text-[#111111] transition-colors hover:bg-[#F0F0ED] disabled:opacity-50"
                >
                  <Delete className="h-4 w-4" />
                </button>
              </div>

              {errorMsg && (
                <div className="flex items-start gap-2.5 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B]">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <Button
                type="submit"
                size="lg"
                className="w-full"
                disabled={loading || pin.length < 4}
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Memverifikasi PIN...
                  </>
                ) : (
                  'Lanjutkan'
                )}
              </Button>
            </form>
          )}

          {/* Step 2: Owner Mode Choice */}
          {step === 'owner_choice' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <Badge variant="default">PIN Owner Terverifikasi</Badge>
                <button
                  type="button"
                  onClick={resetToPin}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#6B6B68] hover:text-[#111111]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Ganti PIN
                </button>
              </div>

              <div>
                <h2 className="text-lg font-semibold text-[#111111]">
                  Halo, {ownerName}
                </h2>
                <p className="text-sm text-[#6B6B68] mt-0.5">
                  Pilih mode operasional yang ingin Anda jalankan.
                </p>
              </div>

              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setStep('owner_email');
                  }}
                  disabled={loading}
                  className="w-full text-left rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] p-4 transition-all hover:border-[#111111] hover:bg-white"
                >
                  <div className="flex items-start gap-3.5">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#111111] text-white">
                      <ShieldCheck className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-[#111111]">
                        Masuk sebagai Owner
                      </p>
                      <p className="text-xs text-[#6B6B68] mt-0.5 leading-relaxed">
                        Akses penuh seluruh menu manajemen, harga modal, laporan
                        keuangan, dan pengaturan. Memerlukan verifikasi email
                        dan password.
                      </p>
                    </div>
                  </div>
                </button>

                <div className="rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] p-4 space-y-3">
                  <div className="flex items-start gap-3.5">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white border border-[#EAEAE8] text-[#111111]">
                      <Store className="h-5 w-5" />
                    </span>
                    <div className="flex-1">
                      <p className="text-sm font-semibold text-[#111111]">
                        Masuk sebagai Kasir
                      </p>
                      <p className="text-xs text-[#6B6B68] mt-0.5 leading-relaxed">
                        Mode kasir terbatas (5 menu). Tidak perlu email, tetapi
                        wajib memilih PIC aktif.
                      </p>
                    </div>
                  </div>

                  {ownerBranches.length > 1 && (
                    <div>
                      <label
                        htmlFor="owner-branch-select"
                        className="block text-xs font-medium text-[#6B6B68] mb-1.5"
                      >
                        Pilih Cabang Operasional
                      </label>
                      <select
                        id="owner-branch-select"
                        value={selectedBranch?.id ?? ''}
                        onChange={(e) => {
                          const found = ownerBranches.find(
                            (b) => b.id === e.target.value
                          );
                          setSelectedBranch(found ?? null);
                        }}
                        className="h-10 w-full rounded-xl border border-[#EAEAE8] bg-white px-3 text-sm text-[#111111] focus:border-[#111111] focus:outline-none"
                      >
                        {ownerBranches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name} ({b.code})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    onClick={handleOwnerChooseCashier}
                    disabled={loading || !selectedBranch}
                  >
                    {loading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Memuat Daftar PIC...
                      </>
                    ) : (
                      `Lanjut ke Pilih PIC (${selectedBranch?.name ?? 'Cabang'})`
                    )}
                  </Button>
                </div>
              </div>

              {errorMsg && (
                <div className="flex items-start gap-2.5 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B]">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}
            </div>
          )}

          {/* Step 3: Owner Email + Password Login */}
          {step === 'owner_email' && (
            <form onSubmit={handleOwnerEmailLogin} className="space-y-5">
              <div className="flex items-center justify-between">
                <Badge variant="default">Verifikasi Tahap 2 — Owner</Badge>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setStep('owner_choice');
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#6B6B68] hover:text-[#111111]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Kembali
                </button>
              </div>

              <div>
                <h2 className="text-lg font-semibold text-[#111111]">
                  Login Akun Owner
                </h2>
                <p className="text-sm text-[#6B6B68] mt-0.5">
                  Masukkan email dan password Owner untuk membuka akses penuh.
                </p>
              </div>

              <div className="space-y-3.5">
                <div>
                  <label
                    htmlFor="owner-email"
                    className="block text-xs font-medium text-[#6B6B68] mb-1.5"
                  >
                    Email Owner
                  </label>
                  <Input
                    id="owner-email"
                    type="email"
                    autoComplete="email"
                    placeholder="emailanda@gmail.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={loading}
                    required
                  />
                </div>

                <div>
                  <label
                    htmlFor="owner-password"
                    className="block text-xs font-medium text-[#6B6B68] mb-1.5"
                  >
                    Password
                  </label>
                  <Input
                    id="owner-password"
                    type="password"
                    autoComplete="current-password"
                    placeholder="Masukkan password Anda"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={loading}
                    required
                  />
                </div>
              </div>

              {errorMsg && (
                <div className="flex items-start gap-2.5 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B]">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <Button
                type="submit"
                size="lg"
                className="w-full"
                disabled={loading}
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Memverifikasi Kredensial...
                  </>
                ) : (
                  <>
                    <Lock className="h-4 w-4" />
                    Masuk ke Dashboard Owner
                  </>
                )}
              </Button>
            </form>
          )}

          {/* Step 4: Employee GPS Location Verification */}
          {step === 'verify_location' && selectedBranch && (
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <Badge variant="secondary">{selectedBranch.name}</Badge>
                <button
                  type="button"
                  onClick={() => {
                    if (isOwnerCashierMode) {
                      setErrorMsg(null);
                      setLocationResult(null);
                      setStep('owner_choice');
                    } else {
                      resetToPin();
                    }
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#6B6B68] hover:text-[#111111]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  {isOwnerCashierMode ? 'Ganti Cabang / Peran' : 'Ganti PIN'}
                </button>
              </div>

              <div className="text-center py-2 space-y-3">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F5F5F4] border border-[#EAEAE8]">
                  {locationChecking ? (
                    <Loader2 className="h-6 w-6 animate-spin text-[#111111]" />
                  ) : locationResult?.passed ? (
                    <CheckCircle2 className="h-6 w-6 text-[#166534]" />
                  ) : (
                    <MapPin className="h-6 w-6 text-[#111111]" />
                  )}
                </div>

                <div>
                  <h2 className="text-lg font-semibold text-[#111111]">
                    Verifikasi Lokasi Cabang
                  </h2>
                  <p className="text-xs text-[#6B6B68] mt-1">
                    {selectedBranch.address}
                  </p>
                </div>

                <div className="inline-flex items-center gap-2 rounded-full border border-[#EAEAE8] bg-[#FAFAF9] px-3.5 py-1.5 text-xs text-[#6B6B68] tabular-nums">
                  <span>Radius wajib: ≤ {selectedBranch.radiusMeters} m</span>
                  <span>•</span>
                  <span>Akurasi GPS: ≤ {selectedBranch.maxGpsAccuracyMeters} m</span>
                </div>
              </div>

              {locationChecking && (
                <div className="rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-4 py-3.5 text-center text-xs text-[#6B6B68]">
                  Sedang membaca koordinat GPS perangkat dan memvalidasi jarak di
                  server...
                </div>
              )}

              {!locationChecking && locationResult && !locationResult.passed && (
                <div className="rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] p-4 space-y-2 text-xs text-[#991B1B]">
                  <div className="flex items-start gap-2 font-semibold">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>Verifikasi Lokasi Ditolak ({locationResult.status})</span>
                  </div>
                  <p className="leading-relaxed">{locationResult.message}</p>
                  {locationResult.distanceMeters !== null && (
                    <p className="tabular-nums font-medium">
                      Jarak terukur: {locationResult.distanceMeters.toFixed(1)} meter
                      (batas {locationResult.radiusLimitMeters} meter).
                    </p>
                  )}
                </div>
              )}

              {errorMsg && (
                <div className="flex items-start gap-2.5 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B]">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <Button
                type="button"
                size="lg"
                className="w-full"
                onClick={() => void runLocationCheck()}
                disabled={locationChecking || loading}
              >
                <RefreshCw
                  className={`h-4 w-4 ${locationChecking ? 'animate-spin' : ''}`}
                />
                {locationChecking ? 'Memeriksa GPS...' : 'Coba Lagi Verifikasi Lokasi'}
              </Button>
            </div>
          )}

          {/* Step 5: PIC Cashier Selection */}
          {step === 'select_pic' && selectedBranch && (
            <form onSubmit={handleStartCashier} className="space-y-5">
              <div className="flex items-center justify-between">
                <Badge variant={isOwnerCashierMode ? 'default' : 'success'}>
                  {isOwnerCashierMode
                    ? 'Mode Kasir — Owner'
                    : 'Lokasi Terverifikasi'}
                </Badge>
                <button
                  type="button"
                  onClick={resetToPin}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#6B6B68] hover:text-[#111111]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Batal
                </button>
              </div>

              <div>
                <h2 className="text-lg font-semibold text-[#111111]">
                  Pilih PIC Kasir Aktif
                </h2>
                <p className="text-sm text-[#6B6B68] mt-0.5">
                  Cabang <strong className="text-[#111111]">{selectedBranch.name}</strong>.
                  PIC menjadi penanggung jawab transaksi pada sesi ini.
                </p>
              </div>

              {pics.length === 0 ? (
                <div className="rounded-2xl border border-[#FEF3C7] bg-[#FFFBEB] p-4 text-xs text-[#92400E] leading-relaxed">
                  Belum ada karyawan/PIC aktif terdaftar di cabang ini. Sesi
                  kasir tidak dapat dimulai sebelum Owner mengaktifkan minimal
                  satu PIC.
                </div>
              ) : (
                <>
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {pics.map((pic) => {
                      const active = selectedPicId === pic.id;
                      return (
                        <button
                          key={pic.id}
                          type="button"
                          onClick={() => setSelectedPicId(pic.id)}
                          className={`w-full flex items-center justify-between rounded-2xl border px-4 py-3 text-left transition-all ${
                            active
                              ? 'border-[#111111] bg-[#111111] text-white'
                              : 'border-[#EAEAE8] bg-[#FAFAF9] text-[#111111] hover:bg-white'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <UserCheck
                              className={`h-4 w-4 ${
                                active ? 'text-white' : 'text-[#6B6B68]'
                              }`}
                            />
                            <div>
                              <p className="text-sm font-medium">
                                {pic.displayName}
                              </p>
                              {pic.phone && (
                                <p
                                  className={`text-xs tabular-nums ${
                                    active ? 'text-white/75' : 'text-[#6B6B68]'
                                  }`}
                                >
                                  {pic.phone}
                                </p>
                              )}
                            </div>
                          </div>
                          {active && (
                            <span className="text-[11px] font-medium uppercase tracking-wider">
                              Dipilih
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="opening-cash"
                        className="block text-xs font-medium text-[#6B6B68]"
                      >
                        {openingCashLocked
                          ? 'Saldo Kas Awal Laci Berjalan (Rp)'
                          : 'Saldo Kas Awal Laci (Rp) — Opsional'}
                      </label>
                      {openingCashLocked && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-[#EAEAE8] bg-[#F5F5F4] px-2.5 py-0.5 text-[10px] font-medium text-[#111111]">
                          <Lock className="h-2.5 w-2.5" />
                          Terkunci
                        </span>
                      )}
                    </div>
                    <Input
                      id="opening-cash"
                      type="text"
                      inputMode="numeric"
                      value={formatThousandsId(openingCash)}
                      onChange={(e) => {
                        if (openingCashLocked) return;
                        setOpeningCash(parseThousandsDigits(e.target.value));
                      }}
                      placeholder="0"
                      className={`tabular-nums ${
                        openingCashLocked
                          ? 'bg-[#F5F5F4] font-semibold text-[#111111] cursor-not-allowed'
                          : ''
                      }`}
                      readOnly={openingCashLocked}
                      disabled={loading || openingCashLocked}
                    />
                    {openingCashLocked && (
                      <p className="text-[11px] text-[#6B6B68] mt-1.5 leading-relaxed">
                        Melanjutkan saldo kas awal cabang yang sedang berjalan.
                        Saldo kas awal baru dapat diinput setelah Owner
                        melakukan Penutupan Kas.
                      </p>
                    )}
                  </div>
                </>
              )}

              {errorMsg && (
                <div className="flex items-start gap-2.5 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B]">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <Button
                type="submit"
                size="lg"
                className="w-full"
                disabled={loading || pics.length === 0 || !selectedPicId}
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Membuka Sesi Kasir...
                  </>
                ) : (
                  'Mulai Sesi Kasir'
                )}
              </Button>
            </form>
          )}
        </section>

        <footer className="mt-6 text-center text-xs text-[#9A9A95]">
          Zona Waktu Asia/Jakarta (WIB) • Mata Uang Rupiah (IDR)
        </footer>
      </div>
    </main>
  );
}
