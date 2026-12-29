import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import {
  deleteOrArchiveDiscount,
  updateDiscount,
} from '@/server/services/discount.service';

export const dynamic = 'force-dynamic';

const patchSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  code: z.string().trim().min(3).max(40).optional(),
  discountType: z.enum(['fixed', 'percentage']).optional(),
  value: z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,2})?$/, 'Nilai diskon tidak valid.')
    .optional(),
  targetProductId: z.string().uuid().nullable().optional(),
  minQtyBase: z
    .string()
    .trim()
    .regex(/^(\d+(\.\d{1,4})?)?$/, 'Minimal jumlah pembelian tidak valid.')
    .nullable()
    .optional(),
  maxUses: z.number().int().min(1).nullable().optional(),
  isActive: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: { id: string } }
) {
  try {
    const owner = await requireOwnerFull();
    const body = patchSchema.parse(await request.json());
    const updated = await updateDiscount({
      discountId: context.params.id,
      ...body,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(updated);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: { id: string } }
) {
  try {
    const owner = await requireOwnerFull();
    const result = await deleteOrArchiveDiscount({
      discountId: context.params.id,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(result);
  } catch (err) {
    return handleApiError(err);
  }
}
