import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import {
  deleteSuppliers,
  updateSupplier,
} from '@/server/services/purchasing.service';

export const dynamic = 'force-dynamic';

const patchSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  phone: z.string().max(40).optional(),
  contactPerson: z.string().max(100).optional(),
  address: z.string().max(300).optional(),
  notes: z.string().max(300).optional(),
  isActive: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: { id: string } }
) {
  try {
    const owner = await requireOwnerFull();
    const body = patchSchema.parse(await request.json());
    const updated = await updateSupplier({
      supplierId: context.params.id,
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
    const res = await deleteSuppliers({
      supplierIds: [context.params.id],
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(res);
  } catch (err) {
    return handleApiError(err);
  }
}
