import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { ValidationError } from '@/lib/utils/errors';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import {
  confirmOwnerContactChange,
  requestOwnerContactChangeVerification,
} from '@/server/services/management.service';

export const dynamic = 'force-dynamic';

const requestSchema = z.object({
  currentPassword: z.string().min(1, 'Password Owner saat ini wajib diisi.'),
  newEmail: z.string().trim().optional(),
  newPhone: z.string().trim().optional(),
  channel: z.enum(['email', 'phone']),
});

const confirmSchema = z.object({
  otpCode: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Kode verifikasi wajib 6 digit angka.'),
});

export async function POST(request: Request) {
  try {
    const owner = await requireOwnerFull();
    if (!owner.authenticatorUserId) {
      throw new ValidationError('Identitas Owner tidak ditemukan.');
    }
    const body = requestSchema.parse(await request.json());
    const result = await requestOwnerContactChangeVerification({
      ownerUserId: owner.authenticatorUserId,
      currentPassword: body.currentPassword,
      newEmail: body.newEmail,
      newPhone: body.newPhone,
      channel: body.channel,
      ipAddress: getClientIp(request),
    });
    return okResponse(result);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(request: Request) {
  try {
    const owner = await requireOwnerFull();
    if (!owner.authenticatorUserId) {
      throw new ValidationError('Identitas Owner tidak ditemukan.');
    }
    const body = confirmSchema.parse(await request.json());
    const result = await confirmOwnerContactChange({
      ownerUserId: owner.authenticatorUserId,
      otpCode: body.otpCode,
      ipAddress: getClientIp(request),
    });
    return okResponse(result);
  } catch (err) {
    return handleApiError(err);
  }
}
