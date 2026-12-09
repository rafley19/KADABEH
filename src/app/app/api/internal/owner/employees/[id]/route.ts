import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import {
  deleteEmployeePic,
  updateEmployeePic,
} from '@/server/services/management.service';

export const dynamic = 'force-dynamic';

const patchSchema = z.object({
  displayName: z.string().trim().min(2).max(120).optional(),
  branchId: z.string().uuid().optional(),
  phone: z.string().max(40).optional(),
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
    const res = await updateEmployeePic({
      employeeProfileId: context.params.id,
      ...body,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(res);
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
    const res = await deleteEmployeePic({
      employeeProfileId: context.params.id,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(res);
  } catch (err) {
    return handleApiError(err);
  }
}
