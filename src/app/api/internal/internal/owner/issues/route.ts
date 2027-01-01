import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { listIssueReportsAndAdjustmentsForOwner } from '@/server/services/revision.service';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const url = new URL(request.url);
    const q = url.searchParams.get('q') || undefined;
    const branchId = url.searchParams.get('branchId') || owner.branchId || null;
    const data = await listIssueReportsAndAdjustmentsForOwner({
      orderQuery: q,
      branchId,
    });
    return okResponse({ branchId, ...data });
  } catch (err) {
    return handleApiError(err);
  }
}
