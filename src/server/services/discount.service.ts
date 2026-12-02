import { desc, eq, isNull } from 'drizzle-orm';
import Decimal from 'decimal.js';
import { discounts } from '@drizzle/schema';
import { getDb } from '@/lib/db';
import { ensureDatabaseBootstrapped } from '@/lib/db/bootstrap';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '@/lib/utils/errors';
import { logAudit } from './audit.service';

export async function listDiscountsForOwner() {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const rows = await db
    .select()
    .from(discounts)
    .where(isNull(discounts.archivedAt))
    .orderBy(desc(discounts.createdAt));

  return rows.map((d) => ({
    id: d.id,
    name: d.name,
    code: d.code,
    discountType: d.discountType as 'fixed' | 'percentage',
    value: d.value,
    maxUses: d.maxUses,
    usedCount: d.usedCount,
    startsAt: d.startsAt ? d.startsAt.toISOString() : null,
    endsAt: d.endsAt ? d.endsAt.toISOString() : null,
    isActive: d.isActive,
    createdAt: d.createdAt.toISOString(),
  }));
}

export async function createDiscount(input: {
  name: string;
  code: string;
  discountType: 'fixed' | 'percentage';
  value: string;
  maxUses?: number | null;
  startsAt?: string | null;
  endsAt?: string | null;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const normalizedCode = input.code.trim().toUpperCase().replace(/\s+/g, '');
  if (normalizedCode.length < 3) {
    throw new ValidationError('Kode diskon minimal 3 karakter tanpa spasi.');
  }
  const valDec = new Decimal(input.value || 0);
  if (valDec.lte(0)) {
    throw new ValidationError('Nilai diskon harus lebih dari 0.');
  }
  if (input.discountType === 'percentage' && valDec.gt(100)) {
    throw new ValidationError('Diskon persentase tidak boleh melebihi 100%.');
  }

  const existing = await db
    .select({ id: discounts.id })
    .from(discounts)
    .where(eq(discounts.code, normalizedCode))
    .limit(1);
  if (existing.length > 0) {
    throw new ConflictError(
      'DISCOUNT_CODE_EXISTS',
      `Kode diskon "${normalizedCode}" sudah digunakan.`
    );
  }

  const [created] = await db
    .insert(discounts)
    .values({
      name: input.name.trim(),
      code: normalizedCode,
      discountType: input.discountType,
      value: valDec.toFixed(2),
      maxUses: input.maxUses && input.maxUses > 0 ? input.maxUses : null,
      startsAt: input.startsAt ? new Date(input.startsAt) : null,
      endsAt: input.endsAt ? new Date(input.endsAt) : null,
      isActive: true,
      createdBy: input.actorUserId,
    })
    .returning();

  await logAudit({
    actorUserId: input.actorUserId,
    action: 'DISCOUNT_CREATED',
    entityType: 'discount',
    entityId: created.id,
    afterJson: {
      code: created.code,
      discountType: created.discountType,
      value: created.value,
      maxUses: created.maxUses,
    },
    ipAddress: input.ipAddress,
  });

  return created;
}

export async function toggleDiscountStatus(input: {
  discountId: string;
  isActive: boolean;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const [existing] = await db
    .select()
    .from(discounts)
    .where(eq(discounts.id, input.discountId))
    .limit(1);
  if (!existing) {
    throw new NotFoundError('Kode diskon tidak ditemukan.');
  }

  const [updated] = await db
    .update(discounts)
    .set({ isActive: input.isActive, updatedAt: new Date() })
    .where(eq(discounts.id, existing.id))
    .returning();

  await logAudit({
    actorUserId: input.actorUserId,
    action: 'DISCOUNT_STATUS_CHANGED',
    entityType: 'discount',
    entityId: existing.id,
    beforeJson: { isActive: existing.isActive },
    afterJson: { isActive: updated.isActive },
    ipAddress: input.ipAddress,
  });

  return updated;
}
