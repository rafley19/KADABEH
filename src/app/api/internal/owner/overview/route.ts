import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { closeCashierSessionsByOwner } from '@/server/services/auth.service';
import { getOwnerOverviewData } from '@/server/services/owner-overview.service';

export const dynamic = 'force-dynamic';

const closeSessionSchema = z
  .object({
    cashierSessionId: z.string().uuid().optional().nullable(),
    closeAll: z.boolean().optional().default(false),
  })
  .refine((data) => data.closeAll || Boolean(data.cashierSessionId), {
    message: 'Pilih sesi kasir aktif yang ingin ditutup.',
  });

export async function GET() {
  try {
    await requireOwnerFull();
    const overview = await getOwnerOverviewData();
    return okResponse(overview);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const body = closeSessionSchema.parse(await request.json());
    const result = await closeCashierSessionsByOwner({
      cashierSessionId: body.cashierSessionId ?? null,
      closeAll: body.closeAll,
      ownerUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    const overview = await getOwnerOverviewData();
    return okResponse({
      ...result,
      overview,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
