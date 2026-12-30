import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import {
  deletePriceHistoryEntries,
  listPriceHistoryForOwner,
  listProductsForOwner,
  updateProductSalePrice,
} from '@/server/services/catalog.service';
import {
  getRetailMarkupPercent,
  updateRetailMarkupPercent,
} from '@/server/services/management.service';

export const dynamic = 'force-dynamic';

const updatePriceSchema = z.object({
  productId: z.string().uuid('ID produk tidak valid.'),
  unitId: z.string().uuid('ID satuan tidak valid.'),
  salePriceIdr: z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,2})?$/, 'Harga jual tidak valid.'),
});

const updateMarkupSchema = z.object({
  percent: z.number().min(0).max(100),
});

const deleteHistorySchema = z.object({
  ids: z
    .array(z.string().uuid('ID riwayat harga tidak valid.'))
    .min(1, 'Pilih minimal 1 riwayat harga untuk dihapus.'),
});

export async function GET(request: Request) {
  try {
    await requireOwnerFull();
    const url = new URL(request.url);
    const branchId = url.searchParams.get('branchId');

    const rawYear = url.searchParams.get('historyYear');
    const parsedYear = rawYear ? Number(rawYear) : null;
    const historyYear =
      parsedYear && Number.isInteger(parsedYear) && parsedYear >= 2000 && parsedYear <= 2100
        ? parsedYear
        : null;

    const rawMonth = url.searchParams.get('historyMonth');
    const parsedMonth = rawMonth ? Number(rawMonth) : null;
    const historyMonth =
      parsedMonth && Number.isInteger(parsedMonth) && parsedMonth >= 1 && parsedMonth <= 12
        ? parsedMonth
        : null;

    const historyProductId =
      url.searchParams.get('historyProductId')?.trim() || null;

    const rawSort = url.searchParams.get('historySort');
    const historySort: 'newest' | 'highest' | 'lowest' =
      rawSort === 'highest' || rawSort === 'lowest' ? rawSort : 'newest';

    const [catalog, historyRes, retailMarkupPercent] = await Promise.all([
      listProductsForOwner(branchId),
      listPriceHistoryForOwner({
        limit: 200,
        year: historyYear,
        month: historyMonth,
        productId: historyProductId,
        sort: historySort,
      }),
      getRetailMarkupPercent(),
    ]);
    return okResponse({
      branchId: catalog.branchId,
      products: catalog.products,
      history: historyRes.items,
      historyYears: historyRes.availableYears,
      historyTotal: historyRes.totalFiltered,
      retailMarkupPercent,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const body = updatePriceSchema.parse(await request.json());
    const created = await updateProductSalePrice({
      ...body,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(created, 201);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const body = updateMarkupSchema.parse(await request.json());
    const res = await updateRetailMarkupPercent({
      percent: body.percent,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(res);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const body = deleteHistorySchema.parse(await request.json());
    const res = await deletePriceHistoryEntries({
      priceIds: body.ids,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(res);
  } catch (err) {
    return handleApiError(err);
  }
}
