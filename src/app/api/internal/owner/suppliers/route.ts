import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import {
  createSupplier,
  listSuppliersForOwner,
} from '@/server/services/purchasing.service';

export const dynamic = 'force-dynamic';

const createSupplierSchema = z.object({
  name: z.string().trim().min(2, 'Nama supplier minimal 2 karakter.').max(120),
  phone: z.string().max(40).optional(),
  contactPerson: z.string().max(100).optional(),
  address: z.string().max(300).optional(),
  notes: z.string().max(300).optional(),
});

export async function GET() {
  try {
    await requireOwnerFull();
    const suppliers = await listSuppliersForOwner();
    return okResponse({ suppliers });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const body = createSupplierSchema.parse(await request.json());
    const created = await createSupplier({
      ...body,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(created, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
