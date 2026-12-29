'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Boxes,
  Building2,
  ClipboardList,
  LogOut,
  Menu,
  Package,
  Percent,
  Printer,
  Receipt,
  Settings,
  ShoppingBag,
  Store,
  Tag,
  Truck,
  Users,
  Wallet,
  X,
  LayoutDashboard,
} from 'lucide-react';
import type { ActiveAuthContext } from '@/lib/auth/session';
import { apiFetch } from '@/lib/utils/api-client';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

interface OwnerNavItem {
  label: string;
  href?: string;
  stage?: string;
  icon: React.ComponentType<{ className?: string }>;
}

const OWNER_NAV_GROUPS: Array<{ title: string; items: OwnerNavItem[] }> = [
  {
    title: 'Utama',
    items: [
      { label: 'Dashboard', href: '/owner/dashboard', icon: LayoutDashboard },
      { label: 'Kasir', href: '/owner/kasir', icon: Store },
      { label: 'Transaksi', href: '/owner/transaksi', icon: Receipt },
      {
        label: 'Laporan Kesalahan Transaksi',
        href: '/owner/kesalahan-transaksi',
        icon: AlertTriangle,
      },
    ],
  },
  {
    title: 'Katalog & Stok',
    items: [
      { label: 'Produk', href: '/owner/produk', icon: Package },
      { label: 'Harga Produk', href: '/owner/harga', icon: Tag },
      { label: 'Stok Produk', href: '/owner/stok', icon: Boxes },
      { label: 'Pembelian', href: '/owner/pembelian', icon: ShoppingBag },
      { label: 'Supplier', href: '/owner/supplier', icon: Truck },
    ],
  },
  {
    title: 'Keuangan & Promo',
    items: [
      { label: 'Pengeluaran', href: '/owner/pengeluaran', icon: Wallet },
      { label: 'Manajemen Diskon', href: '/owner/diskon', icon: Percent },
      { label: 'Laporan', href: '/owner/laporan', icon: BarChart3 },
      {
        label: 'Penutupan Kas',
        href: '/owner/penutupan-kas',
        icon: ClipboardList,
      },
    ],
  },
  {
    title: 'Tim & Pengaturan',
    items: [
      { label: 'Karyawan', href: '/owner/karyawan', icon: Users },
      { label: 'Audit Log', href: '/owner/audit-log', icon: Activity },
      { label: 'Manajemen Cabang', href: '/owner/cabang', icon: Building2 },
      { label: 'Pengaturan', href: '/owner/pengaturan', icon: Settings },
      {
        label: 'Pengaturan Struk',
        href: '/owner/pengaturan-struk',
        icon: Printer,
      },
    ],
  },
];

export function OwnerShell({
  session,
  children,
}: {
  session: ActiveAuthContext;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [loggingOut, setLoggingOut] = React.useState(false);
  const [branches, setBranches] = React.useState<
    Array<{ id: string; code: string; name: string }>
  >([]);
  const [activeBranchId, setActiveBranchId] = React.useState<string>(
    session.branchId || ''
  );
  const [switchingBranch, setSwitchingBranch] = React.useState(false);

  const loadOwnerBranches = React.useCallback(async () => {
    try {
      const res = await apiFetch<{
        activeBranchId: string | null;
        branches: Array<{ id: string; code: string; name: string }>;
      }>('/api/internal/owner/active-branch');
      setBranches(res.branches || []);
      if (res.activeBranchId) {
        setActiveBranchId(res.activeBranchId);
      }
    } catch {
      // Non-blocking fallback
    }
  }, []);

  React.useEffect(() => {
    void loadOwnerBranches();
  }, [loadOwnerBranches]);

  React.useEffect(() => {
    const onBranchChanged = (ev: Event) => {
      const nextId = (ev as CustomEvent<{ branchId?: string }>).detail
        ?.branchId;
      if (nextId) {
        setActiveBranchId(nextId);
      }
    };
    const onBranchesUpdated = () => {
      void loadOwnerBranches();
    };
    window.addEventListener('owner-branch-changed', onBranchChanged);
    window.addEventListener('owner-branches-updated', onBranchesUpdated);
    return () => {
      window.removeEventListener('owner-branch-changed', onBranchChanged);
      window.removeEventListener('owner-branches-updated', onBranchesUpdated);
    };
  }, [loadOwnerBranches]);

  const handleSwitchBranch = async (nextBranchId: string) => {
    if (!nextBranchId || switchingBranch) return;
    setSwitchingBranch(true);
    setActiveBranchId(nextBranchId);
    try {
      await apiFetch('/api/internal/owner/active-branch', {
        method: 'PATCH',
        body: JSON.stringify({ branchId: nextBranchId }),
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('owner-branch-changed', {
            detail: { branchId: nextBranchId },
          })
        );
      }
      router.refresh();
    } catch {
      // Revert visual selection on failure
    } finally {
      setSwitchingBranch(false);
    }
  };

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await apiFetch('/api/internal/auth/logout', { method: 'POST' });
    } finally {
      router.push('/');
      router.refresh();
    }
  };

  const renderNavContent = () => (
    <div className="flex h-full flex-col">
      <div className="px-5 py-6 border-b border-[#EAEAE8]">
        <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-[#6B6B68]">
          Panel Owner
        </p>
        <p className="text-lg font-bold tracking-tight text-[#111111] mt-1 leading-tight">
          KANDANG AYAM{' '}
          <span className="font-bold">BABEH</span>
        </p>

        {branches.length > 0 && (
          <div className="mt-3">
            <label className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-[#6B6B68] mb-1">
              Cabang Aktif
            </label>
            <select
              value={activeBranchId}
              onChange={(e) => void handleSwitchBranch(e.target.value)}
              disabled={switchingBranch}
              aria-label="Pilih cabang aktif Owner"
              className="h-9 w-full rounded-xl border border-[#EAEAE8] bg-[#FAFAF9] px-2.5 text-xs font-semibold text-[#111111] focus:border-[#111111] focus:bg-white focus:outline-none"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {OWNER_NAV_GROUPS.map((group) => (
          <div key={group.title}>
            <p className="px-3 mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#9A9A95]">
              {group.title}
            </p>
            <ul className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                if (item.href) {
                  const isActive = pathname === item.href;
                  return (
                    <li key={item.label}>
                      <Link
                        href={item.href}
                        onClick={() => setMobileOpen(false)}
                        className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-medium transition-colors ${
                          isActive
                            ? 'bg-[#111111] text-white'
                            : 'text-[#111111] hover:bg-[#F5F5F4]'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </Link>
                    </li>
                  );
                }

                return (
                  <li key={item.label}>
                    <div
                      title={`Menu ini akan aktif pada ${item.stage}`}
                      className="flex items-center justify-between gap-2 rounded-2xl px-3 py-2 text-sm text-[#9A9A95] cursor-default select-none"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <Icon className="h-4 w-4 shrink-0 opacity-70" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      <span className="shrink-0 rounded-full border border-[#EAEAE8] bg-[#FAFAF9] px-2 py-0.5 text-[10px] font-medium text-[#9A9A95]">
                        {item.stage}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-[#EAEAE8] p-4 space-y-3">
        <div className="px-2">
          <p className="text-xs font-semibold text-[#111111] truncate">
            {session.authenticatorName}
          </p>
          <p className="text-[11px] text-[#6B6B68] truncate">
            {session.authenticatorEmail || 'Owner — Akses Penuh'}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-full justify-center"
          onClick={handleLogout}
          disabled={loggingOut}
        >
          <LogOut className="h-3.5 w-3.5" />
          {loggingOut ? 'Keluar...' : 'Keluar'}
        </Button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F5F5F4] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-72 shrink-0 p-3">
        <div className="sticky top-3 h-[calc(100vh-1.5rem)] rounded-3xl border border-[#EAEAE8] bg-white overflow-hidden">
          {renderNavContent()}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#111111]/30 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 w-72 max-w-[85vw] bg-white h-full border-r border-[#EAEAE8] shadow-xl">
            <button
              type="button"
              aria-label="Tutup menu"
              onClick={() => setMobileOpen(false)}
              className="absolute right-4 top-5 flex h-8 w-8 items-center justify-center rounded-full border border-[#EAEAE8] bg-white text-[#111111]"
            >
              <X className="h-4 w-4" />
            </button>
            {renderNavContent()}
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between border-b border-[#EAEAE8] bg-white/95 backdrop-blur px-4 py-3">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#EAEAE8] text-[#111111]"
            aria-label="Buka menu navigasi"
          >
            <Menu className="h-4 w-4" />
          </button>
          <span className="text-sm font-bold text-[#111111]">
            KANDANG AYAM{' '}
            <span className="font-bold">BABEH</span>
          </span>
          <Badge variant="default">Owner</Badge>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
