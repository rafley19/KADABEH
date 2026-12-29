import { NextResponse } from 'next/server';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError } from '@/lib/utils/api-response';
import {
  buildFinancialReportCsv,
  getFinancialReport,
} from '@/server/services/reports.service';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireOwnerFull();
    const url = new URL(request.url);
    const report = await getFinancialReport({
      fromDate: url.searchParams.get('from'),
      toDate: url.searchParams.get('to'),
      branchId: url.searchParams.get('branchId'),
    });
    const csv = buildFinancialReportCsv(report);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="laporan-ayam-telur-${report.range.from}-sd-${report.range.to}.csv"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
