import { requireAuthSession } from '@/lib/permissions/rbac';
import { getCatalogMeta, listProductsForCashier } from '@/server/services/catalog.service';
import { ForbiddenError } from '@/lib/utils/errors';
import { handleApiError, okResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const session = await requireAuthSession();
    const url = new URL(request.url);
    const requestedBranchId = url.searchParams.get('branchId');

    let targetBranchId: string | null = null;
    if (session.sessionKind === 'owner_full') {
      if (requestedBranchId) {
        targetBranchId = requestedBranchId;
      } else {
        const meta = await getCatalogMeta();
        targetBranchId = meta.branches[0]?.id ?? null;
      }
    } else {
      targetBranchId = session.branchId;
    }

    if (!targetBranchId) {
      throw new ForbiddenError('Cabang operasional tidak ditemukan.');
    }

    const [catalog, meta] = await Promise.all([
      listProductsForCashier(targetBranchId),
      getCatalogMeta(),
    ]);

    return okResponse({
      branchId: catalog.branchId,
      products: catalog.products,
      categories: meta.categories,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
