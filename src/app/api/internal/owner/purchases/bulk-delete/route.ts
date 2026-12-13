import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { deletePurchases } from '@/server/services/purchasing.service';

export const dynamic = 'force-dynamic';

const bulkDeleteSchema = z.object({
  ids: z.array(z.string().uuid()).min(1, 'Pilih minimal 1 pembelian.'),
});

export async function POST(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const body = bulkDeleteSchema.parse(await request.json());
    const res = await deletePurchases({
      purchaseIds: body.ids,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(res);
  } catch (err) {
    return handleApiError(err);
  }
}
