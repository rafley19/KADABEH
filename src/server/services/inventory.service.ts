import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import Decimal from 'decimal.js';
import {
  branches,
  inventory,
  inventoryMovements,
  productCategories,
  products,
  productUnits,
} from '@drizzle/schema';
import { getDb } from '@/lib/db';
import { ensureDatabaseBootstrapped } from '@/lib/db/bootstrap';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '@/lib/utils/errors';
import { logAudit } from './audit.service';

/**
 * Ensures every non-archived product has an inventory row in the target branch.
 * Safely backfills missing rows (e.g., when a new branch was created) without touching existing quantities.
 */
export async function ensureBranchInventoryRows(branchId: string): Promise<void> {
  const db = getDb();
  const [allProds, existingBranchInv, sampleInv] = await Promise.all([
    db
      .select({ id: products.id })
      .from(products)
      .where(isNull(products.archivedAt)),
    db
      .select({ productId: inventory.productId })
      .from(inventory)
      .where(eq(inventory.branchId, branchId)),
    db
      .select({
        productId: inventory.productId,
        wacCost: inventory.wacCostPerBaseUnitIdr,
        lowThresh: inventory.lowStockThresholdBase,
      })
      .from(inventory),
  ]);

  const existingSet = new Set(existingBranchInv.map((r) => r.productId));
  const missing = allProds.filter((p) => !existingSet.has(p.id));
  if (missing.length === 0) return;

  const defaultsMap = new Map<string, { wacCost: string; lowThresh: string }>();
  for (const row of sampleInv) {
    if (!defaultsMap.has(row.productId)) {
      defaultsMap.set(row.productId, {
        wacCost: row.wacCost,
        lowThresh: row.lowThresh,
      });
    }
  }

  for (const prod of missing) {
    const def = defaultsMap.get(prod.id);
    await db
      .insert(inventory)
      .values({
        branchId,
        productId: prod.id,
        qtyOnHandBase: '0.0000',
        wacCostPerBaseUnitIdr: def?.wacCost ?? '0.0000',
        lowStockThresholdBase: def?.lowThresh ?? '5.0000',
      })
      .onConflictDoNothing();
  }
}

async function resolveBranch(requestedBranchId?: string | null) {
  const db = getDb();
  if (requestedBranchId) {
    const [b] = await db
      .select()
      .from(branches)
      .where(eq(branches.id, requestedBranchId))
      .limit(1);
    if (b) return b;
  }
  const [first] = await db
    .select()
    .from(branches)
    .where(eq(branches.isActive, true))
    .orderBy(asc(branches.createdAt))
    .limit(1);
  if (!first) {
    throw new NotFoundError('Cabang aktif tidak ditemukan.');
  }
  return first;
}

export async function getInventoryOverviewForOwner(requestedBranchId?: string | null) {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const branch = await resolveBranch(requestedBranchId);
  await ensureBranchInventoryRows(branch.id);

  const [branchesList, items, movements] = await Promise.all([
    db
      .select({
        id: branches.id,
        code: branches.code,
        name: branches.name,
      })
      .from(branches)
      .where(eq(branches.isActive, true))
      .orderBy(asc(branches.createdAt)),
    db
      .select({
        inventoryId: inventory.id,
        productId: products.id,
        sku: products.sku,
        productName: products.name,
        categoryName: productCategories.name,
        unitCode: productUnits.code,
        allowDecimal: productUnits.allowDecimal,
        qtyOnHandBase: inventory.qtyOnHandBase,
        wacCostPerBaseUnitIdr: inventory.wacCostPerBaseUnitIdr,
        lowStockThresholdBase: inventory.lowStockThresholdBase,
        isActive: products.isActive,
        updatedAt: inventory.updatedAt,
      })
      .from(inventory)
      .innerJoin(products, eq(inventory.productId, products.id))
      .innerJoin(productCategories, eq(products.categoryId, productCategories.id))
      .innerJoin(productUnits, eq(products.baseUnitId, productUnits.id))
      .where(
        and(eq(inventory.branchId, branch.id), isNull(products.archivedAt))
      )
      .orderBy(asc(products.name)),
    db
      .select({
        id: inventoryMovements.id,
        productName: products.name,
        sku: products.sku,
        unitCode: productUnits.code,
        movementType: inventoryMovements.movementType,
        qtyDeltaBase: inventoryMovements.qtyDeltaBase,
        qtyBeforeBase: inventoryMovements.qtyBeforeBase,
        qtyAfterBase: inventoryMovements.qtyAfterBase,
        unitCostIdr: inventoryMovements.unitCostIdr,
        reason: inventoryMovements.reason,
        createdAt: inventoryMovements.createdAt,
      })
      .from(inventoryMovements)
      .innerJoin(products, eq(inventoryMovements.productId, products.id))
      .innerJoin(productUnits, eq(products.baseUnitId, productUnits.id))
      .where(eq(inventoryMovements.branchId, branch.id))
      .orderBy(desc(inventoryMovements.createdAt))
      .limit(40),
  ]);

  return {
    branches: branchesList,
    branch: {
      id: branch.id,
      code: branch.code,
      name: branch.name,
      allowNegativeStock: branch.allowNegativeStock,
    },
    items: items.map((row) => {
      const qty = new Decimal(row.qtyOnHandBase);
      const wac = new Decimal(row.wacCostPerBaseUnitIdr);
      const low = new Decimal(row.lowStockThresholdBase);
      const status: 'habis' | 'menipis' | 'aman' = qty.lte(0)
        ? 'habis'
        : qty.lte(low)
          ? 'menipis'
          : 'aman';
      return {
        ...row,
        stockValueIdr: qty.times(wac).toFixed(2),
        status,
        updatedAt: row.updatedAt.toISOString(),
      };
    }),
    movements: movements.map((m) => ({
      ...m,
      createdAt: m.createdAt.toISOString(),
    })),
  };
}

/**
 * Read-only Cashier stock view — strictly omits WAC cost & stock valuation.
 */
export async function getInventoryForCashier(branchId: string) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const items = await db
    .select({
      productId: products.id,
      sku: products.sku,
      productName: products.name,
      categoryName: productCategories.name,
      unitCode: productUnits.code,
      qtyOnHandBase: inventory.qtyOnHandBase,
      lowStockThresholdBase: inventory.lowStockThresholdBase,
      updatedAt: inventory.updatedAt,
    })
    .from(inventory)
    .innerJoin(products, eq(inventory.productId, products.id))
    .innerJoin(productCategories, eq(products.categoryId, productCategories.id))
    .innerJoin(productUnits, eq(products.baseUnitId, productUnits.id))
    .where(
      and(
        eq(inventory.branchId, branchId),
        eq(products.isActive, true),
        isNull(products.archivedAt)
      )
    )
    .orderBy(asc(products.name));

  return items.map((row) => {
    const qty = new Decimal(row.qtyOnHandBase);
    const low = new Decimal(row.lowStockThresholdBase);
    const status: 'habis' | 'menipis' | 'aman' = qty.lte(0)
      ? 'habis'
      : qty.lte(low)
        ? 'menipis'
        : 'aman';
    return {
      productId: row.productId,
      sku: row.sku,
      productName: row.productName,
      categoryName: row.categoryName,
      unitCode: row.unitCode,
      qtyOnHandBase: row.qtyOnHandBase,
      lowStockThresholdBase: row.lowStockThresholdBase,
      status,
      updatedAt: row.updatedAt.toISOString(),
    };
  });
}

export type StockAdjustmentMode =
  | 'add'
  | 'subtract'
  | 'set'
  | 'damaged'
  | 'expired';

export async function adjustInventoryStock(input: {
  branchId?: string | null;
  productId: string;
  mode: StockAdjustmentMode;
  quantityBase: string;
  newWacCostIdr?: string;
  reason: string;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const branch = await resolveBranch(input.branchId);
  await ensureBranchInventoryRows(branch.id);

  const qtyInput = new Decimal(input.quantityBase || 0);
  if (input.mode === 'set') {
    if (qtyInput.isNegative()) {
      throw new ValidationError('Nilai stock opname tidak boleh negatif.');
    }
  } else if (qtyInput.lte(0)) {
    throw new ValidationError('Jumlah perubahan stok harus lebih dari 0.');
  }

  const reason = input.reason.trim();
  if (reason.length < 3) {
    throw new ValidationError('Alasan penyesuaian stok wajib diisi.');
  }

  const result = await db.transaction(async (tx) => {
    // Row-level lock on inventory row
    const locked = await tx.execute(
      sql`SELECT id, qty_on_hand_base, wac_cost_per_base_unit_idr
          FROM inventory
          WHERE branch_id = ${branch.id} AND product_id = ${input.productId}
          FOR UPDATE`
    );

    const row = locked.rows[0] as
      | {
          id: string;
          qty_on_hand_base: string;
          wac_cost_per_base_unit_idr: string;
        }
      | undefined;

    if (!row) {
      throw new NotFoundError('Data stok produk di cabang ini tidak ditemukan.');
    }

    const beforeQty = new Decimal(row.qty_on_hand_base);
    let afterQty: Decimal;
    let deltaQty: Decimal;
    let movementType: string;

    if (input.mode === 'add') {
      deltaQty = qtyInput;
      afterQty = beforeQty.plus(qtyInput);
      movementType = 'owner_adjustment';
    } else if (input.mode === 'set') {
      afterQty = qtyInput;
      deltaQty = afterQty.minus(beforeQty);
      movementType = 'owner_adjustment';
    } else if (input.mode === 'damaged') {
      deltaQty = qtyInput.negated();
      afterQty = beforeQty.minus(qtyInput);
      movementType = 'damaged_out';
    } else if (input.mode === 'expired') {
      deltaQty = qtyInput.negated();
      afterQty = beforeQty.minus(qtyInput);
      movementType = 'expired_out';
    } else {
      deltaQty = qtyInput.negated();
      afterQty = beforeQty.minus(qtyInput);
      movementType = 'owner_adjustment';
    }

    if (afterQty.isNegative() && !branch.allowNegativeStock) {
      throw new ConflictError(
        'INSUFFICIENT_STOCK',
        `Stok tidak mencukupi. Stok saat ini ${beforeQty.toFixed(2)}, tidak bisa dikurangi menjadi negatif.`
      );
    }

    let nextWac = new Decimal(row.wac_cost_per_base_unit_idr);
    if (input.newWacCostIdr !== undefined && input.newWacCostIdr.trim() !== '') {
      const candidateWac = new Decimal(input.newWacCostIdr);
      if (candidateWac.isNegative()) {
        throw new ValidationError('Harga modal (WAC) tidak boleh negatif.');
      }
      nextWac = candidateWac;
    }

    const now = new Date();
    await tx
      .update(inventory)
      .set({
        qtyOnHandBase: afterQty.toFixed(4),
        wacCostPerBaseUnitIdr: nextWac.toFixed(4),
        updatedAt: now,
      })
      .where(eq(inventory.id, row.id));

    await tx.insert(inventoryMovements).values({
      branchId: branch.id,
      productId: input.productId,
      inventoryId: row.id,
      movementType,
      qtyDeltaBase: deltaQty.toFixed(4),
      qtyBeforeBase: beforeQty.toFixed(4),
      qtyAfterBase: afterQty.toFixed(4),
      unitCostIdr: nextWac.toFixed(4),
      referenceType: 'owner_manual_adjustment',
      referenceId: row.id,
      reason,
      actorUserId: input.actorUserId,
    });

    await logAudit(
      {
        branchId: branch.id,
        actorUserId: input.actorUserId,
        action: 'INVENTORY_ADJUSTED',
        entityType: 'inventory',
        entityId: row.id,
        beforeJson: {
          qtyOnHandBase: beforeQty.toFixed(4),
          wacCostPerBaseUnitIdr: row.wac_cost_per_base_unit_idr,
        },
        afterJson: {
          qtyOnHandBase: afterQty.toFixed(4),
          wacCostPerBaseUnitIdr: nextWac.toFixed(4),
          mode: input.mode,
        },
        reason,
        ipAddress: input.ipAddress,
      },
      tx
    );

    return {
      inventoryId: row.id,
      qtyBeforeBase: beforeQty.toFixed(4),
      qtyDeltaBase: deltaQty.toFixed(4),
      qtyAfterBase: afterQty.toFixed(4),
      wacCostPerBaseUnitIdr: nextWac.toFixed(4),
    };
  });

  return result;
}

export async function deleteInventoryMovements(input: {
  movementIds: string[];
  branchId?: string | null;
  actorUserId: string | null;
  ipAddress: string;
}): Promise<{ deletedCount: number }> {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const uniqueIds = Array.from(new Set(input.movementIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    throw new ValidationError(
      'Pilih minimal 1 catatan mutasi stok untuk dihapus.'
    );
  }

  const deletedRows = await db.transaction(async (tx) => {
    const whereClause = input.branchId
      ? and(
          inArray(inventoryMovements.id, uniqueIds),
          eq(inventoryMovements.branchId, input.branchId)
        )
      : inArray(inventoryMovements.id, uniqueIds);

    const rows = await tx
      .delete(inventoryMovements)
      .where(whereClause)
      .returning({
        id: inventoryMovements.id,
        branchId: inventoryMovements.branchId,
      });

    if (rows.length === 0) {
      throw new NotFoundError('Catatan mutasi stok tidak ditemukan.');
    }

    await logAudit(
      {
        branchId: input.branchId ?? rows[0].branchId,
        actorUserId: input.actorUserId,
        action: 'INVENTORY_MOVEMENTS_DELETED',
        entityType: 'inventory_movement',
        entityId: rows[0].id,
        afterJson: {
          deletedCount: rows.length,
          deletedIds: rows.map((r) => r.id),
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return rows;
  });

  return { deletedCount: deletedRows.length };
}
