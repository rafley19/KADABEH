import { requireAuthSession } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const session = await requireAuthSession();
    return okResponse({ session });
  } catch (err) {
    return handleApiError(err);
  }
}
