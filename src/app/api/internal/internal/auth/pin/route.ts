import { z } from 'zod';
import { getClientIp, getUserAgent } from '@/lib/auth/rate-limit';
import {
  buildCookieOptions,
  CHALLENGE_COOKIE_NAME,
} from '@/lib/auth/session';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { verifyPinStep } from '@/server/services/auth.service';

export const dynamic = 'force-dynamic';

const pinSchema = z.object({
  pin: z
    .string()
    .trim()
    .regex(/^\d{4,12}$/, 'PIN harus berupa 4–12 digit angka.'),
});

export async function POST(request: Request) {
  try {
    const body = pinSchema.parse(await request.json());
    const result = await verifyPinStep(
      body.pin,
      getClientIp(request),
      getUserAgent(request)
    );

    const response = okResponse({
      pinType: result.pinType,
      ownerName: result.ownerName,
      branches: result.branches,
      branch: result.branch,
    });

    response.cookies.set(
      CHALLENGE_COOKIE_NAME,
      result.challengeToken,
      buildCookieOptions(10 * 60)
    );
    return response;
  } catch (err) {
    return handleApiError(err);
  }
}
