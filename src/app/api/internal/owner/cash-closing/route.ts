import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import {
  deleteCashClosings,
  getCashClosingPreviewAndHistory,
  recordCashClosing,
  resetOpeningCashForBranchToday,
} from '@/server/services/reports.service';

export const dynamic = 'force-dynamic';

const createClosingSchema = z.object({
  branchId: z.string().uuid().optional().nullable(),
  cashierSessionId: z.string().uuid().optional().nullable(),
  actualCashIdr: z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,2})?$/, 'Nominal kas fisik tidak valid.'),
  notes: z.string().max(300).optional(),
});

const deleteClosingsSchema = z.object({
  ids: z
    .array(z.string().uuid('ID riwayat penutupan kas tidak valid.'))
    .min(1, 'Pilih minimal 1 riwayat penutupan kas untuk dihapus.'),
});

const resetOpeningSchema = z.object({
  branchId: z.string().uuid().optional().nullable(),
});

export async function GET(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const url = new URL(request.url);
    const data = await getCashClosingPreviewAndHistory(
      url.searchParams.get('branchId') || owner.branchId
    );
    return okResponse(data);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const body = createClosingSchema.parse(await request.json());
    const created = await recordCashClosing({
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

export async function PATCH(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const body = resetOpeningSchema.parse(await request.json().catch(() => ({})));
    const result = await resetOpeningCashForBranchToday({
      branchId: body.branchId || owner.branchId,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(result);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const body = deleteClosingsSchema.parse(await request.json());
    const result = await deleteCashClosings({
      closingIds: body.ids,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse(result);
  } catch (err) {
    return handleApiError(err);
  }
}
