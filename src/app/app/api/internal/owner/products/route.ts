import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import {
  createProductWithInitialSetup,
  listProductsForOwner,
} from '@/server/services/catalog.service';

export const dynamic = 'force-dynamic';

const numString = z
  .string()
  .trim()
  .regex(/^\d+(\.\d{1,6})?$/, 'Angka tidak valid.');

const createProductSchema = z.object({
  name: z.string().trim().min(2, 'Nama produk minimal 2 karakter.').max(120),
  sku: z.string().trim().max(40).optional(),
  categoryId: z.string().uuid('Kategori wajib dipilih.'),
  baseUnitId: z.string().uuid('Satuan dasar wajib dipilih.'),
  description: z.string().max(400).optional(),
  photoUrl: z.string().max(1500000).optional(),
  salePriceIdr: numString,
  initialCostWacIdr: numString.default('0'),
  initialStockBase: numString.default('0'),
  lowStockThresholdBase: numString.default('5'),
  branchId: z.string().uuid().optional().nullable(),
  extraUnits: z
    .array(
      z.object({
        unitId: z.string().uuid(),
        toBaseMultiplier: numString,
        salePriceIdr: numString.optional(),
      })
    )
    .optional(),
});

export async function GET(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const url = new URL(request.url);
    const branchId = url.searchParams.get('branchId') || owner.branchId;
    const data = await listProductsForOwner(branchId);
    return okResponse(data);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const body = createProductSchema.parse(await request.json());
    const product = await createProductWithInitialSetup({
      ...body,
      branchId: body.branchId || owner.branchId,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(product, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
