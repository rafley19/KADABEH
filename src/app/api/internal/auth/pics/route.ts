import {
  getActiveSessionFromCookies,
  getChallengeSessionFromCookies,
} from '@/lib/auth/session';
import { ForbiddenError, UnauthorizedError } from '@/lib/utils/errors';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { listActivePicsForBranch } from '@/server/services/auth.service';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const requestedBranchId = url.searchParams.get('branchId');

    const activeSession = await getActiveSessionFromCookies();
    const challenge = await getChallengeSessionFromCookies();

    let targetBranchId: string | null = null;

    if (activeSession) {
      if (activeSession.sessionKind === 'owner_full') {
        targetBranchId = requestedBranchId || activeSession.branchId;
      } else {
        targetBranchId = activeSession.branchId;
      }
    } else if (challenge) {
      if (
        challenge.sessionKind === 'owner_location_passed' ||
        challenge.sessionKind === 'employee_location_passed'
      ) {
        targetBranchId = challenge.branchId;
      } else {
        throw new ForbiddenError(
          'Verifikasi lokasi GPS cabang diperlukan sebelum memilih PIC.'
        );
      }
    } else {
      throw new UnauthorizedError('Silakan masukkan PIN terlebih dahulu.');
    }

    if (!targetBranchId) {
      throw new ForbiddenError('Cabang target tidak ditemukan.');
    }

    const pics = await listActivePicsForBranch(targetBranchId);
    return okResponse({ branchId: targetBranchId, pics });
  } catch (err) {
    return handleApiError(err);
  }
}
