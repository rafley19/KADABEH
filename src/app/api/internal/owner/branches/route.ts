import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import {
  createBranch,
  listBranchesForOwner,
} from '@/server/services/management.service';

export const dynamic = 'force-dynamic';

const createBranchSchema = z.object({
  code: z.string().trim().min(2).max(24),
  name: z.string().trim().min(2).max(100),
  address: z.string().trim().min(3).max(300),
  phone: z.string().max(40).optional(),
  latitude: z.string().trim(),
  longitude: z.string().trim(),
  radiusMeters: z.number().int().min(1).max(5000).default(50),
  maxGpsAccuracyMeters: z.number().int().min(5).max(5000).default(600),
  employeePin: z
    .string()
    .trim()
    .regex(/^(\d{4,12})?$/)
    .optional(),
});

export async function GET() {
  try {
    await requireOwnerFull();
    const branches = await listBranchesForOwner();
    return okResponse({ branches });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const body = createBranchSchema.parse(await request.json());
    const created = await createBranch({
      ...body,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(created, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
