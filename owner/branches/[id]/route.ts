import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { updateBranchConfig } from '@/server/services/management.service';

export const dynamic = 'force-dynamic';

const patchBranchSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, 'Kode cabang minimal 2 karakter.')
    .max(20, 'Kode cabang maksimal 20 karakter.')
    .regex(
      /^[A-Za-z0-9_-]+$/,
      'Kode cabang hanya boleh huruf, angka, tanda hubung (-), atau garis bawah (_).'
    )
    .optional(),
  name: z.string().trim().min(2).max(100).optional(),
  address: z.string().trim().min(3).max(300).optional(),
  phone: z.string().max(40).optional(),
  latitude: z.string().trim().optional(),
  longitude: z.string().trim().optional(),
  radiusMeters: z.number().int().min(1).max(5000).optional(),
  maxGpsAccuracyMeters: z.number().int().min(5).max(5000).optional(),
  allowNegativeStock: z.boolean().optional(),
  isActive: z.boolean().optional(),
  assignedEmployeeIds: z.array(z.string().uuid()).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: { id: string } }
) {
  try {
    const owner = await requireOwnerFull();
    const body = patchBranchSchema.parse(await request.json());
    const updated = await updateBranchConfig({
      branchId: context.params.id,
      ...body,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(updated);
  } catch (err) {
    return handleApiError(err);
  }
}
