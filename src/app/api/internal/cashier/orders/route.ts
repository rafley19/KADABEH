import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import {
  requireActiveCashierSession,
  requireAuthSession,
} from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import {
  createPosOrder,
  listTodayOrdersForCashier,
} from '@/server/services/order.service';

export const dynamic = 'force-dynamic';

const createOrderSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(120),
  branchId: z.string().uuid().optional().nullable(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        unitId: z.string().uuid(),
        qtyInput: z
          .string()
          .trim()
          .regex(/^\d+(\.\d{1,4})?$/, 'Jumlah produk tidak valid.'),
        discountCode: z.string().max(40).optional(),
      })
    )
    .min(1, 'Keranjang belanja minimal berisi 1 produk.'),
  paymentMethod: z.enum(['cash', 'bank_transfer', 'qris']),
  amountReceivedIdr: z
    .string()
    .trim()
    .regex(/^(\d+(\.\d{1,2})?)?$/)
    .optional(),
  proofUrl: z.string().max(1000).optional(),
  discountCode: z.string().max(50).optional(),
  notes: z.string().max(300).optional(),
});

export async function GET() {
  try {
    const session = await requireActiveCashierSession();
    const orders = await listTodayOrdersForCashier(session.branchId!);
    return okResponse({
      branchId: session.branchId,
      branchName: session.branchName || 'Cabang Aktif',
      orders,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const session = await requireAuthSession();
    const body = createOrderSchema.parse(await request.json());
    const receipt = await createPosOrder(session, {
      ...body,
      ipAddress: getClientIp(request),
    });
    return okResponse(receipt, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
