import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { getFinancialReport } from '@/server/services/reports.service';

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
    return okResponse(report);
  } catch (err) {
    return handleApiError(err);
  }
}
