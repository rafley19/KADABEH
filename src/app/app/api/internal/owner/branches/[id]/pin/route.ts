import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { setBranchEmployeePin } from '@/server/services/management.service';

export const dynamic = 'force-dynamic';

const pinSchema = z.object({
  newPin: z
    .string()
    .trim()
    .regex(/^\d{4,12}$/, 'PIN karyawan cabang harus 4–12 digit angka.'),
});

export async function POST(
  request: Request,
  context: { params: { id: string } }
) {
  try {
    const owner = await requireOwnerFull();
    const body = pinSchema.parse(await request.json());
    const res = await setBranchEmployeePin({
      branchId: context.params.id,
      newPin: body.newPin,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(res);
  } catch (err) {
    return handleApiError(err);
  }
}
