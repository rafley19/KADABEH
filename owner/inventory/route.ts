import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import {
  adjustInventoryStock,
  deleteInventoryMovements,
  getInventoryOverviewForOwner,
} from '@/server/services/inventory.service';

export const dynamic = 'force-dynamic';

const adjustSchema = z.object({
  branchId: z.string().uuid().optional().nullable(),
  productId: z.string().uuid('Produk wajib dipilih.'),
  mode: z.enum(['add', 'subtract', 'set', 'damaged', 'expired']),
  quantityBase: z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,4})?$/, 'Jumlah stok tidak valid.'),
  newWacCostIdr: z
    .string()
    .trim()
    .regex(/^(\d+(\.\d{1,4})?)?$/)
    .optional(),
  reason: z.string().trim().min(3, 'Alasan penyesuaian minimal 3 karakter.').max(250),
});

const deleteMovementsSchema = z.object({
  ids: z
    .array(z.string().uuid('ID catatan mutasi tidak valid.'))
    .min(1, 'Pilih minimal 1 catatan mutasi stok untuk dihapus.'),
  branchId: z.string().uuid().optional().nullable(),
});

export async function GET(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const url = new URL(request.url);
    const branchId = url.searchParams.get('branchId') || owner.branchId;
    const data = await getInventoryOverviewForOwner(branchId);
    return okResponse(data);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const body = adjustSchema.parse(await request.json());
    const result = await adjustInventoryStock({
      ...body,
      branchId: body.branchId || owner.branchId,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(result, 201);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const body = deleteMovementsSchema.parse(await request.json());
    const result = await deleteInventoryMovements({
      movementIds: body.ids,
      branchId: body.branchId || undefined,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(result);
  } catch (err) {
    return handleApiError(err);
  }
}
