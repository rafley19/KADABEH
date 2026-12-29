import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { getOwnerOverviewData } from '@/server/services/owner-overview.service';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await requireOwnerFull();
    const overview = await getOwnerOverviewData();
    return okResponse(overview);
  } catch (err) {
    return handleApiError(err);
  }
}
