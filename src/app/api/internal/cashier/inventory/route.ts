import { requireActiveCashierSession } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { getInventoryForCashier } from '@/server/services/inventory.service';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const session = await requireActiveCashierSession();
    const items = await getInventoryForCashier(session.branchId!);
    return okResponse({ branchId: session.branchId, items });
  } catch (err) {
    return handleApiError(err);
  }
}
