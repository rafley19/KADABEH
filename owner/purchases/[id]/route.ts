import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import {
  deletePurchases,
  getPurchaseDetailForOwner,
  updatePurchase,
} from '@/server/services/purchasing.service';

export const dynamic = 'force-dynamic';

const updatePurchaseSchema = z.object({
  supplierId: z.string().uuid('Supplier wajib dipilih.'),
  paymentMethod: z.enum(['cash', 'bank_transfer', 'qris']).default('cash'),
  paymentStatus: z.enum(['unpaid', 'partial', 'paid']).default('paid'),
  proofUrl: z.string().max(1000).optional(),
  notes: z.string().max(400).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        unitId: z.string().uuid(),
        qtyInput: z
          .string()
          .trim()
          .regex(/^\d+(\.\d{1,4})?$/),
        unitCostInputIdr: z
          .string()
          .trim()
          .regex(/^\d+(\.\d{1,2})?$/),
      })
    )
    .min(1, 'Minimal 1 barang pembelian.'),
});

export async function GET(
  _request: Request,
  context: { params: { id: string } }
) {
  try {
    await requireOwnerFull();
    const purchase = await getPurchaseDetailForOwner(context.params.id);
    return okResponse({ purchase });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  request: Request,
  context: { params: { id: string } }
) {
  try {
    const owner = await requireOwnerFull();
    const body = updatePurchaseSchema.parse(await request.json());
    const res = await updatePurchase({
      purchaseId: context.params.id,
      ...body,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(res);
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
    const res = await deletePurchases({
      purchaseIds: [context.params.id],
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(res);
  } catch (err) {
    return handleApiError(err);
  }
}
