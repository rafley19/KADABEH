import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireActiveCashierSession } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { switchCashierPic } from '@/server/services/auth.service';

export const dynamic = 'force-dynamic';

const switchPicSchema = z.object({
  newPicEmployeeId: z.string().uuid('Pilih karyawan PIC baru.'),
  reason: z.string().max(200).default('Pergantian shift PIC kasir'),
});

export async function POST(request: Request) {
  try {
    const session = await requireActiveCashierSession();
    const body = switchPicSchema.parse(await request.json());
    const result = await switchCashierPic(
      session,
      body.newPicEmployeeId,
      body.reason,
      getClientIp(request)
    );
    return okResponse(result);
  } catch (err) {
    return handleApiError(err);
  }
}
