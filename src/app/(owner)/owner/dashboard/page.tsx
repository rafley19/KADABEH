import Link from 'next/link';
import {
  Activity,
  Banknote,
  MapPin,
  Package,
  Plus,
  Receipt,
  Store,
} from 'lucide-react';
import { formatRupiah, formatWibDateTime } from '@/lib/money';
import { getOwnerOverviewData } from '@/server/services/owner-overview.service';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

export const dynamic = 'force-dynamic';

export default async function OwnerDashboardPage() {
  const overview = await getOwnerOverviewData();

  const metrics = [
    {
      label: 'Omzet Hari Ini (WIB)',
      value: formatRupiah(overview.counts.todayRevenueIdr),
      sub: `${overview.counts.todayOrders} transaksi final selesai`,
      icon: Banknote,
    },
    {
      label: 'Transfer Perlu Cek',
      value: overview.counts.pendingTransfers,
      sub: 'Menunggu verifikasi mutasi Owner',
      icon: Receipt,
    },
    {
      label: 'Produk Terdaftar',
      value: overview.counts.products,
      sub: `${overview.counts.categories} kategori aktif`,
      icon: Package,
    },
    {
      label: 'Sesi Kasir Berjalan',
      value: overview.counts.openCashierSessions,
      sub: `${overview.counts.activeEmployees} PIC di ${overview.counts.branches} cabang`,
      icon: Store,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#6B6B68]">
            Ringkasan Operasional • Tahap 3 Aktif
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111111] mt-1">
            Dashboard{' '}
            <span className="font-serif italic font-normal">Owner</span>
          </h1>
          <p className="text-sm text-[#6B6B68] mt-1">
            Pantau omzet hari ini, verifikasi bukti transfer, kelola katalog
            produk, stok, dan sesi kasir secara real-time.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline">
            <Link href="/owner/produk">
              <Plus className="h-4 w-4" />
              Kelola Produk
            </Link>
          </Button>
          <Button asChild>
            <Link href="/owner/kasir">
              <Store className="h-4 w-4" />
              Buka Kasir
            </Link>
          </Button>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {metrics.map((metric) => {
          const Icon = metric.icon;
          return (
            <Card key={metric.label} className="p-5">
              <div className="flex items-start justify-between">
                <p className="text-xs font-medium text-[#6B6B68]">
                  {metric.label}
                </p>
                <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-[#F5F5F4] border border-[#EAEAE8] text-[#111111]">
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-3 text-2xl font-bold tracking-tight text-[#111111] tabular-nums">
                {metric.value}
              </p>
              <p className="mt-1 text-xs text-[#6B6B68]">{metric.sub}</p>
            </Card>
          );
        })}
      </div>

      {/* Open Cashier Sessions + Branch GPS Status */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Sesi Kasir Sedang Berjalan</CardTitle>
            <CardDescription>
              Memantau cabang, metode autentikasi (Owner Mode Kasir vs PIN
              Karyawan), dan PIC penanggung jawab secara real-time.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {overview.openSessions.length === 0 ? (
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
                    {overview.openSessions.map((sess) => (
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

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MapPin className="h-4 w-4" />
              Konfigurasi Cabang
            </CardTitle>
            <CardDescription>
              Batas radius &amp; akurasi GPS karyawan per cabang.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {overview.branchesList.map((branch) => (
              <div
                key={branch.id}
                className="rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] p-4 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-[#111111]">
                    {branch.name}
                  </p>
                  <Badge variant={branch.isActive ? 'success' : 'secondary'}>
                    {branch.code}
                  </Badge>
                </div>
                <p className="text-xs text-[#6B6B68]">{branch.address}</p>
                <div className="pt-1 flex flex-wrap gap-2 text-[11px] text-[#111111] tabular-nums">
                  <span className="rounded-full bg-white border border-[#EAEAE8] px-2.5 py-0.5">
                    Radius: ≤ {branch.radiusMeters} m
                  </span>
                  <span className="rounded-full bg-white border border-[#EAEAE8] px-2.5 py-0.5">
                    Akurasi GPS: ≤ {branch.maxGpsAccuracyMeters} m
                  </span>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* Location Verification Logs + Recent Audit Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MapPin className="h-4 w-4" />
              Log Verifikasi Lokasi GPS Terbaru
            </CardTitle>
            <CardDescription>
              Setiap percobaan masuk karyawan dicatat lengkap beserta jarak &amp;
              akurasi.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {overview.recentLocationLogs.length === 0 ? (
              <p className="text-sm text-[#6B6B68] py-4 text-center">
                Belum ada percobaan verifikasi lokasi karyawan.
              </p>
            ) : (
              <div className="space-y-2.5">
                {overview.recentLocationLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-4 py-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-[#111111]">
                        {log.branchName}
                      </p>
                      <p className="text-[#6B6B68] tabular-nums mt-0.5">
                        {formatWibDateTime(log.createdAt)}
                        {log.distanceMeters
                          ? ` • Jarak ${log.distanceMeters} m`
                          : ''}
                        {log.accuracyMeters
                          ? ` • Akurasi ${log.accuracyMeters} m`
                          : ''}
                      </p>
                    </div>
                    <Badge
                      variant={log.status === 'passed' ? 'success' : 'danger'}
                    >
                      {log.status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-4 w-4" />
              Audit Log Keamanan Terbaru
            </CardTitle>
            <CardDescription>
              Rekam jejak autentikasi PIN, login Owner, dan perubahan PIC.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {overview.recentAuditLogs.length === 0 ? (
              <p className="text-sm text-[#6B6B68] py-4 text-center">
                Belum ada aktivitas audit tercatat.
              </p>
            ) : (
              <div className="space-y-2.5">
                {overview.recentAuditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex items-start justify-between gap-3 rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-4 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#111111] truncate">
                        {log.action}
                      </p>
                      <p className="text-[#6B6B68] mt-0.5 truncate">
                        {log.reason || log.entityType}
                      </p>
                    </div>
                    <span className="shrink-0 text-[11px] text-[#6B6B68] tabular-nums">
                      {formatWibDateTime(log.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
