import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { listOrdersForOwner } from '@/server/services/order.service';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireOwnerFull();
    const url = new URL(request.url);
    const branchId = url.searchParams.get('branchId');
    const paymentStatus = url.searchParams.get('paymentStatus');
    const orders = await listOrdersForOwner({
      branchId: branchId || null,
      paymentStatus: paymentStatus || null,
    });
    return okResponse({ orders });
  } catch (err) {
    return handleApiError(err);
  }
}
