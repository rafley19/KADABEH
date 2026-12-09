import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import {
  createSecondaryOwnerAccount,
  listOwnerAccounts,
} from '@/server/services/management.service';

export const dynamic = 'force-dynamic';

const createOwnerSchema = z.object({
  fullName: z.string().trim().min(2, 'Nama Owner minimal 2 karakter.').max(100),
  email: z.string().trim().email('Format email tidak valid.'),
  password: z.string().min(8, 'Password minimal 8 karakter.'),
});

export async function GET() {
  try {
    await requireOwnerFull();
    const accounts = await listOwnerAccounts();
    return okResponse({ accounts });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const body = createOwnerSchema.parse(await request.json());
    const created = await createSecondaryOwnerAccount({
      ...body,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse({ account: created }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
