'use client';

import * as React from 'react';
import { RefreshCw } from 'lucide-react';
import { apiFetch } from '@/lib/utils/api-client';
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

  React.useEffect(() => {
    setSessions(initialSessions);
  }, [initialSessions]);

  const fetchLatest = React.useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const res = await apiFetch<{
        counts?: { openCashierSessions?: number };
        openSessions?: OpenSessionRow[];
      }>('/api/internal/owner/overview');
      const nextSessions = res.openSessions ?? [];
      setSessions(nextSessions);
      const nextCount =
        typeof res.counts?.openCashierSessions === 'number'
          ? res.counts.openCashierSessions
          : nextSessions.length;
      window.dispatchEvent(
        new CustomEvent<number>(SESSION_COUNT_EVENT, { detail: nextCount })
      );
    } catch {
      // Keep last known sessions if network hiccups
    } finally {
      if (manual) setRefreshing(false);
    }
  }, []);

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
            Karyawan), dan PIC penanggung jawab secara real-time. Sesi yang
            sudah tutup otomatis hilang.
          </CardDescription>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={refreshing}
          onClick={() => void fetchLatest(true)}
          className="shrink-0 self-start"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
          />
          {refreshing ? 'Memperbarui...' : 'Perbarui'}
        </Button>
      </CardHeader>
      <CardContent>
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
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAEAE8]">
                {sessions.map((sess) => (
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
                    <td className="py-3 text-right font-medium tabular-nums text-[#111111]">
                      {formatRupiah(sess.openingCashIdr)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
