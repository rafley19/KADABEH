import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import {
  deleteOrdersForOwner,
  listOrdersForOwner,
} from '@/server/services/order.service';

export const dynamic = 'force-dynamic';

const deleteOrdersSchema = z.object({
  orderIds: z.array(z.string().uuid()).min(1, 'Pilih minimal satu transaksi.'),
  restoreStock: z.boolean().optional().default(true),
});

export async function GET(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const url = new URL(request.url);
    const branchId = url.searchParams.get('branchId') || owner.branchId;
    const paymentStatus = url.searchParams.get('paymentStatus');
    const orders = await listOrdersForOwner({
      branchId: branchId || null,
      paymentStatus: paymentStatus || null,
    });
    return okResponse({ branchId: branchId || null, orders });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const body = deleteOrdersSchema.parse(await request.json());
    const result = await deleteOrdersForOwner({
      orderIds: body.orderIds,
      restoreStock: body.restoreStock,
      ownerUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(result);
  } catch (err) {
    return handleApiError(err);
  }
}
