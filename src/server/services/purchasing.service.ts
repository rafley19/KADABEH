import { asc, desc, eq, inArray, sql } from 'drizzle-orm';
import Decimal from 'decimal.js';
import {
  branches,
  expenseCategories,
  expenses,
  inventory,
  inventoryMovements,
  products,
  productUnitConversions,
  purchaseItems,
  purchases,
  suppliers,
} from '@drizzle/schema';
import { getDb } from '@/lib/db';
import { ensureDatabaseBootstrapped } from '@/lib/db/bootstrap';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '@/lib/utils/errors';
import { logAudit } from './audit.service';

async function resolveBranchId(requestedBranchId?: string | null): Promise<string> {
  const db = getDb();
  if (requestedBranchId) {
    const [b] = await db
      .select({ id: branches.id })
      .from(branches)
      .where(eq(branches.id, requestedBranchId))
      .limit(1);
    if (b) return b.id;
  }
  const [first] = await db
    .select({ id: branches.id })
    .from(branches)
    .where(eq(branches.isActive, true))
    .orderBy(asc(branches.createdAt))
    .limit(1);
  if (!first) throw new NotFoundError('Cabang aktif tidak ditemukan.');
  return first.id;
}

// ============================================================================
// SUPPLIERS
// ============================================================================

export async function listSuppliersForOwner() {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const rows = await db.select().from(suppliers).orderBy(asc(suppliers.name));
  return rows.map((s) => ({
    ...s,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  }));
}

export async function createSupplier(input: {
  name: string;
  phone?: string;
  contactPerson?: string;
  address?: string;
  notes?: string;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  if (input.name.trim().length < 2) {
    throw new ValidationError('Nama supplier minimal 2 karakter.');
  }

  const [created] = await db
    .insert(suppliers)
    .values({
      name: input.name.trim(),
      phone: (input.phone || '').trim(),
      contactPerson: (input.contactPerson || '').trim(),
      address: (input.address || '').trim(),
      notes: (input.notes || '').trim(),
      isActive: true,
    })
    .returning();

  await logAudit({
    actorUserId: input.actorUserId,
    action: 'SUPPLIER_CREATED',
    entityType: 'supplier',
    entityId: created.id,
    afterJson: { name: created.name },
    ipAddress: input.ipAddress,
  });

  return created;
}

export async function updateSupplier(input: {
  supplierId: string;
  name?: string;
  phone?: string;
  contactPerson?: string;
  address?: string;
  notes?: string;
  isActive?: boolean;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const [existing] = await db
    .select()
    .from(suppliers)
    .where(eq(suppliers.id, input.supplierId))
    .limit(1);
  if (!existing) throw new NotFoundError('Supplier tidak ditemukan.');

  const [updated] = await db
    .update(suppliers)
    .set({
      name: input.name !== undefined ? input.name.trim() : existing.name,
      phone: input.phone !== undefined ? input.phone.trim() : existing.phone,
      contactPerson:
        input.contactPerson !== undefined
          ? input.contactPerson.trim()
          : existing.contactPerson,
      address:
        input.address !== undefined ? input.address.trim() : existing.address,
      notes: input.notes !== undefined ? input.notes.trim() : existing.notes,
      isActive: input.isActive ?? existing.isActive,
      updatedAt: new Date(),
    })
    .where(eq(suppliers.id, existing.id))
    .returning();

  await logAudit({
    actorUserId: input.actorUserId,
    action: 'SUPPLIER_UPDATED',
    entityType: 'supplier',
    entityId: existing.id,
    afterJson: { name: updated.name, isActive: updated.isActive },
    ipAddress: input.ipAddress,
  });

  return updated;
}

export async function deleteSuppliers(input: {
  supplierIds: string[];
  actorUserId: string | null;
  ipAddress: string;
}): Promise<{ deletedCount: number }> {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const uniqueIds = Array.from(new Set(input.supplierIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    throw new ValidationError('Pilih minimal 1 supplier untuk dihapus.');
  }

  const linked = await db
    .select({
      supplierId: purchases.supplierId,
      supplierName: suppliers.name,
    })
    .from(purchases)
    .innerJoin(suppliers, eq(purchases.supplierId, suppliers.id))
    .where(inArray(purchases.supplierId, uniqueIds));

  if (linked.length > 0) {
    const names = Array.from(new Set(linked.map((l) => l.supplierName))).join(', ');
    throw new ConflictError(
      'SUPPLIER_IN_USE',
      `Supplier (${names}) sudah tercatat pada riwayat pembelian. Hapus riwayat pembelian terkait terlebih dahulu atau nonaktifkan supplier.`
    );
  }

  const deletedRows = await db
    .delete(suppliers)
    .where(inArray(suppliers.id, uniqueIds))
    .returning({ id: suppliers.id, name: suppliers.name });

  await logAudit({
    actorUserId: input.actorUserId,
    action: 'SUPPLIERS_BULK_DELETED',
    entityType: 'supplier',
    afterJson: { deletedIds: deletedRows.map((r) => r.id) },
    ipAddress: input.ipAddress,
  });

  return { deletedCount: deletedRows.length };
}

// ============================================================================
// PURCHASES + WEIGHTED AVERAGE COST (WAC) ON RECEIVE
// ============================================================================

export function calculateWeightedAverageCost(
  oldQtyBase: Decimal,
  oldWacIdr: Decimal,
  incomingQtyBase: Decimal,
  incomingUnitCostBaseIdr: Decimal
): Decimal {
  const safeOldQty = oldQtyBase.lt(0) ? new Decimal(0) : oldQtyBase;
  const totalQty = safeOldQty.plus(incomingQtyBase);
  if (totalQty.lte(0)) return incomingUnitCostBaseIdr.toDecimalPlaces(4);
  return safeOldQty
    .times(oldWacIdr)
    .plus(incomingQtyBase.times(incomingUnitCostBaseIdr))
    .div(totalQty)
    .toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
}

export async function listPurchasesForOwner() {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const rows = await db
    .select({
      id: purchases.id,
      purchaseNumber: purchases.purchaseNumber,
      branchId: purchases.branchId,
      branchName: branches.name,
      supplierId: purchases.supplierId,
      supplierName: suppliers.name,
      purchaseDate: purchases.purchaseDate,
      totalIdr: purchases.totalIdr,
      paymentMethod: purchases.paymentMethod,
      paymentStatus: purchases.paymentStatus,
      receiveStatus: purchases.receiveStatus,
      receivedAt: purchases.receivedAt,
      proofUrl: purchases.proofUrl,
      notes: purchases.notes,
    })
    .from(purchases)
    .innerJoin(branches, eq(purchases.branchId, branches.id))
    .innerJoin(suppliers, eq(purchases.supplierId, suppliers.id))
    .orderBy(desc(purchases.purchaseDate))
    .limit(60);

  return rows.map((r) => ({
    ...r,
    purchaseDate: r.purchaseDate.toISOString(),
    receivedAt: r.receivedAt ? r.receivedAt.toISOString() : null,
  }));
}

export async function createPurchase(input: {
  branchId?: string | null;
  supplierId: string;
  paymentMethod: 'cash' | 'bank_transfer' | 'qris';
  paymentStatus: 'unpaid' | 'partial' | 'paid';
  receiveImmediately: boolean;
  proofUrl?: string;
  notes?: string;
  items: Array<{
    productId: string;
    unitId: string;
    qtyInput: string;
    unitCostInputIdr: string;
  }>;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const branchId = await resolveBranchId(input.branchId);

  if (!input.items || input.items.length === 0) {
    throw new ValidationError('Daftar barang pembelian tidak boleh kosong.');
  }

  const createdId = await db.transaction(async (tx) => {
    const prodIds = Array.from(new Set(input.items.map((i) => i.productId)));
    const [prodRows, convRows] = await Promise.all([
      tx.select().from(products).where(inArray(products.id, prodIds)),
      tx
        .select()
        .from(productUnitConversions)
        .where(inArray(productUnitConversions.productId, prodIds)),
    ]);

    const prodMap = new Map(prodRows.map((p) => [p.id, p]));
    const convMap = new Map(
      convRows.map((c) => [`${c.productId}:${c.fromUnitId}`, c])
    );

    const prepared = input.items.map((item) => {
      const prod = prodMap.get(item.productId);
      if (!prod) throw new ValidationError('Produk pembelian tidak ditemukan.');
      const qtyInput = new Decimal(item.qtyInput || 0);
      const unitCostInput = new Decimal(item.unitCostInputIdr || 0);
      if (qtyInput.lte(0)) {
        throw new ValidationError(`Jumlah beli "${prod.name}" harus > 0.`);
      }
      if (unitCostInput.isNegative()) {
        throw new ValidationError(`Harga beli "${prod.name}" tidak valid.`);
      }

      const conv = convMap.get(`${prod.id}:${item.unitId}`);
      const mult =
        item.unitId === prod.baseUnitId
          ? new Decimal(1)
          : conv
            ? new Decimal(conv.toBaseMultiplier)
            : new Decimal(1);

      const qtyBase = qtyInput.times(mult).toDecimalPlaces(4);
      const lineTotal = qtyInput
        .times(unitCostInput)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      const unitCostBase = lineTotal.div(qtyBase).toDecimalPlaces(4);

      return {
        productId: prod.id,
        unitId: item.unitId,
        qtyInput,
        qtyBase,
        unitCostInput,
        unitCostBase,
        lineTotal,
      };
    });

    const total = prepared.reduce(
      (acc, l) => acc.plus(l.lineTotal),
      new Decimal(0)
    );
    const dateCode = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .format(new Date())
      .replace(/-/g, '');
    const purchaseNumber = `PO-${dateCode}-${Math.floor(
      1000 + Math.random() * 9000
    )}`;

    const [po] = await tx
      .insert(purchases)
      .values({
        purchaseNumber,
        branchId,
        supplierId: input.supplierId,
        subtotalIdr: total.toFixed(2),
        totalIdr: total.toFixed(2),
        paymentMethod: input.paymentMethod,
        paymentStatus: input.paymentStatus,
        receiveStatus: 'pending',
        proofUrl: (input.proofUrl || '').trim(),
        notes: (input.notes || '').trim(),
        createdBy: input.actorUserId,
      })
      .returning();

    await tx.insert(purchaseItems).values(
      prepared.map((l) => ({
        purchaseId: po.id,
        productId: l.productId,
        unitId: l.unitId,
        qtyInput: l.qtyInput.toFixed(4),
        qtyBase: l.qtyBase.toFixed(4),
        unitCostInputIdr: l.unitCostInput.toFixed(2),
        unitCostBaseIdr: l.unitCostBase.toFixed(4),
        lineTotalIdr: l.lineTotal.toFixed(2),
      }))
    );

    await logAudit(
      {
        branchId,
        actorUserId: input.actorUserId,
        action: 'PURCHASE_CREATED',
        entityType: 'purchase',
        entityId: po.id,
        afterJson: {
          purchaseNumber,
          totalIdr: total.toFixed(2),
          itemCount: prepared.length,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return po.id;
  });

  if (input.receiveImmediately) {
    await receivePurchaseAndRecalculateWac({
      purchaseId: createdId,
      actorUserId: input.actorUserId,
      ipAddress: input.ipAddress,
    });
  }

  return { id: createdId };
}

export async function receivePurchaseAndRecalculateWac(input: {
  purchaseId: string;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  await db.transaction(async (tx) => {
    const [po] = await tx
      .select()
      .from(purchases)
      .where(eq(purchases.id, input.purchaseId))
      .limit(1);

    if (!po) throw new NotFoundError('Data pembelian tidak ditemukan.');
    if (po.receiveStatus === 'received') {
      throw new ConflictError(
        'ALREADY_RECEIVED',
        'Pembelian ini sudah pernah diterima dan ditambahkan ke stok.'
      );
    }

    const items = await tx
      .select()
      .from(purchaseItems)
      .where(eq(purchaseItems.purchaseId, po.id));

    const now = new Date();
    for (const item of items) {
      const locked = await tx.execute(
        sql`SELECT id, qty_on_hand_base, wac_cost_per_base_unit_idr
            FROM inventory
            WHERE branch_id = ${po.branchId} AND product_id = ${item.productId}
            FOR UPDATE`
      );
      const invRow = locked.rows[0] as
        | {
            id: string;
            qty_on_hand_base: string;
            wac_cost_per_base_unit_idr: string;
          }
        | undefined;

      const inQty = new Decimal(item.qtyBase);
      const inCost = new Decimal(item.unitCostBaseIdr);

      let inventoryId: string;
      let beforeQty: Decimal;
      let afterQty: Decimal;
      let nextWac: Decimal;

      if (!invRow) {
        beforeQty = new Decimal(0);
        afterQty = inQty;
        nextWac = inCost;
        const [createdInv] = await tx
          .insert(inventory)
          .values({
            branchId: po.branchId,
            productId: item.productId,
            qtyOnHandBase: afterQty.toFixed(4),
            wacCostPerBaseUnitIdr: nextWac.toFixed(4),
            lowStockThresholdBase: '5.0000',
          })
          .returning();
        inventoryId = createdInv.id;
      } else {
        inventoryId = invRow.id;
        beforeQty = new Decimal(invRow.qty_on_hand_base);
        const oldWac = new Decimal(invRow.wac_cost_per_base_unit_idr);
        afterQty = beforeQty.plus(inQty);
        nextWac = calculateWeightedAverageCost(beforeQty, oldWac, inQty, inCost);

        await tx
          .update(inventory)
          .set({
            qtyOnHandBase: afterQty.toFixed(4),
            wacCostPerBaseUnitIdr: nextWac.toFixed(4),
            updatedAt: now,
          })
          .where(eq(inventory.id, inventoryId));
      }

      await tx.insert(inventoryMovements).values({
        branchId: po.branchId,
        productId: item.productId,
        inventoryId,
        movementType: 'purchase_in',
        qtyDeltaBase: inQty.toFixed(4),
        qtyBeforeBase: beforeQty.toFixed(4),
        qtyAfterBase: afterQty.toFixed(4),
        unitCostIdr: inCost.toFixed(4),
        referenceType: 'purchase',
        referenceId: po.id,
        reason: `Penerimaan pembelian ${po.purchaseNumber}`,
        actorUserId: input.actorUserId,
      });
    }

    await tx
      .update(purchases)
      .set({
        receiveStatus: 'received',
        receivedAt: now,
        updatedAt: now,
      })
      .where(eq(purchases.id, po.id));

    await logAudit(
      {
        branchId: po.branchId,
        actorUserId: input.actorUserId,
        action: 'PURCHASE_RECEIVED',
        entityType: 'purchase',
        entityId: po.id,
        afterJson: { purchaseNumber: po.purchaseNumber, itemCount: items.length },
        ipAddress: input.ipAddress,
      },
      tx
    );
  });

  return { purchaseId: input.purchaseId, receiveStatus: 'received' };
}

export async function markPurchasePaid(input: {
  purchaseId: string;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const [po] = await db
    .select()
    .from(purchases)
    .where(eq(purchases.id, input.purchaseId))
    .limit(1);
  if (!po) throw new NotFoundError('Pembelian tidak ditemukan.');

  await db
    .update(purchases)
    .set({ paymentStatus: 'paid', updatedAt: new Date() })
    .where(eq(purchases.id, po.id));

  await logAudit({
    branchId: po.branchId,
    actorUserId: input.actorUserId,
    action: 'PURCHASE_MARKED_PAID',
    entityType: 'purchase',
    entityId: po.id,
    ipAddress: input.ipAddress,
  });

  return { purchaseId: po.id, paymentStatus: 'paid' };
}

export async function getPurchaseDetailForOwner(purchaseId: string) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const [po] = await db
    .select()
    .from(purchases)
    .where(eq(purchases.id, purchaseId))
    .limit(1);
  if (!po) throw new NotFoundError('Data pembelian tidak ditemukan.');

  const itemRows = await db
    .select({
      id: purchaseItems.id,
      productId: purchaseItems.productId,
      unitId: purchaseItems.unitId,
      qtyInput: purchaseItems.qtyInput,
      unitCostInputIdr: purchaseItems.unitCostInputIdr,
    })
    .from(purchaseItems)
    .where(eq(purchaseItems.purchaseId, po.id));

  return {
    id: po.id,
    purchaseNumber: po.purchaseNumber,
    branchId: po.branchId,
    supplierId: po.supplierId,
    paymentMethod: po.paymentMethod as 'cash' | 'bank_transfer' | 'qris',
    paymentStatus: po.paymentStatus as 'unpaid' | 'partial' | 'paid',
    receiveStatus: po.receiveStatus,
    proofUrl: po.proofUrl,
    notes: po.notes,
    items: itemRows,
  };
}

export async function updatePurchase(input: {
  purchaseId: string;
  supplierId: string;
  paymentMethod: 'cash' | 'bank_transfer' | 'qris';
  paymentStatus: 'unpaid' | 'partial' | 'paid';
  proofUrl?: string;
  notes?: string;
  items: Array<{
    productId: string;
    unitId: string;
    qtyInput: string;
    unitCostInputIdr: string;
  }>;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  if (!input.items || input.items.length === 0) {
    throw new ValidationError('Daftar barang pembelian tidak boleh kosong.');
  }

  await db.transaction(async (tx) => {
    const [po] = await tx
      .select()
      .from(purchases)
      .where(eq(purchases.id, input.purchaseId))
      .limit(1);
    if (!po) throw new NotFoundError('Data pembelian tidak ditemukan.');

    const prodIds = Array.from(new Set(input.items.map((i) => i.productId)));
    const [prodRows, convRows, oldItems] = await Promise.all([
      tx.select().from(products).where(inArray(products.id, prodIds)),
      tx
        .select()
        .from(productUnitConversions)
        .where(inArray(productUnitConversions.productId, prodIds)),
      tx
        .select()
        .from(purchaseItems)
        .where(eq(purchaseItems.purchaseId, po.id)),
    ]);

    const prodMap = new Map(prodRows.map((p) => [p.id, p]));
    const convMap = new Map(
      convRows.map((c) => [`${c.productId}:${c.fromUnitId}`, c])
    );

    const prepared = input.items.map((item) => {
      const prod = prodMap.get(item.productId);
      if (!prod) throw new ValidationError('Produk pembelian tidak ditemukan.');
      const qtyInput = new Decimal(item.qtyInput || 0);
      const unitCostInput = new Decimal(item.unitCostInputIdr || 0);
      if (qtyInput.lte(0)) {
        throw new ValidationError(`Jumlah beli "${prod.name}" harus > 0.`);
      }
      if (unitCostInput.isNegative()) {
        throw new ValidationError(`Harga beli "${prod.name}" tidak valid.`);
      }

      const conv = convMap.get(`${prod.id}:${item.unitId}`);
      const mult =
        item.unitId === prod.baseUnitId
          ? new Decimal(1)
          : conv
            ? new Decimal(conv.toBaseMultiplier)
            : new Decimal(1);

      const qtyBase = qtyInput.times(mult).toDecimalPlaces(4);
      const lineTotal = qtyInput
        .times(unitCostInput)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      const unitCostBase = lineTotal.div(qtyBase).toDecimalPlaces(4);

      return {
        productId: prod.id,
        unitId: item.unitId,
        qtyInput,
        qtyBase,
        unitCostInput,
        unitCostBase,
        lineTotal,
      };
    });

    const now = new Date();

    // If purchase was already received into inventory, reverse old qty then apply new qty & WAC
    if (po.receiveStatus === 'received') {
      for (const oldItem of oldItems) {
        const locked = await tx.execute(
          sql`SELECT id, qty_on_hand_base, wac_cost_per_base_unit_idr
              FROM inventory
              WHERE branch_id = ${po.branchId} AND product_id = ${oldItem.productId}
              FOR UPDATE`
        );
        const invRow = locked.rows[0] as
          | {
              id: string;
              qty_on_hand_base: string;
              wac_cost_per_base_unit_idr: string;
            }
          | undefined;
        if (invRow) {
          const beforeQty = new Decimal(invRow.qty_on_hand_base);
          const rawAfter = beforeQty.minus(new Decimal(oldItem.qtyBase));
          const afterQty = rawAfter.lt(0) ? new Decimal(0) : rawAfter;
          await tx
            .update(inventory)
            .set({ qtyOnHandBase: afterQty.toFixed(4), updatedAt: now })
            .where(eq(inventory.id, invRow.id));

          await tx.insert(inventoryMovements).values({
            branchId: po.branchId,
            productId: oldItem.productId,
            inventoryId: invRow.id,
            movementType: 'owner_adjustment',
            qtyDeltaBase: afterQty.minus(beforeQty).toFixed(4),
            qtyBeforeBase: beforeQty.toFixed(4),
            qtyAfterBase: afterQty.toFixed(4),
            unitCostIdr: invRow.wac_cost_per_base_unit_idr,
            referenceType: 'purchase',
            referenceId: po.id,
            reason: `Revisi pembelian ${po.purchaseNumber} (balikkan item lama)`,
            actorUserId: input.actorUserId,
          });
        }
      }

      for (const newItem of prepared) {
        const locked = await tx.execute(
          sql`SELECT id, qty_on_hand_base, wac_cost_per_base_unit_idr
              FROM inventory
              WHERE branch_id = ${po.branchId} AND product_id = ${newItem.productId}
              FOR UPDATE`
        );
        const invRow = locked.rows[0] as
          | {
              id: string;
              qty_on_hand_base: string;
              wac_cost_per_base_unit_idr: string;
            }
          | undefined;
        let inventoryId: string;
        let beforeQty: Decimal;
        let afterQty: Decimal;
        let nextWac: Decimal;

        if (!invRow) {
          beforeQty = new Decimal(0);
          afterQty = newItem.qtyBase;
          nextWac = newItem.unitCostBase;
          const [createdInv] = await tx
            .insert(inventory)
            .values({
              branchId: po.branchId,
              productId: newItem.productId,
              qtyOnHandBase: afterQty.toFixed(4),
              wacCostPerBaseUnitIdr: nextWac.toFixed(4),
              lowStockThresholdBase: '5.0000',
            })
            .returning();
          inventoryId = createdInv.id;
        } else {
          inventoryId = invRow.id;
          beforeQty = new Decimal(invRow.qty_on_hand_base);
          const oldWac = new Decimal(invRow.wac_cost_per_base_unit_idr);
          afterQty = beforeQty.plus(newItem.qtyBase);
          nextWac = calculateWeightedAverageCost(
            beforeQty,
            oldWac,
            newItem.qtyBase,
            newItem.unitCostBase
          );
          await tx
            .update(inventory)
            .set({
              qtyOnHandBase: afterQty.toFixed(4),
              wacCostPerBaseUnitIdr: nextWac.toFixed(4),
              updatedAt: now,
            })
            .where(eq(inventory.id, inventoryId));
        }

        await tx.insert(inventoryMovements).values({
          branchId: po.branchId,
          productId: newItem.productId,
          inventoryId,
          movementType: 'purchase_in',
          qtyDeltaBase: newItem.qtyBase.toFixed(4),
          qtyBeforeBase: beforeQty.toFixed(4),
          qtyAfterBase: afterQty.toFixed(4),
          unitCostIdr: newItem.unitCostBase.toFixed(4),
          referenceType: 'purchase',
          referenceId: po.id,
          reason: `Revisi pembelian ${po.purchaseNumber} (item baru)`,
          actorUserId: input.actorUserId,
        });
      }
    }

    await tx.delete(purchaseItems).where(eq(purchaseItems.purchaseId, po.id));
    await tx.insert(purchaseItems).values(
      prepared.map((l) => ({
        purchaseId: po.id,
        productId: l.productId,
        unitId: l.unitId,
        qtyInput: l.qtyInput.toFixed(4),
        qtyBase: l.qtyBase.toFixed(4),
        unitCostInputIdr: l.unitCostInput.toFixed(2),
        unitCostBaseIdr: l.unitCostBase.toFixed(4),
        lineTotalIdr: l.lineTotal.toFixed(2),
      }))
    );

    const total = prepared.reduce((acc, l) => acc.plus(l.lineTotal), new Decimal(0));
    await tx
      .update(purchases)
      .set({
        supplierId: input.supplierId,
        subtotalIdr: total.toFixed(2),
        totalIdr: total.toFixed(2),
        paymentMethod: input.paymentMethod,
        paymentStatus: input.paymentStatus,
        proofUrl:
          input.proofUrl !== undefined ? input.proofUrl.trim() : po.proofUrl,
        notes: input.notes !== undefined ? input.notes.trim() : po.notes,
        updatedAt: now,
      })
      .where(eq(purchases.id, po.id));

    await logAudit(
      {
        branchId: po.branchId,
        actorUserId: input.actorUserId,
        action: 'PURCHASE_UPDATED',
        entityType: 'purchase',
        entityId: po.id,
        afterJson: {
          purchaseNumber: po.purchaseNumber,
          totalIdr: total.toFixed(2),
          itemCount: prepared.length,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );
  });

  return { id: input.purchaseId };
}

export async function deletePurchases(input: {
  purchaseIds: string[];
  actorUserId: string | null;
  ipAddress: string;
}): Promise<{ deletedCount: number }> {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const uniqueIds = Array.from(new Set(input.purchaseIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    throw new ValidationError('Pilih minimal 1 riwayat pembelian untuk dihapus.');
  }

  let deletedCount = 0;
  await db.transaction(async (tx) => {
    const poRows = await tx
      .select()
      .from(purchases)
      .where(inArray(purchases.id, uniqueIds));
    const now = new Date();

    for (const po of poRows) {
      if (po.receiveStatus === 'received') {
        const items = await tx
          .select()
          .from(purchaseItems)
          .where(eq(purchaseItems.purchaseId, po.id));
        for (const item of items) {
          const locked = await tx.execute(
            sql`SELECT id, qty_on_hand_base, wac_cost_per_base_unit_idr
                FROM inventory
                WHERE branch_id = ${po.branchId} AND product_id = ${item.productId}
                FOR UPDATE`
          );
          const invRow = locked.rows[0] as
            | {
                id: string;
                qty_on_hand_base: string;
                wac_cost_per_base_unit_idr: string;
              }
            | undefined;
          if (invRow) {
            const beforeQty = new Decimal(invRow.qty_on_hand_base);
            const rawAfter = beforeQty.minus(new Decimal(item.qtyBase));
            const afterQty = rawAfter.lt(0) ? new Decimal(0) : rawAfter;
            await tx
              .update(inventory)
              .set({ qtyOnHandBase: afterQty.toFixed(4), updatedAt: now })
              .where(eq(inventory.id, invRow.id));

            await tx.insert(inventoryMovements).values({
              branchId: po.branchId,
              productId: item.productId,
              inventoryId: invRow.id,
              movementType: 'owner_adjustment',
              qtyDeltaBase: afterQty.minus(beforeQty).toFixed(4),
              qtyBeforeBase: beforeQty.toFixed(4),
              qtyAfterBase: afterQty.toFixed(4),
              unitCostIdr: invRow.wac_cost_per_base_unit_idr,
              referenceType: 'purchase',
              referenceId: po.id,
              reason: `Hapus riwayat pembelian ${po.purchaseNumber}`,
              actorUserId: input.actorUserId,
            });
          }
        }
      }

      await tx.delete(purchases).where(eq(purchases.id, po.id));
      deletedCount++;
    }

    await logAudit(
      {
        actorUserId: input.actorUserId,
        action: 'PURCHASES_BULK_DELETED',
        entityType: 'purchase',
        afterJson: { deletedIds: poRows.map((p) => p.id) },
        ipAddress: input.ipAddress,
      },
      tx
    );
  });

  return { deletedCount };
}

// ============================================================================
// EXPENSES
// ============================================================================

export async function listExpensesForOwner() {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const [cats, rows] = await Promise.all([
    db
      .select()
      .from(expenseCategories)
      .where(eq(expenseCategories.isActive, true))
      .orderBy(asc(expenseCategories.name)),
    db
      .select({
        id: expenses.id,
        branchName: branches.name,
        categoryName: expenseCategories.name,
        amountIdr: expenses.amountIdr,
        expenseDate: expenses.expenseDate,
        paymentMethod: expenses.paymentMethod,
        notes: expenses.notes,
        proofUrl: expenses.proofUrl,
      })
      .from(expenses)
      .innerJoin(branches, eq(expenses.branchId, branches.id))
      .innerJoin(
        expenseCategories,
        eq(expenses.categoryId, expenseCategories.id)
      )
      .orderBy(desc(expenses.expenseDate))
      .limit(80),
  ]);

  return {
    categories: cats.map((c) => ({ id: c.id, name: c.name })),
    expenses: rows.map((r) => ({
      ...r,
      expenseDate: r.expenseDate.toISOString(),
    })),
  };
}

export async function createExpense(input: {
  branchId?: string | null;
  categoryId: string;
  amountIdr: string;
  paymentMethod: 'cash' | 'bank_transfer' | 'qris';
  notes: string;
  proofUrl?: string;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const branchId = await resolveBranchId(input.branchId);
  const amt = new Decimal(input.amountIdr || 0);
  if (amt.lte(0)) {
    throw new ValidationError('Nominal pengeluaran harus lebih dari 0.');
  }

  const [created] = await db
    .insert(expenses)
    .values({
      branchId,
      categoryId: input.categoryId,
      amountIdr: amt.toFixed(2),
      paymentMethod: input.paymentMethod,
      notes: input.notes.trim(),
      proofUrl: (input.proofUrl || '').trim(),
      createdBy: input.actorUserId,
    })
    .returning();

  await logAudit({
    branchId,
    actorUserId: input.actorUserId,
    action: 'EXPENSE_CREATED',
    entityType: 'expense',
    entityId: created.id,
    afterJson: {
      amountIdr: created.amountIdr,
      paymentMethod: created.paymentMethod,
      notes: created.notes,
    },
    ipAddress: input.ipAddress,
  });

  return created;
}
