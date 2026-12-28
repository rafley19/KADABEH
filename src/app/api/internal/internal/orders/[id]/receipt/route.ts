import { requireAuthSession } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { getReceiptData } from '@/server/services/order.service';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  context: { params: { id: string } }
) {
  try {
    const session = await requireAuthSession();
    const receipt = await getReceiptData(context.params.id, session);
    return okResponse(receipt);
  } catch (err) {
    return handleApiError(err);
  }
}
