import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import {
  deleteOrArchiveProduct,
  updateProduct,
} from '@/server/services/catalog.service';

export const dynamic = 'force-dynamic';

const numStringOptional = z
  .string()
  .trim()
  .regex(/^(\d+(\.\d{1,6})?)?$/, 'Format angka tidak valid.')
  .optional();

const updateProductSchema = z.object({
  name: z.string().trim().min(2, 'Nama produk minimal 2 karakter.').max(120).optional(),
  sku: z.string().trim().max(40).optional(),
  categoryId: z.string().uuid('Kategori tidak valid.').optional(),
  baseUnitId: z.string().uuid('Satuan dasar tidak valid.').optional(),
  description: z.string().max(400).optional(),
  photoUrl: z.string().max(1500000).optional(),
  isActive: z.boolean().optional(),
  salePriceIdr: numStringOptional,
  costWacIdr: numStringOptional,
  stockQtyBase: numStringOptional,
  lowStockThresholdBase: numStringOptional,
  extraUnits: z
    .array(
      z.object({
        unitId: z.string().uuid(),
        toBaseMultiplier: z
          .string()
          .trim()
          .regex(/^\d+(\.\d{1,6})?$/, 'Konversi satuan tidak valid.'),
        salePriceIdr: numStringOptional,
      })
    )
    .optional(),
  branchId: z.string().uuid().optional().nullable(),
});

export async function PATCH(
  request: Request,
  context: { params: { id: string } }
) {
  try {
    const owner = await requireOwnerFull();
    const body = updateProductSchema.parse(await request.json());
    const updated = await updateProduct({
      productId: context.params.id,
      ...body,
      branchId: body.branchId || owner.branchId,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(updated);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: { id: string } }
) {
  try {
    const owner = await requireOwnerFull();
    const result = await deleteOrArchiveProduct({
      productId: context.params.id,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(result);
  } catch (err) {
    return handleApiError(err);
  }
}
