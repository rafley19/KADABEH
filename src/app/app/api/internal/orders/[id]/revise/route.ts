import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireAuthSession } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import { reportAndReviseOrder } from '@/server/services/revision.service';

export const dynamic = 'force-dynamic';

const reviseSchema = z.object({
  reasonCategory: z.string().trim().min(2, 'Kategori alasan wajib dipilih.').max(80),
  description: z.string().trim().max(400).default(''),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        unitId: z.string().uuid(),
        qtyInput: z
          .string()
          .trim()
          .regex(/^\d+(\.\d{1,4})?$/, 'Jumlah item revisi tidak valid.'),
      })
    )
    .min(1, 'Transaksi revisi minimal memiliki 1 item.'),
  paymentMethod: z.enum(['cash', 'bank_transfer', 'qris']).default('cash'),
  adjustmentPaymentMethod: z
    .enum(['cash', 'bank_transfer', 'qris'])
    .optional(),
  notes: z.string().max(300).optional(),
});

export async function POST(
  request: Request,
  context: { params: { id: string } }
) {
  try {
    const session = await requireAuthSession();
    const body = reviseSchema.parse(await request.json());
    const result = await reportAndReviseOrder(session, {
      sourceOrderId: context.params.id,
      ...body,
      ipAddress: getClientIp(request),
    });
    return okResponse(result, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
