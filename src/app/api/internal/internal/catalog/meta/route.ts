import { requireAuthSession } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { getCatalogMeta } from '@/server/services/catalog.service';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await requireAuthSession();
    const meta = await getCatalogMeta();
    return okResponse(meta);
  } catch (err) {
    return handleApiError(err);
  }
}
