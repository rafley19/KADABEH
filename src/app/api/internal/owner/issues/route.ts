import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { listIssueReportsAndAdjustmentsForOwner } from '@/server/services/revision.service';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await requireOwnerFull();
    const data = await listIssueReportsAndAdjustmentsForOwner();
    return okResponse(data);
  } catch (err) {
    return handleApiError(err);
  }
}
