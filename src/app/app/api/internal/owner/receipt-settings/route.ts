import { z } from 'zod';
import { getClientIp } from '@/lib/auth/rate-limit';
import { requireOwnerFull } from '@/lib/permissions/rbac';
import { handleApiError, okResponse } from '@/lib/utils/api-response';
import {
  getReceiptSettingsForOwner,
  updateReceiptSettingsForOwner,
} from '@/server/services/management.service';

export const dynamic = 'force-dynamic';

const receiptSchema = z.object({
  branchId: z.string().uuid().optional().nullable(),
  businessName: z.string().trim().min(2).max(120),
  logoUrl: z.string().max(1500000).default(''),
  showLogo: z.boolean().default(false),
  address: z.string().max(300).default(''),
  phone: z.string().max(40).default(''),
  footerMessage: z.string().max(300).default(''),
  paperWidthMm: z.enum(['58', '80']).default('58'),
});

export async function GET(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const url = new URL(request.url);
    const branchId = url.searchParams.get('branchId') || owner.branchId;
    const data = await getReceiptSettingsForOwner(branchId);
    return okResponse(data);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(request: Request) {
  try {
    const owner = await requireOwnerFull();
    const body = receiptSchema.parse(await request.json());
    const saved = await updateReceiptSettingsForOwner({
      ...body,
      branchId: body.branchId || owner.branchId,
      actorUserId: owner.authenticatorUserId,
      ipAddress: getClientIp(request),
    });
    return okResponse({ settings: saved });
  } catch (err) {
    return handleApiError(err);
  }
}
