import { requireAuthSession } from '@/lib/permissions/rbac';
import { getCatalogMeta, listProductsForCashier } from '@/server/services/catalog.service';
import {
  getReceiptSettingsForOwner,
  getRetailMarkupPercent,
} from '@/server/services/management.service';
import { ForbiddenError } from '@/lib/utils/errors';
import { handleApiError, okResponse } from '@/lib/utils/api-response';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const session = await requireAuthSession();
    const url = new URL(request.url);
    const requestedBranchId = url.searchParams.get('branchId');
    const meta = await getCatalogMeta();

    let targetBranchId: string | null = null;
    if (session.sessionKind === 'owner_full') {
      targetBranchId =
        requestedBranchId || session.branchId || meta.branches[0]?.id || null;
    } else {
      targetBranchId = session.branchId;
    }

    if (!targetBranchId) {
      throw new ForbiddenError('Cabang operasional tidak ditemukan.');
    }

    const [catalog, receiptData, retailMarkupPercent] = await Promise.all([
      listProductsForCashier(targetBranchId),
      getReceiptSettingsForOwner(targetBranchId),
      getRetailMarkupPercent(),
    ]);

    const activeBranch = meta.branches.find((b) => b.id === targetBranchId) ?? null;

    return okResponse({
      branchId: catalog.branchId,
      branchName: activeBranch?.name ?? receiptData.branchName,
      branches: session.sessionKind === 'owner_full' ? meta.branches : [],
      receiptStore: receiptData.settings,
      retailMarkupPercent,
      products: catalog.products,
      categories: meta.categories,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
