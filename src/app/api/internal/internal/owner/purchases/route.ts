import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import {
  createPurchase,
  listPurchasesForOwner,
} from '@/server/services/purchasing.service';

export const dynamic = 'force-dynamic';

const createPurchaseSchema = z.object({
  branchId: z.string().uuid().optional().nullable(),
  supplierId: z.string().uuid('Supplier wajib dipilih.'),
  paymentMethod: z.enum(['cash', 'bank_transfer', 'qris']).default('cash'),
  paymentStatus: z.enum(['unpaid', 'partial', 'paid']).default('paid'),
  receiveImmediately: z.boolean().default(true),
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

export async function GET() {
  try {
    await requireOwnerFull();
    const purchases = await listPurchasesForOwner();
    return okResponse({ purchases });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const body = createPurchaseSchema.parse(await request.json());
    const res = await createPurchase({
      ...body,
      branchId: body.branchId || owner.branchId,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(res, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
