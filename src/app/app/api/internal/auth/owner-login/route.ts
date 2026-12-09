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
import { loginOwnerWithCredentials } from '@/server/services/auth.service';

export const dynamic = 'force-dynamic';

const ownerLoginSchema = z.object({
  email: z.string().email('Format email tidak valid.'),
  password: z.string().min(6, 'Password minimal 6 karakter.'),
});

export async function POST(request: Request) {
  try {
    const challenge = await getChallengeSessionFromCookies();
    if (!challenge || challenge.sessionKind !== 'owner_pin_challenge') {
      throw new UnauthorizedError(
        'Sesi PIN Owner telah kedaluwarsa. Masukkan PIN Owner kembali.'
      );
    }

    const body = ownerLoginSchema.parse(await request.json());
    const result = await loginOwnerWithCredentials({
      challengeSessionId: challenge.id,
      challengeKind: challenge.sessionKind,
      challengeOwnerId: challenge.authenticatorUserId,
      email: body.email,
      password: body.password,
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    });

    const response = okResponse({ owner: result.owner });
    response.cookies.set(
      SESSION_COOKIE_NAME,
      result.sessionToken,
      buildCookieOptions(12 * 60 * 60)
    );
    response.cookies.set(CHALLENGE_COOKIE_NAME, '', buildCookieOptions(0));
    return response;
  } catch (err) {
    return handleApiError(err);
  }
}
