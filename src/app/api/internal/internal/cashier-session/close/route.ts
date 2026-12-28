import { getClientIp } from '@/lib/auth/rate-limit';
import {
  buildCookieOptions,
  SESSION_COOKIE_NAME,
} from '@/lib/auth/session';
import { requireActiveCashierSession } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { closeCashierSession } from '@/server/services/auth.service';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const session = await requireActiveCashierSession();
    await closeCashierSession(session, getClientIp(request));

    const response = okResponse({ closed: true });
    response.cookies.set(SESSION_COOKIE_NAME, '', buildCookieOptions(0));
    return response;
  } catch (err) {
    return handleApiError(err);
  }
}
