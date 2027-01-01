'use client';

import * as React from 'react';
import { AlertCircle, Loader2, Power, RefreshCw } from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/utils/api-client';
import { formatRupiah, formatWibDateTime } from '@/lib/money';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

export interface OpenSessionRow {
  id: string;
  sessionNumber: string;
  branchName: string;
  picName: string;
  authMethod: string;
  openingCashIdr: string;
  startedAt: string;
}

const SESSION_COUNT_EVENT = 'kab-open-sessions-count';

export function LiveOpenSessionCount({
  initialCount,
}: {
  initialCount: number;
}) {
  const [count, setCount] = React.useState(initialCount);

  React.useEffect(() => {
    setCount(initialCount);
  }, [initialCount]);

  React.useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<number>).detail;
      if (typeof detail === 'number' && Number.isFinite(detail)) {
        setCount(detail);
      }
    };
    window.addEventListener(SESSION_COUNT_EVENT, handler);
    return () => {
      window.removeEventListener(SESSION_COUNT_EVENT, handler);
    };
  }, []);

  return <>{count}</>;
}

export function LiveOpenSessionsCard({
  initialSessions,
}: {
  initialSessions: OpenSessionRow[];
}) {
  const [sessions, setSessions] =
    React.useState<OpenSessionRow[]>(initialSessions);
  const [refreshing, setRefreshing] = React.useState(false);
  const [confirmSessionId, setConfirmSessionId] = React.useState<string | null>(
    null
  );
  const [confirmCloseAll, setConfirmCloseAll] = React.useState(false);
  const [closingId, setClosingId] = React.useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = React.useState<string | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    setSessions(initialSessions);
  }, [initialSessions]);

  const applyOverviewSessions = React.useCallback(
    (res?: {
      counts?: { openCashierSessions?: number };
      openSessions?: OpenSessionRow[];
    }) => {
      const nextSessions = res?.openSessions ?? [];
      setSessions(nextSessions);
      const nextCount =
        typeof res?.counts?.openCashierSessions === 'number'
          ? res.counts.openCashierSessions
          : nextSessions.length;
      window.dispatchEvent(
        new CustomEvent<number>(SESSION_COUNT_EVENT, { detail: nextCount })
      );
    },
    []
  );

  const fetchLatest = React.useCallback(
    async (manual = false) => {
      if (manual) setRefreshing(true);
      try {
        const res = await apiFetch<{
          counts?: { openCashierSessions?: number };
          openSessions?: OpenSessionRow[];
        }>('/api/internal/owner/overview', {
          method: 'GET',
          cache: 'no-store',
        });
        applyOverviewSessions(res);
      } catch {
        // Keep last known sessions if network hiccups
      } finally {
        if (manual) setRefreshing(false);
      }
    },
    [applyOverviewSessions]
  );

  React.useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchLatest(false);
      }
    }, 15000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchLatest(false);
      }
    };
    const handleFocus = () => {
      void fetchLatest(false);
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
    };
  }, [fetchLatest]);

  const handleCloseOne = async (sess: OpenSessionRow) => {
    if (closingId) return;
    setClosingId(sess.id);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await apiFetch<{
        closedCount: number;
        overview?: {
          counts?: { openCashierSessions?: number };
          openSessions?: OpenSessionRow[];
        };
      }>('/api/internal/owner/overview', {
        method: 'POST',
        body: JSON.stringify({ cashierSessionId: sess.id }),
      });
      setConfirmSessionId(null);
      setConfirmCloseAll(false);
      if (res.overview) {
        applyOverviewSessions(res.overview);
      } else {
        await fetchLatest(false);
      }
      setNoticeMsg(
        `Sesi ${sess.sessionNumber} (${sess.branchName}) berhasil ditutup oleh Owner.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menutup sesi kasir.'
      );
      setConfirmSessionId(null);
    } finally {
      setClosingId(null);
    }
  };

  const handleCloseAll = async () => {
    if (closingId || sessions.length === 0) return;
    setClosingId('ALL');
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await apiFetch<{
        closedCount: number;
        overview?: {
          counts?: { openCashierSessions?: number };
          openSessions?: OpenSessionRow[];
        };
      }>('/api/internal/owner/overview', {
        method: 'POST',
        body: JSON.stringify({ closeAll: true }),
      });
      setConfirmCloseAll(false);
      setConfirmSessionId(null);
      if (res.overview) {
        applyOverviewSessions(res.overview);
      } else {
        await fetchLatest(false);
      }
      setNoticeMsg(
        `${res.closedCount} sesi kasir aktif di semua cabang berhasil ditutup oleh Owner.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menutup semua sesi kasir.'
      );
      setConfirmCloseAll(false);
    } finally {
      setClosingId(null);
    }
  };

  return (
    <Card className="lg:col-span-2">
      <CardHeader className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2">
            Sesi Kasir Sedang Berjalan
            <Badge variant="success" className="text-[10px]">
              {sessions.length} aktif
            </Badge>
          </CardTitle>
          <CardDescription className="mt-1">
            Memantau cabang, metode autentikasi (Owner Mode Kasir vs PIN
            Karyawan), dan PIC penanggung jawab secara real-time. Owner dapat
            menutup sesi kasir setiap cabang jika kasir lupa menutupnya.
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0 self-start">
          {sessions.length > 1 &&
            (confirmCloseAll ? (
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  disabled={closingId !== null}
                  onClick={() => void handleCloseAll()}
                  className="bg-[#991B1B] hover:bg-[#7F1D1D] text-white"
                >
                  {closingId === 'ALL' ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Menutup...
                    </>
                  ) : (
                    `Ya, Tutup Semua (${sessions.length})`
                  )}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={closingId !== null}
                  onClick={() => setConfirmCloseAll(false)}
                >
                  Batal
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={closingId !== null}
                onClick={() => {
                  setConfirmSessionId(null);
                  setConfirmCloseAll(true);
                }}
                className="border-[#FECACA] text-[#991B1B] hover:bg-[#FEF2F2]"
              >
                <Power className="h-3.5 w-3.5" />
                Tutup Semua
              </Button>
            ))}

          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={refreshing || closingId !== null}
            onClick={() => void fetchLatest(true)}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
            />
            {refreshing ? 'Memperbarui...' : 'Perbarui'}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {noticeMsg && (
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#BBF7D0] bg-[#DCFCE7]/50 px-3.5 py-2.5 text-xs text-[#166534]">
            <span>{noticeMsg}</span>
            <button
              type="button"
              onClick={() => setNoticeMsg(null)}
              className="underline shrink-0"
            >
              Tutup
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {sessions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#EAEAE8] bg-[#FAFAF9] p-6 text-center text-sm text-[#6B6B68]">
            Belum ada sesi kasir yang sedang dibuka saat ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#EAEAE8] text-xs text-[#6B6B68]">
                  <th className="pb-2.5 font-medium">No. Sesi</th>
                  <th className="pb-2.5 font-medium">Cabang</th>
                  <th className="pb-2.5 font-medium">PIC Aktif</th>
                  <th className="pb-2.5 font-medium">Metode Masuk</th>
                  <th className="pb-2.5 font-medium text-right">Kas Awal</th>
                  <th className="pb-2.5 font-medium text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAEAE8]">
                {sessions.map((sess) => {
                  const isConfirming = confirmSessionId === sess.id;
                  const isClosingThis = closingId === sess.id;
                  return (
                    <tr key={sess.id}>
                      <td className="py-3 pr-3 font-medium text-[#111111] tabular-nums">
                        {sess.sessionNumber}
                        <div className="text-[11px] font-normal text-[#6B6B68]">
                          {formatWibDateTime(sess.startedAt)}
                        </div>
                      </td>
                      <td className="py-3 pr-3 text-[#111111]">
                        {sess.branchName}
                      </td>
                      <td className="py-3 pr-3 font-medium text-[#111111]">
                        {sess.picName}
                      </td>
                      <td className="py-3 pr-3">
                        <Badge
                          variant={
                            sess.authMethod === 'owner_pin' ||
                            sess.authMethod === 'owner_direct'
                              ? 'default'
                              : 'secondary'
                          }
                        >
                          {sess.authMethod === 'owner_direct'
                            ? 'Owner Langsung'
                            : sess.authMethod === 'owner_pin'
                              ? 'PIN Owner (Mode Kasir)'
                              : 'PIN Karyawan'}
                        </Badge>
                      </td>
                      <td className="py-3 pr-3 text-right font-medium tabular-nums text-[#111111]">
                        {formatRupiah(sess.openingCashIdr)}
                      </td>
                      <td className="py-3 pl-2 text-right whitespace-nowrap">
                        {isConfirming ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={closingId !== null}
                              onClick={() => void handleCloseOne(sess)}
                              className="inline-flex items-center gap-1 rounded-full bg-[#991B1B] px-3 py-1 text-xs font-medium text-white hover:bg-[#7F1D1D] disabled:opacity-50"
                            >
                              {isClosingThis ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : null}
                              {isClosingThis ? 'Menutup...' : 'Ya, Tutup'}
                            </button>
                            <button
                              type="button"
                              disabled={closingId !== null}
                              onClick={() => setConfirmSessionId(null)}
                              className="rounded-full border border-[#EAEAE8] bg-white px-2.5 py-1 text-xs text-[#6B6B68] hover:text-[#111111] disabled:opacity-50"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={closingId !== null}
                            onClick={() => {
                              setConfirmCloseAll(false);
                              setConfirmSessionId(sess.id);
                            }}
                            className="inline-flex items-center gap-1 rounded-full border border-[#FECACA] bg-white px-3 py-1 text-xs font-medium text-[#991B1B] hover:bg-[#FEF2F2] transition-colors disabled:opacity-50"
                          >
                            <Power className="h-3 w-3" />
                            Tutup Sesi
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
