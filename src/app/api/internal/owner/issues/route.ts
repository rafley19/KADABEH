import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { listIssueReportsAndAdjustmentsForOwner } from '@/server/services/revision.service';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireOwnerFull();
    const url = new URL(request.url);
    const q = url.searchParams.get('q') || undefined;
    const data = await listIssueReportsAndAdjustmentsForOwner({
      orderQuery: q,
    });
    return okResponse(data);
  } catch (err) {
    return handleApiError(err);
  }
}
