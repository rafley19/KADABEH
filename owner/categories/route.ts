import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { createProductCategory } from '@/server/services/catalog.service';

export const dynamic = 'force-dynamic';

const createCategorySchema = z.object({
  name: z.string().trim().min(2, 'Nama kategori minimal 2 karakter.').max(60),
});

export async function POST(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const body = createCategorySchema.parse(await request.json());
    const category = await createProductCategory({
      name: body.name,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(category, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
