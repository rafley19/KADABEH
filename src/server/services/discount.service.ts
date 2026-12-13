import { and, desc, eq, isNull, ne } from 'drizzle-orm';
import Decimal from 'decimal.js';
import { discounts, discountUsages, products, productUnits } from '@drizzle/schema';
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
    .select({
      id: discounts.id,
      name: discounts.name,
      code: discounts.code,
      discountType: discounts.discountType,
      value: discounts.value,
      targetProductId: discounts.targetProductId,
      targetProductName: products.name,
      targetUnitCode: productUnits.code,
      minQtyBase: discounts.minQtyBase,
      maxUses: discounts.maxUses,
      usedCount: discounts.usedCount,
      startsAt: discounts.startsAt,
      endsAt: discounts.endsAt,
      isActive: discounts.isActive,
      createdAt: discounts.createdAt,
    })
    .from(discounts)
    .leftJoin(products, eq(discounts.targetProductId, products.id))
    .leftJoin(productUnits, eq(products.baseUnitId, productUnits.id))
    .where(isNull(discounts.archivedAt))
    .orderBy(desc(discounts.createdAt));

  return rows.map((d) => ({
    id: d.id,
    name: d.name,
    code: d.code,
    discountType: d.discountType as 'fixed' | 'percentage',
    value: d.value,
    targetProductId: d.targetProductId,
    targetProductName: d.targetProductName ?? null,
    targetUnitCode: d.targetUnitCode ?? null,
    minQtyBase: d.minQtyBase ?? null,
    maxUses: d.maxUses,
    usedCount: d.usedCount,
    startsAt: d.startsAt ? d.startsAt.toISOString() : null,
    endsAt: d.endsAt ? d.endsAt.toISOString() : null,
    isActive: d.isActive,
    createdAt: d.createdAt.toISOString(),
  }));
}

export async function listAvailableDiscountsForCashier() {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const now = new Date();
  const rows = await db
    .select({
      id: discounts.id,
      name: discounts.name,
      code: discounts.code,
      discountType: discounts.discountType,
      value: discounts.value,
      targetProductId: discounts.targetProductId,
      targetProductName: products.name,
      targetUnitCode: productUnits.code,
      minQtyBase: discounts.minQtyBase,
      maxUses: discounts.maxUses,
      usedCount: discounts.usedCount,
      startsAt: discounts.startsAt,
      endsAt: discounts.endsAt,
    })
    .from(discounts)
    .leftJoin(products, eq(discounts.targetProductId, products.id))
    .leftJoin(productUnits, eq(products.baseUnitId, productUnits.id))
    .where(and(eq(discounts.isActive, true), isNull(discounts.archivedAt)))
    .orderBy(desc(discounts.createdAt));

  return rows
    .filter((d) => {
      if (d.startsAt && d.startsAt > now) return false;
      if (d.endsAt && d.endsAt < now) return false;
      if (d.maxUses !== null && d.usedCount >= d.maxUses) return false;
      return true;
    })
    .map((d) => ({
      id: d.id,
      name: d.name,
      code: d.code,
      discountType: d.discountType as 'fixed' | 'percentage',
      value: d.value,
      targetProductId: d.targetProductId,
      targetProductName: d.targetProductName ?? null,
      targetUnitCode: d.targetUnitCode ?? null,
      minQtyBase: d.minQtyBase ?? null,
      maxUses: d.maxUses,
      usedCount: d.usedCount,
    }));
}

export async function createDiscount(input: {
  name: string;
  code: string;
  discountType: 'fixed' | 'percentage';
  value: string;
  targetProductId?: string | null;
  minQtyBase?: string | null;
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

  let validatedProductId: string | null = null;
  if (input.targetProductId) {
    const [prod] = await db
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.id, input.targetProductId), isNull(products.archivedAt)))
      .limit(1);
    if (!prod) {
      throw new NotFoundError('Produk target diskon tidak ditemukan.');
    }
    validatedProductId = prod.id;
  }

  let validatedMinQty: string | null = null;
  if (input.minQtyBase !== undefined && input.minQtyBase !== null && String(input.minQtyBase).trim() !== '') {
    const minQtyDec = new Decimal(String(input.minQtyBase).replace(',', '.').trim());
    if (minQtyDec.lte(0)) {
      throw new ValidationError('Minimal jumlah pembelian harus lebih dari 0.');
    }
    validatedMinQty = minQtyDec.toFixed(4);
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
      targetProductId: validatedProductId,
      minQtyBase: validatedMinQty,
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
  return updateDiscount({
    discountId: input.discountId,
    isActive: input.isActive,
    actorUserId: input.actorUserId,
    ipAddress: input.ipAddress,
  });
}

export async function updateDiscount(input: {
  discountId: string;
  name?: string;
  code?: string;
  discountType?: 'fixed' | 'percentage';
  value?: string;
  targetProductId?: string | null;
  minQtyBase?: string | null;
  maxUses?: number | null;
  isActive?: boolean;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const [existing] = await db
    .select()
    .from(discounts)
    .where(and(eq(discounts.id, input.discountId), isNull(discounts.archivedAt)))
    .limit(1);
  if (!existing) {
    throw new NotFoundError('Kode diskon tidak ditemukan.');
  }

  const nextName =
    input.name !== undefined ? input.name.trim() : existing.name;
  if (nextName.length < 2) {
    throw new ValidationError('Nama promo diskon minimal 2 karakter.');
  }

  const nextCode =
    input.code !== undefined
      ? input.code.trim().toUpperCase().replace(/\s+/g, '')
      : existing.code;
  if (nextCode.length < 3) {
    throw new ValidationError('Kode diskon minimal 3 karakter tanpa spasi.');
  }

  if (nextCode !== existing.code) {
    const [dup] = await db
      .select({ id: discounts.id })
      .from(discounts)
      .where(and(eq(discounts.code, nextCode), ne(discounts.id, existing.id)))
      .limit(1);
    if (dup) {
      throw new ConflictError(
        'DISCOUNT_CODE_EXISTS',
        `Kode diskon "${nextCode}" sudah digunakan.`
      );
    }
  }

  const nextType =
    input.discountType ?? (existing.discountType as 'fixed' | 'percentage');
  const nextVal =
    input.value !== undefined
      ? new Decimal(input.value || 0)
      : new Decimal(existing.value);
  if (nextVal.lte(0)) {
    throw new ValidationError('Nilai diskon harus lebih dari 0.');
  }
  if (nextType === 'percentage' && nextVal.gt(100)) {
    throw new ValidationError('Diskon persentase tidak boleh melebihi 100%.');
  }

  const nextMaxUses =
    input.maxUses !== undefined
      ? input.maxUses && input.maxUses > 0
        ? input.maxUses
        : null
      : existing.maxUses;

  let nextTargetProductId = existing.targetProductId;
  if (input.targetProductId !== undefined) {
    if (!input.targetProductId) {
      nextTargetProductId = null;
    } else {
      const [prod] = await db
        .select({ id: products.id })
        .from(products)
        .where(and(eq(products.id, input.targetProductId), isNull(products.archivedAt)))
        .limit(1);
      if (!prod) {
        throw new NotFoundError('Produk target diskon tidak ditemukan.');
      }
      nextTargetProductId = prod.id;
    }
  }

  let nextMinQtyBase = existing.minQtyBase;
  if (input.minQtyBase !== undefined) {
    if (input.minQtyBase === null || String(input.minQtyBase).trim() === '') {
      nextMinQtyBase = null;
    } else {
      const minQtyDec = new Decimal(String(input.minQtyBase).replace(',', '.').trim());
      if (minQtyDec.lte(0)) {
        throw new ValidationError('Minimal jumlah pembelian harus lebih dari 0.');
      }
      nextMinQtyBase = minQtyDec.toFixed(4);
    }
  }

  const [updated] = await db
    .update(discounts)
    .set({
      name: nextName,
      code: nextCode,
      discountType: nextType,
      value: nextVal.toFixed(2),
      targetProductId: nextTargetProductId,
      minQtyBase: nextMinQtyBase,
      maxUses: nextMaxUses,
      isActive: input.isActive !== undefined ? input.isActive : existing.isActive,
      updatedAt: new Date(),
    })
    .where(eq(discounts.id, existing.id))
    .returning();

  await logAudit({
    actorUserId: input.actorUserId,
    action: 'DISCOUNT_UPDATED',
    entityType: 'discount',
    entityId: existing.id,
    beforeJson: {
      name: existing.name,
      code: existing.code,
      discountType: existing.discountType,
      value: existing.value,
      maxUses: existing.maxUses,
      isActive: existing.isActive,
    },
    afterJson: {
      name: updated.name,
      code: updated.code,
      discountType: updated.discountType,
      value: updated.value,
      maxUses: updated.maxUses,
      isActive: updated.isActive,
    },
    ipAddress: input.ipAddress,
  });

  return updated;
}

export async function deleteOrArchiveDiscount(input: {
  discountId: string;
  actorUserId: string | null;
  ipAddress: string;
}): Promise<{ id: string; code: string; mode: 'deleted' | 'archived' }> {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const [existing] = await db
    .select()
    .from(discounts)
    .where(and(eq(discounts.id, input.discountId), isNull(discounts.archivedAt)))
    .limit(1);
  if (!existing) {
    throw new NotFoundError('Kode diskon tidak ditemukan.');
  }

  const [usageRef] = await db
    .select({ id: discountUsages.id })
    .from(discountUsages)
    .where(eq(discountUsages.discountId, existing.id))
    .limit(1);

  const hasHistory = Boolean(usageRef) || existing.usedCount > 0;
  const now = new Date();

  if (hasHistory) {
    await db
      .update(discounts)
      .set({ isActive: false, archivedAt: now, updatedAt: now })
      .where(eq(discounts.id, existing.id));
  } else {
    await db.delete(discounts).where(eq(discounts.id, existing.id));
  }

  await logAudit({
    actorUserId: input.actorUserId,
    action: hasHistory ? 'DISCOUNT_ARCHIVED' : 'DISCOUNT_DELETED',
    entityType: 'discount',
    entityId: existing.id,
    beforeJson: { code: existing.code, name: existing.name },
    afterJson: { mode: hasHistory ? 'archived' : 'deleted' },
    ipAddress: input.ipAddress,
  });

  return {
    id: existing.id,
    code: existing.code,
    mode: hasHistory ? 'archived' : 'deleted',
  };
}
