import { z } from 'zod';
import { getClientIp, getUserAgent } from '@/lib/auth/rate-limit';
import { getChallengeSessionFromCookies } from '@/lib/auth/session';
import { UnauthorizedError } from '@/lib/utils/errors';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { verifyEmployeeBranchLocation } from '@/server/services/auth.service';

export const dynamic = 'force-dynamic';

const locationSchema = z.object({
  branchId: z.string().uuid().nullable().optional(),
  latitude: z.number().nullable().optional(),
  longitude: z.number().nullable().optional(),
  accuracyMeters: z.number().nullable().optional(),
  clientStatus: z
    .enum(['ok', 'permission_denied', 'unavailable'])
    .default('ok'),
});

export async function POST(request: Request) {
  try {
    const challenge = await getChallengeSessionFromCookies();
    if (!challenge) {
      throw new UnauthorizedError(
        'Sesi verifikasi PIN telah kedaluwarsa. Silakan masukkan PIN kembali.'
      );
    }

    const body = locationSchema.parse(await request.json());
    const result = await verifyEmployeeBranchLocation({
      challengeSessionId: challenge.id,
      challengeKind: challenge.sessionKind,
      branchId: challenge.branchId,
      requestedBranchId: body.branchId,
      pinId: challenge.pinId,
      latitude: body.latitude,
      longitude: body.longitude,
      accuracyMeters: body.accuracyMeters,
      clientStatus: body.clientStatus,
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    });

    return okResponse(result, result.passed ? 200 : 403);
  } catch (err) {
    return handleApiError(err);
  }
}
