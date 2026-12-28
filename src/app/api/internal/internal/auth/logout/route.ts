import { getClientIp } from '@/lib/auth/rate-limit';
import {
  buildCookieOptions,
  CHALLENGE_COOKIE_NAME,
  getActiveSessionFromCookies,
  SESSION_COOKIE_NAME,
} from '@/lib/auth/session';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { logoutAuthSession } from '@/server/services/auth.service';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const session = await getActiveSessionFromCookies();
    await logoutAuthSession(session, getClientIp(request));

    const response = okResponse({ loggedOut: true });
    response.cookies.set(SESSION_COOKIE_NAME, '', buildCookieOptions(0));
    response.cookies.set(CHALLENGE_COOKIE_NAME, '', buildCookieOptions(0));
    return response;
  } catch (err) {
    return handleApiError(err);
  }
}
