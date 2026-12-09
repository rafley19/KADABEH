import { requireAuthSession } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { listAvailableDiscountsForCashier } from '@/server/services/discount.service';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await requireAuthSession();
    const discounts = await listAvailableDiscountsForCashier();
    return okResponse({ discounts });
  } catch (err) {
    return handleApiError(err);
  }
}
