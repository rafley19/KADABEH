import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { listAuditLogsForOwner } from '@/server/services/management.service';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireOwnerFull();
    const url = new URL(request.url);
    const logs = await listAuditLogsForOwner({
      actionFilter: url.searchParams.get('action'),
      limit: 120,
    });
    return okResponse({ logs });
  } catch (err) {
    return handleApiError(err);
  }
}
