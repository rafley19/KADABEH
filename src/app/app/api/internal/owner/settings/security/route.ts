import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { ValidationError } from '@/lib/utils/errors';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import {
  getOwnerSecurityProfile,
  updateOwnerSecurity,
} from '@/server/services/management.service';

export const dynamic = 'force-dynamic';

const securitySchema = z.object({
  fullName: z.string().trim().min(2).max(100).optional(),
  email: z.string().trim().email('Format email tidak valid.').optional(),
  newOwnerPin: z.string().trim().optional(),
  newPassword: z.string().optional(),
});

export async function GET() {
  try {
    const owner = await requireOwnerFull();
    if (!owner.authenticatorUserId) {
      throw new ValidationError('Identitas Owner tidak ditemukan.');
    }
    const profile = await getOwnerSecurityProfile(owner.authenticatorUserId);
    return okResponse({ profile });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const owner = await requireOwnerFull();
    if (!owner.authenticatorUserId) {
      throw new ValidationError('Identitas Owner tidak ditemukan.');
    }
    const body = securitySchema.parse(await request.json());
    if (
      !body.fullName &&
      !body.email &&
      !body.newOwnerPin &&
      !body.newPassword
    ) {
      throw new ValidationError('Isi minimal satu perubahan akun Owner.');
    }
    const res = await updateOwnerSecurity({
      ownerUserId: owner.authenticatorUserId,
      fullName: body.fullName,
      email: body.email,
      newOwnerPin: body.newOwnerPin,
      newPassword: body.newPassword,
      ipAddress: getClientIp(request),
    });
    return okResponse(res);
  } catch (err) {
    return handleApiError(err);
  }
}
