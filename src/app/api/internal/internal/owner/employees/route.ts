import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import {
  createEmployeePic,
  listEmployeesForOwner,
} from '@/server/services/management.service';

export const dynamic = 'force-dynamic';

const createEmpSchema = z.object({
  displayName: z.string().trim().min(2, 'Nama minimal 2 karakter.').max(100),
  branchId: z.string().uuid('Cabang wajib dipilih.'),
  phone: z.string().max(40).optional(),
  notes: z.string().max(300).optional(),
});

export async function GET() {
  try {
    await requireOwnerFull();
    const data = await listEmployeesForOwner();
    return okResponse(data);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const body = createEmpSchema.parse(await request.json());
    const created = await createEmployeePic({
      ...body,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(created, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
