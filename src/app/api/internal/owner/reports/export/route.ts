import { NextResponse } from 'next/server';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError } from '@/lib/utils/api-response';
import {
  buildFinancialReportXlsx,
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
    const xlsxBuffer = buildFinancialReportXlsx(report);
    return new NextResponse(new Uint8Array(xlsxBuffer), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="laporan-keuangan-kandang-ayam-babeh-${report.range.from}-sd-${report.range.to}.xlsx"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
