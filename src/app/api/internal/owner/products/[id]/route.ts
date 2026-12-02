import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { updateProduct } from '@/server/services/catalog.service';

export const dynamic = 'force-dynamic';

const updateProductSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  categoryId: z.string().uuid().optional(),
  description: z.string().max(400).optional(),
  photoUrl: z.string().max(1000).optional(),
  isActive: z.boolean().optional(),
  lowStockThresholdBase: z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,4})?$/)
    .optional(),
  branchId: z.string().uuid().optional().nullable(),
});

export async function PATCH(
  request: Request,
  context: { params: { id: string } }
) {
  try {
    const owner = await requireOwnerFull();
    const body = updateProductSchema.parse(await request.json());
    const updated = await updateProduct({
      productId: context.params.id,
      ...body,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(updated);
  } catch (err) {
    return handleApiError(err);
  }
}
