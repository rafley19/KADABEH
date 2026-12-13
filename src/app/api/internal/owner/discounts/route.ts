import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import {
  createDiscount,
  listDiscountsForOwner,
} from '@/server/services/discount.service';

export const dynamic = 'force-dynamic';

const createDiscountSchema = z.object({
  name: z.string().trim().min(2, 'Nama diskon minimal 2 karakter.').max(100),
  code: z.string().trim().min(3, 'Kode diskon minimal 3 karakter.').max(40),
  discountType: z.enum(['fixed', 'percentage']),
  value: z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,2})?$/, 'Nilai diskon tidak valid.'),
  targetProductId: z.string().uuid().nullable().optional(),
  minQtyBase: z
    .string()
    .trim()
    .regex(/^(\d+(\.\d{1,4})?)?$/, 'Minimal jumlah pembelian tidak valid.')
    .nullable()
    .optional(),
  maxUses: z.number().int().positive().nullable().optional(),
  startsAt: z.string().nullable().optional(),
  endsAt: z.string().nullable().optional(),
});

export async function GET() {
  try {
    await requireOwnerFull();
    const discounts = await listDiscountsForOwner();
    return okResponse({ discounts });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const body = createDiscountSchema.parse(await request.json());
    const created = await createDiscount({
      ...body,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(created, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
