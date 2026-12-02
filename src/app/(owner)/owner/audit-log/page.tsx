'use client';

import * as React from 'react';
import { Activity, AlertCircle, Loader2, Search } from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/utils/api-client';
import { formatWibDateTime } from '@/lib/money';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  reason: string;
  ipAddress: string;
  afterJson: unknown;
  createdAt: string;
}

export default function OwnerAuditLogPage() {
  const [logs, setLogs] = React.useState<AuditRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [search, setSearch] = React.useState('');

  React.useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const res = await apiFetch<{ logs: AuditRow[] }>(
          '/api/internal/owner/audit-logs'
        );
        if (!active) return;
        setLogs(res.logs || []);
      } catch (err) {
        if (!active) return;
        setErrorMsg(
          err instanceof ApiClientError
            ? err.message
            : 'Gagal memuat audit log.'
        );
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        l.action.toLowerCase().includes(q) ||
        l.entityType.toLowerCase().includes(q) ||
        l.reason.toLowerCase().includes(q)
    );
  }, [logs, search]);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#6B6B68]">
          Jejak Keamanan &amp; Aktivitas Permanen
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111111] mt-1">
          Audit{' '}
          <span className="font-serif italic font-normal">Log</span>
        </h1>
      </div>

      <Card className="p-4">
        <div className="relative">
          <Search className="h-4 w-4 text-[#9A9A95] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter aksi (misal: ORDER_COMPLETED, ORDER_REVISED, PIN_LOGIN)..."
            className="pl-10"
          />
        </div>
      </Card>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Activity className="h-4 w-4" />
            Log Aktivitas Terbaru ({filtered.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#6B6B68]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Memuat audit log...
            </div>
          ) : (
            <div className="divide-y divide-[#EAEAE8]">
              {filtered.map((log) => (
                <div
                  key={log.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="default">{log.action}</Badge>
                      <span className="text-[#6B6B68]">{log.entityType}</span>
                    </div>
                    {log.reason && (
                      <p className="text-[#111111]">{log.reason}</p>
                    )}
                    {log.afterJson !== null && log.afterJson !== undefined && (
                      <p className="font-mono text-[10px] text-[#6B6B68] break-all">
                        {JSON.stringify(log.afterJson)}
                      </p>
                    )}
                  </div>
                  <div className="shrink-0 text-right tabular-nums text-[#9A9A95]">
                    <p>{formatWibDateTime(log.createdAt)}</p>
                    {log.ipAddress && <p>{log.ipAddress}</p>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
