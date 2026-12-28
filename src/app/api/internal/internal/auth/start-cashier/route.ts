import { z } from 'zod';
import { getClientIp, getUserAgent } from '@/lib/auth/rate-limit';
import {
  buildCookieOptions,
  CHALLENGE_COOKIE_NAME,
  getChallengeSessionFromCookies,
  SESSION_COOKIE_NAME,
} from '@/lib/auth/session';
import { UnauthorizedError } from '@/lib/utils/errors';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { startCashierSession } from '@/server/services/auth.service';

export const dynamic = 'force-dynamic';

const startCashierSchema = z.object({
  branchId: z.string().uuid('ID cabang tidak valid.'),
  picEmployeeId: z.string().uuid('PIC kasir wajib dipilih.'),
  openingCashIdr: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, 'Saldo kas awal tidak valid.')
    .default('0.00'),
});

export async function POST(request: Request) {
  try {
    const challenge = await getChallengeSessionFromCookies();
    if (!challenge) {
      throw new UnauthorizedError(
        'Sesi verifikasi PIN telah kedaluwarsa. Silakan masukkan PIN kembali.'
      );
    }

    const body = startCashierSchema.parse(await request.json());
    const ua = getUserAgent(request);
    const result = await startCashierSession({
      challengeSessionId: challenge.id,
      challengeKind: challenge.sessionKind,
      authenticatorUserId: challenge.authenticatorUserId,
      challengeBranchId: challenge.branchId,
      locationLogId: challenge.locationLogId,
      requestedBranchId: body.branchId,
      picEmployeeId: body.picEmployeeId,
      openingCashIdr: body.openingCashIdr,
      deviceInfo: ua,
      ipAddress: getClientIp(request),
      userAgent: ua,
    });

    const response = okResponse(
      {
        cashierSessionId: result.cashierSessionId,
        sessionNumber: result.sessionNumber,
      },
      201
    );

    response.cookies.set(
      SESSION_COOKIE_NAME,
      result.sessionToken,
      buildCookieOptions(14 * 60 * 60)
    );
    response.cookies.set(CHALLENGE_COOKIE_NAME, '', buildCookieOptions(0));
    return response;
  } catch (err) {
    return handleApiError(err);
  }
}
