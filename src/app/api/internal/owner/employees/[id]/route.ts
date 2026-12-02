import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { toggleEmployeePicStatus } from '@/server/services/management.service';

export const dynamic = 'force-dynamic';

const patchSchema = z.object({
  isActive: z.boolean(),
});

export async function PATCH(
  request: Request,
  context: { params: { id: string } }
) {
  try {
    const owner = await requireOwnerFull();
    const body = patchSchema.parse(await request.json());
    const res = await toggleEmployeePicStatus({
      employeeProfileId: context.params.id,
      isActive: body.isActive,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(res);
  } catch (err) {
    return handleApiError(err);
  }
}
