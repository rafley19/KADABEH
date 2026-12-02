import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { ValidationError } from '@/lib/utils/errors';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { updateOwnerSecurity } from '@/server/services/management.service';

export const dynamic = 'force-dynamic';

const securitySchema = z.object({
  newOwnerPin: z.string().trim().optional(),
  newPassword: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    const owner = await requireOwnerFull();
    if (!owner.authenticatorUserId) {
      throw new ValidationError('Identitas Owner tidak ditemukan.');
    }
    const body = securitySchema.parse(await request.json());
    if (!body.newOwnerPin && !body.newPassword) {
      throw new ValidationError('Isi PIN Owner baru atau Password baru.');
    }
    const res = await updateOwnerSecurity({
      ownerUserId: owner.authenticatorUserId,
      newOwnerPin: body.newOwnerPin,
      newPassword: body.newPassword,
      ipAddress: getClientIp(request),
    });
    return okResponse(res);
  } catch (err) {
    return handleApiError(err);
  }
}
