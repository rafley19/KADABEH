import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import {
  createExpense,
  listExpensesForOwner,
} from '@/server/services/purchasing.service';

export const dynamic = 'force-dynamic';

const createExpenseSchema = z.object({
  branchId: z.string().uuid().optional().nullable(),
  categoryId: z.string().uuid('Kategori pengeluaran wajib dipilih.'),
  amountIdr: z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,2})?$/, 'Nominal pengeluaran tidak valid.'),
  paymentMethod: z.enum(['cash', 'bank_transfer', 'qris']).default('cash'),
  notes: z.string().trim().min(2, 'Catatan pengeluaran wajib diisi.').max(300),
  proofUrl: z.string().max(1000).optional(),
});

export async function GET() {
  try {
    await requireOwnerFull();
    const data = await listExpensesForOwner();
    return okResponse(data);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const body = createExpenseSchema.parse(await request.json());
    const created = await createExpense({
      ...body,
      branchId: body.branchId || owner.branchId,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(created, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
