import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { verifyBankTransferPayment } from '@/server/services/order.service';

export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: { id: string } }
) {
  try {
    const owner = await requireOwnerFull();
    const result = await verifyBankTransferPayment({
      orderId: context.params.id,
      ownerUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(result);
  } catch (err) {
    return handleApiError(err);
  }
}
