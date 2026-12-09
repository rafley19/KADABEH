import { z } from 'zod';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import {
  listBranchesForOwner,
  setOwnerActiveBranch,
} from '@/server/services/management.service';

export const dynamic = 'force-dynamic';

const setBranchSchema = z.object({
  branchId: z.string().uuid('Cabang tidak valid.'),
});

export async function GET() {
  try {
    const owner = await requireOwnerFull();
    const allBranches = await listBranchesForOwner();
    const activeBranches = allBranches.filter((b) => b.isActive);
    const activeBranch =
      activeBranches.find((b) => b.id === owner.branchId) ??
      activeBranches[0] ??
      null;

    return okResponse({
      activeBranchId: activeBranch?.id ?? null,
      activeBranchName: activeBranch?.name ?? 'Cabang Utama',
      branches: activeBranches.map((b) => ({
        id: b.id,
        code: b.code,
        name: b.name,
        address: b.address,
        phone: b.phone,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const body = setBranchSchema.parse(await request.json());
    const branch = await setOwnerActiveBranch({
      authSessionId: owner.authSessionId,
      branchId: body.branchId,
      actorUserId: owner.authenticatorUserId,
    });
    return okResponse({ activeBranchId: branch.id, activeBranch: branch });
  } catch (err) {
    return handleApiError(err);
  }
}
