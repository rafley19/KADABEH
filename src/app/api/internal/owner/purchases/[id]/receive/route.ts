import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { receivePurchaseAndRecalculateWac } from '@/server/services/purchasing.service';

export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: { id: string } }
) {
  try {
    const owner = await requireOwnerFull();
    const res = await receivePurchaseAndRecalculateWac({
      purchaseId: context.params.id,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(res);
  } catch (err) {
    return handleApiError(err);
  }
}
