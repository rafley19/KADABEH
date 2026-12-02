'use client';

import * as React from 'react';
import {
  AlertCircle,
  BarChart3,
  Download,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/utils/api-client';
import { formatRupiah } from '@/lib/money';
import type { FinancialReportData } from '@/server/services/reports.service';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

function methodLabel(m: string): string {
  if (m === 'bank_transfer') return 'Transfer Bank';
  if (m === 'qris') return 'QRIS';
  return 'Tunai';
}

export default function OwnerReportsPage() {
  const [fromDate, setFromDate] = React.useState('');
  const [toDate, setToDate] = React.useState('');
  const [report, setReport] = React.useState<FinancialReportData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const loadReport = React.useCallback(async (from?: string, to?: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams();
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const data = await apiFetch<FinancialReportData>(
        `/api/internal/owner/reports${qs}`
      );
      setReport(data);
      if (!from) setFromDate(data.range.from);
      if (!to) setToDate(data.range.to);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat laporan keuangan.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const exportUrl = React.useMemo(() => {
    const params = new URLSearchParams();
    if (fromDate) params.set('from', fromDate);
    if (toDate) params.set('to', toDate);
    return `/api/internal/owner/reports/export?${params.toString()}`;
  }, [fromDate, toDate]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#6B6B68]">
            Analisis Keuangan • Hanya Transaksi Final Aktif
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111111] mt-1">
            Laporan{' '}
            <span className="font-serif italic font-normal">Keuangan</span>
          </h1>
        </div>

        <Button asChild variant="outline">
          <a href={exportUrl} download>
            <Download className="h-4 w-4" />
            Export CSV (Excel)
          </a>
        </Button>
      </div>

      {/* Period Filter */}
      <Card className="p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadReport(fromDate, toDate);
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <div>
            <label className="block text-xs font-medium text-[#6B6B68] mb-1">
              Dari Tanggal
            </label>
            <Input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-44"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#6B6B68] mb-1">
              Sampai Tanggal
            </label>
            <Input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="w-44"
            />
          </div>
          <Button type="submit" disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Tampilkan
          </Button>
        </form>
      </Card>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {loading || !report ? (
        <Card className="p-12 flex items-center justify-center gap-2 text-sm text-[#6B6B68]">
          <Loader2 className="h-4 w-4 animate-spin" />
          Menghitung laporan keuangan...
        </Card>
      ) : (
        <>
          {/* Summary KPI Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <Card className="p-5">
              <p className="text-xs text-[#6B6B68]">Omzet Bersih</p>
              <p className="text-2xl font-bold text-[#111111] tabular-nums mt-1.5">
                {formatRupiah(report.summary.netRevenueIdr)}
              </p>
              <p className="text-xs text-[#6B6B68] mt-1 tabular-nums">
                {report.summary.orderCount} transaksi • Diskon{' '}
                {formatRupiah(report.summary.discountTotalIdr)}
              </p>
            </Card>
            <Card className="p-5">
              <p className="text-xs text-[#6B6B68]">Total HPP (COGS)</p>
              <p className="text-2xl font-bold text-[#111111] tabular-nums mt-1.5">
                {formatRupiah(report.summary.cogsIdr)}
              </p>
              <p className="text-xs text-[#6B6B68] mt-1">
                Berdasarkan snapshot WAC saat jual
              </p>
            </Card>
            <Card className="p-5">
              <p className="text-xs text-[#6B6B68]">Laba Kotor</p>
              <p className="text-2xl font-bold text-[#166534] tabular-nums mt-1.5">
                {formatRupiah(report.summary.grossProfitIdr)}
              </p>
              <p className="text-xs text-[#6B6B68] mt-1 tabular-nums">
                Pengeluaran: {formatRupiah(report.summary.expensesIdr)}
              </p>
            </Card>
            <Card className="p-5 border-[#111111]">
              <p className="text-xs text-[#6B6B68]">Laba Bersih</p>
              <p
                className={`text-2xl font-bold tabular-nums mt-1.5 ${
                  Number(report.summary.netProfitIdr) >= 0
                    ? 'text-[#166534]'
                    : 'text-[#991B1B]'
                }`}
              >
                {formatRupiah(report.summary.netProfitIdr)}
              </p>
              <p className="text-xs text-[#6B6B68] mt-1">
                Laba Kotor − Pengeluaran Operasional
              </p>
            </Card>
          </div>

          {/* Payment Method + PIC Performance */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <BarChart3 className="h-4 w-4" />
                  Ringkasan per Metode Pembayaran
                </CardTitle>
              </CardHeader>
              <CardContent>
                {report.paymentBreakdown.length === 0 ? (
                  <p className="text-sm text-[#6B6B68]">
                    Belum ada penjualan pada periode ini.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {report.paymentBreakdown.map((p) => (
                      <div
                        key={p.method}
                        className="flex items-center justify-between rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-4 py-3 text-sm tabular-nums"
                      >
                        <div>
                          <p className="font-semibold text-[#111111]">
                            {methodLabel(p.method)}
                          </p>
                          <p className="text-xs text-[#6B6B68]">
                            {p.count} transaksi
                          </p>
                        </div>
                        <span className="font-bold text-[#111111]">
                          {formatRupiah(p.totalIdr)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Performa Kasir / PIC</CardTitle>
                <CardDescription>
                  Rekap transaksi final per penanggung jawab kasir.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {report.picPerformance.length === 0 ? (
                  <p className="text-sm text-[#6B6B68]">Belum ada data PIC.</p>
                ) : (
                  <div className="space-y-2.5">
                    {report.picPerformance.map((p) => (
                      <div
                        key={p.picName}
                        className="flex items-center justify-between rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-4 py-3 text-sm tabular-nums"
                      >
                        <div>
                          <p className="font-semibold text-[#111111]">
                            {p.picName}
                          </p>
                          <p className="text-xs text-[#6B6B68]">
                            {p.orderCount} transaksi
                          </p>
                        </div>
                        <span className="font-bold text-[#111111]">
                          {formatRupiah(p.revenueIdr)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Top Products */}
          <Card>
            <CardHeader>
              <CardTitle>Produk Terlaris</CardTitle>
            </CardHeader>
            <CardContent>
              {report.topProducts.length === 0 ? (
                <p className="text-sm text-[#6B6B68]">
                  Belum ada produk terjual pada periode ini.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-[#EAEAE8] text-xs text-[#6B6B68]">
                        <th className="pb-2 font-medium">Produk</th>
                        <th className="pb-2 font-medium text-right">
                          Qty Terjual
                        </th>
                        <th className="pb-2 font-medium text-right">Omzet</th>
                        <th className="pb-2 font-medium text-right">
                          Laba Kotor
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EAEAE8] tabular-nums">
                      {report.topProducts.map((tp) => (
                        <tr key={`${tp.productName}-${tp.unitCode}`}>
                          <td className="py-3 pr-3 font-medium text-[#111111]">
                            {tp.productName}{' '}
                            <Badge variant="secondary" className="ml-1">
                              {tp.unitCode}
                            </Badge>
                          </td>
                          <td className="py-3 pr-3 text-right">
                            {tp.qtySold} {tp.unitCode}
                          </td>
                          <td className="py-3 pr-3 text-right font-bold">
                            {formatRupiah(tp.revenueIdr)}
                          </td>
                          <td className="py-3 text-right font-medium text-[#166534]">
                            {formatRupiah(tp.profitIdr)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
