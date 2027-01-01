'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  AlertCircle,
  Boxes,
  Calculator,
  Clock,
  Loader2,
  LogOut,
  RefreshCw,
  Store,
  Tag,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import type { ActiveAuthContext } from '@/lib/auth/session';
import { formatRupiah } from '@/lib/money';
import { apiFetch, ApiClientError } from '@/lib/utils/api-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

interface CashierNavItem {
  label: string;
  href?: string;
  stage?: string;
  icon: React.ComponentType<{ className?: string }>;
}

// Strictly 5 menus for Cashier mode (Employee & Owner-as-Cashier)
const CASHIER_MENUS: CashierNavItem[] = [
  { label: 'Kasir', href: '/kasir', icon: Store },
  { label: 'Harga Produk', href: '/kasir/harga', icon: Tag },
  { label: 'Stok Produk', href: '/kasir/stok', icon: Boxes },
  { label: 'History Hari Ini', href: '/kasir/history', icon: Clock },
  { label: 'Kalkulator', href: '/kasir/kalkulator', icon: Calculator },
];

interface PicOption {
  id: string;
  userId: string;
  displayName: string;
  phone: string | null;
  branchId: string;
}

export function CashierShell({
  session,
  children,
}: {
  session: ActiveAuthContext;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();

  // Switch PIC Modal state
  const [picModalOpen, setPicModalOpen] = React.useState(false);
  const [pics, setPics] = React.useState<PicOption[]>([]);
  const [loadingPics, setLoadingPics] = React.useState(false);
  const [selectedPicId, setSelectedPicId] = React.useState('');
  const [switchReason, setSwitchReason] = React.useState('Pergantian shift kasir');
  const [switchingPic, setSwitchingPic] = React.useState(false);
  const [switchError, setSwitchError] = React.useState<string | null>(null);

  // Close Session Modal state
  const [closeModalOpen, setCloseModalOpen] = React.useState(false);
  const [closingSession, setClosingSession] = React.useState(false);
  const [closeError, setCloseError] = React.useState<string | null>(null);

  // Single-device guard: auto-logout if another device logs in with the same cashier PIN/account
  React.useEffect(() => {
    let cancelled = false;
    let checking = false;

    const verifyActiveSession = async () => {
      if (cancelled || checking) return;
      checking = true;
      try {
        await apiFetch('/api/internal/auth/me', { method: 'GET' });
      } catch (err) {
        if (
          !cancelled &&
          err instanceof ApiClientError &&
          err.status === 401
        ) {
          window.location.href = '/?kicked=1';
        }
      } finally {
        checking = false;
      }
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void verifyActiveSession();
      }
    }, 15000);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void verifyActiveSession();
      }
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, []);

  const openSwitchPicModal = async () => {
    setPicModalOpen(true);
    setSwitchError(null);
    setLoadingPics(true);
    try {
      const data = await apiFetch<{ branchId: string; pics: PicOption[] }>(
        '/api/internal/auth/pics',
        { method: 'GET' }
      );
      const list = data.pics || [];
      setPics(list);
      const firstOther = list.find((p) => p.id !== session.picEmployeeId);
      setSelectedPicId(firstOther?.id ?? '');
    } catch (err) {
      setSwitchError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat daftar PIC aktif cabang.'
      );
    } finally {
      setLoadingPics(false);
    }
  };

  const handleConfirmSwitchPic = async (event: React.FormEvent) => {
    event.preventDefault();
    if (switchingPic || !selectedPicId) return;
    setSwitchingPic(true);
    setSwitchError(null);
    try {
      await apiFetch('/api/internal/cashier-session/switch-pic', {
        method: 'POST',
        body: JSON.stringify({
          newPicEmployeeId: selectedPicId,
          reason: switchReason.trim() || 'Pergantian shift PIC kasir',
        }),
      });
      setPicModalOpen(false);
      router.refresh();
    } catch (err) {
      setSwitchError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal mengganti PIC aktif.'
      );
    } finally {
      setSwitchingPic(false);
    }
  };

  const handleCloseSession = async () => {
    if (closingSession) return;
    setClosingSession(true);
    setCloseError(null);
    try {
      await apiFetch('/api/internal/cashier-session/close', {
        method: 'POST',
      });
      setCloseModalOpen(false);
      router.push('/');
      router.refresh();
    } catch (err) {
      setCloseError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menutup sesi kasir.'
      );
    } finally {
      setClosingSession(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F5F4] flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#EAEAE8] bg-white/95 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          {/* Brand + Branch */}
          <div className="flex items-center gap-3">
            <div>
              <p className="text-base font-bold tracking-tight text-[#111111] leading-none">
                KANDANG AYAM{' '}
                <span className="font-bold">BABEH</span>
              </p>
              <p className="text-xs text-[#6B6B68] mt-1 tabular-nums">
                {session.branchName || 'Cabang Utama'} •{' '}
                {session.cashierSessionNumber || '-'}
              </p>
            </div>
            <Badge
              variant={
                session.sessionKind === 'owner_cashier'
                  ? 'default'
                  : 'secondary'
              }
              className="hidden sm:inline-flex"
            >
              {session.sessionKind === 'owner_cashier'
                ? 'Owner (Mode Kasir)'
                : 'Mode Kasir'}
            </Badge>
          </div>

          {/* Active PIC + Opening Cash + Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex items-center gap-1.5 rounded-full border border-[#EAEAE8] bg-[#FAFAF9] px-3 py-1.5 text-xs font-medium text-[#111111] tabular-nums"
              title="Saldo kas awal laci untuk sesi kasir ini"
            >
              <Wallet className="h-3.5 w-3.5 text-[#166534] shrink-0" />
              <span className="text-[#6B6B68] hidden md:inline">
                Kas Awal Laci:
              </span>
              <span className="font-semibold text-[#111111]">
                {formatRupiah(session.cashierOpeningCashIdr ?? '0')}
              </span>
            </div>

            <button
              type="button"
              onClick={() => void openSwitchPicModal()}
              className="inline-flex items-center gap-2 rounded-full border border-[#EAEAE8] bg-[#FAFAF9] px-3.5 py-1.5 text-xs font-medium text-[#111111] hover:bg-[#F0F0ED] transition-colors"
            >
              <UserCheck className="h-3.5 w-3.5 text-[#111111]" />
              <span>PIC: {session.picDisplayName}</span>
              <RefreshCw className="h-3 w-3 text-[#6B6B68]" />
            </button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setCloseError(null);
                setCloseModalOpen(true);
              }}
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Tutup Sesi</span>
            </Button>
          </div>
        </div>

        {/* Strictly 5 Cashier Menu Pills */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pb-3 overflow-x-auto">
          <nav className="flex items-center gap-2 min-w-max">
            {CASHIER_MENUS.map((item) => {
              const Icon = item.icon;
              if (item.href) {
                const isActive = pathname === item.href;
                return (
                  <Link
                    key={item.label}
                    href={item.href}
                    className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-medium transition-colors ${
                      isActive
                        ? 'bg-[#111111] text-white'
                        : 'bg-[#F5F5F4] text-[#111111] border border-[#EAEAE8] hover:bg-[#ECECE9]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{item.label}</span>
                  </Link>
                );
              }

              return (
                <span
                  key={item.label}
                  title={`Menu ini aktif pada ${item.stage}`}
                  className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-medium bg-[#FAFAF9] text-[#9A9A95] border border-[#EAEAE8] cursor-default select-none"
                >
                  <Icon className="h-3.5 w-3.5 opacity-60" />
                  <span>{item.label}</span>
                  <span className="rounded-full bg-white border border-[#EAEAE8] px-1.5 py-0.5 text-[10px]">
                    {item.stage}
                  </span>
                </span>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {children}
      </main>

      {/* Modal: Ganti PIC Kasir */}
      {picModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#111111]/35 backdrop-blur-[1px]"
            onClick={() => !switchingPic && setPicModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-md rounded-3xl border border-[#EAEAE8] bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-base font-semibold text-[#111111]">
                  Ganti PIC Kasir Aktif
                </h2>
                <p className="text-xs text-[#6B6B68] mt-0.5">
                  Pergantian PIC dicatat ke audit log dan berlaku untuk
                  transaksi berikutnya.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !switchingPic && setPicModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#EAEAE8] text-[#6B6B68] hover:text-[#111111]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {loadingPics ? (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#6B6B68]">
                <Loader2 className="h-4 w-4 animate-spin" />
                Memuat daftar karyawan aktif...
              </div>
            ) : (
              <form onSubmit={handleConfirmSwitchPic} className="space-y-4">
                <div className="space-y-2 max-h-52 overflow-y-auto">
                  {pics.map((pic) => {
                    const isCurrent = pic.id === session.picEmployeeId;
                    const isSelected = selectedPicId === pic.id;
                    return (
                      <button
                        key={pic.id}
                        type="button"
                        disabled={isCurrent || switchingPic}
                        onClick={() => setSelectedPicId(pic.id)}
                        className={`w-full flex items-center justify-between rounded-2xl border px-4 py-3 text-left text-sm transition-colors ${
                          isCurrent
                            ? 'border-[#EAEAE8] bg-[#F5F5F4] text-[#9A9A95] cursor-not-allowed'
                            : isSelected
                              ? 'border-[#111111] bg-[#111111] text-white'
                              : 'border-[#EAEAE8] bg-[#FAFAF9] text-[#111111] hover:bg-white'
                        }`}
                      >
                        <span className="font-medium">{pic.displayName}</span>
                        {isCurrent && (
                          <span className="text-[11px]">PIC Saat Ini</span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div>
                  <label
                    htmlFor="switch-pic-reason"
                    className="block text-xs font-medium text-[#6B6B68] mb-1.5"
                  >
                    Alasan Pergantian
                  </label>
                  <Input
                    id="switch-pic-reason"
                    value={switchReason}
                    onChange={(e) => setSwitchReason(e.target.value)}
                    placeholder="Contoh: Pergantian shift siang"
                    disabled={switchingPic}
                  />
                </div>

                {switchError && (
                  <div className="flex items-start gap-2 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{switchError}</span>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setPicModalOpen(false)}
                    disabled={switchingPic}
                  >
                    Batal
                  </Button>
                  <Button
                    type="submit"
                    disabled={switchingPic || !selectedPicId}
                  >
                    {switchingPic ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Menyimpan...
                      </>
                    ) : (
                      'Simpan PIC Baru'
                    )}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal: Konfirmasi Tutup Sesi Kasir */}
      {closeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#111111]/35 backdrop-blur-[1px]"
            onClick={() => !closingSession && setCloseModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-sm rounded-3xl border border-[#EAEAE8] bg-white p-6 shadow-xl space-y-4">
            <h2 className="text-base font-semibold text-[#111111]">
              Tutup Sesi Kasir?
            </h2>
            <p className="text-sm text-[#6B6B68] leading-relaxed">
              Sesi <strong className="text-[#111111]">{session.cashierSessionNumber}</strong>{' '}
              akan ditutup dan Anda akan kembali ke layar PIN.
            </p>

            {closeError && (
              <div className="flex items-start gap-2 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{closeError}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCloseModalOpen(false)}
                disabled={closingSession}
              >
                Batal
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => void handleCloseSession()}
                disabled={closingSession}
              >
                {closingSession ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Menutup Sesi...
                  </>
                ) : (
                  'Ya, Tutup Sesi'
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
