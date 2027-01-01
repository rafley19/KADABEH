import { and, desc, eq, ilike, inArray, sql } from 'drizzle-orm';
import Decimal from 'decimal.js';
import {
  branches,
  employeeProfiles,
  inventory,
  inventoryMovements,
  orderItems,
  orders,
  paymentAdjustments,
  payments,
  productCategories,
  productPrices,
  products,
  productUnitConversions,
  productUnits,
  transactionIssueReports,
  transactionRevisions,
} from '@drizzle/schema';
import type { ActiveAuthContext } from '@/lib/auth/session';
import { getDb } from '@/lib/db';
import { ensureDatabaseBootstrapped } from '@/lib/db/bootstrap';
import { computeOrderLinePricing } from '@/lib/money';
import { isWithin24Hours } from '@/lib/permissions/rbac';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '@/lib/utils/errors';
import { logAudit } from './audit.service';
import { getRetailMarkupPercent } from './management.service';
import { getReceiptData, type ReceiptSnapshotData } from './order.service';

export interface RevisionItemInput {
  productId: string;
  unitId: string;
  qtyInput: string;
}

export function buildRevisionOrderNumber(
  rootOrderNumber: string,
  nextRevisionSeq: number
): string {
  return nextRevisionSeq === 1
    ? `${rootOrderNumber}-S`
    : `${rootOrderNumber}-S${nextRevisionSeq}`;
}

export async function reportAndReviseOrder(
  session: ActiveAuthContext,
  input: {
    sourceOrderId: string;
    reasonCategory: string;
    description: string;
    items: RevisionItemInput[];
    paymentMethod: 'cash' | 'bank_transfer' | 'qris';
    adjustmentPaymentMethod?: 'cash' | 'bank_transfer' | 'qris';
    notes?: string;
    ipAddress: string;
  }
): Promise<{
  receipt: ReceiptSnapshotData;
  revisionNumber: number;
  paymentDeltaIdr: string;
  adjustmentType: 'refund' | 'additional_payment' | 'no_change';
}> {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  if (!input.items || input.items.length === 0) {
    throw new ValidationError('Transaksi revisi minimal berisi 1 produk.');
  }
  if (!input.reasonCategory.trim()) {
    throw new ValidationError('Kategori alasan revisi wajib dipilih.');
  }

  const outcome = await db.transaction(async (tx) => {
    // 1. Lock source order
    const [sourceOrder] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, input.sourceOrderId))
      .limit(1);

    if (!sourceOrder) {
      throw new NotFoundError('Transaksi sumber tidak ditemukan.');
    }

    // Branch isolation for non-owner_full
    if (
      session.sessionKind !== 'owner_full' &&
      session.branchId !== sourceOrder.branchId
    ) {
      throw new ForbiddenError('Anda tidak dapat merevisi transaksi cabang lain.');
    }

    if (!sourceOrder.isFinalActive || sourceOrder.orderStatus !== 'completed') {
      throw new ConflictError(
        'NOT_FINAL_ACTIVE',
        'Hanya transaksi aktif terakhir yang dapat direvisi.'
      );
    }

    // 2. Enforce confirmed 24-hour lock for cashiers (employees & owner_cashier)
    const rootOrderId = sourceOrder.rootOrderId ?? sourceOrder.id;
    const [rootOrder] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, rootOrderId))
      .limit(1);

    const anchorTime = rootOrder?.createdAt ?? sourceOrder.createdAt;
    if (session.sessionKind !== 'owner_full' && !isWithin24Hours(anchorTime)) {
      throw new ForbiddenError(
        'Transaksi sudah melewati batas 24 jam. Perubahan hanya dapat dilakukan oleh Owner.'
      );
    }

    const [branch] = await tx
      .select()
      .from(branches)
      .where(eq(branches.id, sourceOrder.branchId))
      .limit(1);
    if (!branch) {
      throw new NotFoundError('Cabang transaksi tidak ditemukan.');
    }

    // 3. Load previous order items to compute EXACT stock delta (never double deduct!)
    const prevItems = await tx
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, sourceOrder.id));

    const prevDemandByProduct = new Map<string, Decimal>();
    for (const pi of prevItems) {
      const cur = prevDemandByProduct.get(pi.productId) ?? new Decimal(0);
      prevDemandByProduct.set(pi.productId, cur.plus(new Decimal(pi.qtyBase)));
    }

    const allInvolvedProductIds = Array.from(
      new Set([
        ...prevItems.map((i) => i.productId),
        ...input.items.map((i) => i.productId),
      ])
    ).sort();

    const [prodRows, catRows, unitRows, convRows, priceRows] = await Promise.all([
      tx
        .select()
        .from(products)
        .where(inArray(products.id, allInvolvedProductIds)),
      tx.select().from(productCategories),
      tx.select().from(productUnits),
      tx
        .select()
        .from(productUnitConversions)
        .where(inArray(productUnitConversions.productId, allInvolvedProductIds)),
      tx
        .select()
        .from(productPrices)
        .where(
          and(
            inArray(productPrices.productId, allInvolvedProductIds),
            eq(productPrices.isActive, true)
          )
        )
        .orderBy(desc(productPrices.effectiveFrom)),
    ]);

    const prodMap = new Map(prodRows.map((p) => [p.id, p]));
    const catMap = new Map(catRows.map((c) => [c.id, c.name]));
    const unitMap = new Map(unitRows.map((u) => [u.id, u]));
    const convMap = new Map(
      convRows.map((c) => [`${c.productId}:${c.fromUnitId}`, c])
    );

    const priceMap = new Map<string, string>();
    for (const p of priceRows) {
      if (p.branchId && p.branchId !== branch.id) continue;
      const key = `${p.productId}:${p.unitId}`;
      if (!priceMap.has(key) || p.branchId === branch.id) {
        priceMap.set(key, p.salePriceIdr);
      }
    }

    // Lock all involved inventory rows in deterministic productId order
    const invMap = new Map<
      string,
      { id: string; qtyOnHand: Decimal; wacCost: Decimal }
    >();
    for (const productId of allInvolvedProductIds) {
      const locked = await tx.execute(
        sql`SELECT id, qty_on_hand_base, wac_cost_per_base_unit_idr
            FROM inventory
            WHERE branch_id = ${branch.id} AND product_id = ${productId}
            FOR UPDATE`
      );
      const row = locked.rows[0] as
        | {
            id: string;
            qty_on_hand_base: string;
            wac_cost_per_base_unit_idr: string;
          }
        | undefined;
      if (row) {
        invMap.set(productId, {
          id: row.id,
          qtyOnHand: new Decimal(row.qty_on_hand_base),
          wacCost: new Decimal(row.wac_cost_per_base_unit_idr),
        });
      }
    }

    // Prepare new revised order items & new stock demand
    const retailMarkupPercent = await getRetailMarkupPercent();
    const newDemandByProduct = new Map<string, Decimal>();
    const preparedNewLines: Array<{
      productId: string;
      unitId: string;
      productNameSnapshot: string;
      skuSnapshot: string;
      unitCodeSnapshot: string;
      qtyInput: Decimal;
      qtyBase: Decimal;
      unitPrice: Decimal;
      wacCost: Decimal;
      lineSubtotal: Decimal;
      lineCogs: Decimal;
    }> = [];

    for (const item of input.items) {
      const prod = prodMap.get(item.productId);
      if (!prod) {
        throw new ValidationError('Produk revisi tidak ditemukan.');
      }
      const unit = unitMap.get(item.unitId);
      if (!unit) {
        throw new ValidationError(`Satuan produk "${prod.name}" tidak valid.`);
      }
      const qtyInput = new Decimal(item.qtyInput || 0);
      if (qtyInput.lte(0)) {
        throw new ValidationError(`Jumlah "${prod.name}" harus lebih dari 0.`);
      }
      if (!unit.allowDecimal && !qtyInput.isInteger()) {
        throw new ValidationError(
          `Satuan ${unit.code} pada "${prod.name}" tidak menerima angka desimal.`
        );
      }

      const conv = convMap.get(`${prod.id}:${unit.id}`);
      const mult =
        unit.id === prod.baseUnitId
          ? new Decimal(1)
          : conv
            ? new Decimal(conv.toBaseMultiplier)
            : null;
      if (!mult || mult.lte(0)) {
        throw new ValidationError(
          `Konversi satuan ${unit.code} belum diatur untuk "${prod.name}".`
        );
      }

      const explicitPrice = priceMap.get(`${prod.id}:${unit.id}`);
      const basePrice = priceMap.get(`${prod.id}:${prod.baseUnitId}`);
      const rawUnitPrice = explicitPrice
        ? new Decimal(explicitPrice)
        : basePrice
          ? new Decimal(basePrice).times(mult)
          : new Decimal(0);

      const { lineSubtotal, effectiveUnitPrice } = computeOrderLinePricing({
        qtyInput,
        unitPriceIdr: rawUnitPrice,
        unitCode: unit.code,
        isDefaultSaleUnit:
          unit.id === prod.baseUnitId || Boolean(conv?.isDefaultSaleUnit),
        markupPercent: retailMarkupPercent,
        categoryName: catMap.get(prod.categoryId),
        productName: prod.name,
      });

      const qtyBase = qtyInput.times(mult).toDecimalPlaces(4);
      const invState = invMap.get(prod.id);
      const wacCost = invState?.wacCost ?? new Decimal(0);
      const lineCogs = qtyBase
        .times(wacCost)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

      preparedNewLines.push({
        productId: prod.id,
        unitId: unit.id,
        productNameSnapshot: prod.name,
        skuSnapshot: prod.sku,
        unitCodeSnapshot: unit.code,
        qtyInput,
        qtyBase,
        unitPrice: effectiveUnitPrice,
        wacCost,
        lineSubtotal,
        lineCogs,
      });

      const cur = newDemandByProduct.get(prod.id) ?? new Decimal(0);
      newDemandByProduct.set(prod.id, cur.plus(qtyBase));
    }

    // Compute exact stock delta per product:
    // stockDelta = prevDemand - newDemand (positive => return to stock, negative => deduct extra)
    const stockDeltaSummary: Array<{
      productId: string;
      productName: string;
      prevQtyBase: string;
      newQtyBase: string;
      stockDeltaBase: string;
    }> = [];

    for (const productId of allInvolvedProductIds) {
      const prevQty = prevDemandByProduct.get(productId) ?? new Decimal(0);
      const newQty = newDemandByProduct.get(productId) ?? new Decimal(0);
      const stockDelta = prevQty.minus(newQty); // + means stock increases, - means stock decreases

      if (!stockDelta.isZero()) {
        const invState = invMap.get(productId);
        if (!invState) {
          throw new ConflictError(
            'INVENTORY_MISSING',
            'Data stok produk tidak ditemukan untuk penyesuaian delta revisi.'
          );
        }
        const projected = invState.qtyOnHand.plus(stockDelta);
        if (projected.isNegative() && !branch.allowNegativeStock) {
          const pName = prodMap.get(productId)?.name ?? 'Produk';
          throw new ConflictError(
            'INSUFFICIENT_STOCK',
            `Stok "${pName}" tidak mencukupi untuk penambahan jumlah pada revisi.`
          );
        }
        stockDeltaSummary.push({
          productId,
          productName: prodMap.get(productId)?.name ?? productId,
          prevQtyBase: prevQty.toFixed(4),
          newQtyBase: newQty.toFixed(4),
          stockDeltaBase: stockDelta.toFixed(4),
        });
      }
    }

    const newSubtotal = preparedNewLines.reduce(
      (acc, l) => acc.plus(l.lineSubtotal),
      new Decimal(0)
    );
    const newTotalCogs = preparedNewLines.reduce(
      (acc, l) => acc.plus(l.lineCogs),
      new Decimal(0)
    );

    // Carry over discount snapshot proportionally or fixed capped at new subtotal
    let newDiscountAmount = new Decimal(0);
    if (sourceOrder.discountId && sourceOrder.discountTypeSnapshot) {
      if (sourceOrder.discountTypeSnapshot === 'percentage') {
        newDiscountAmount = newSubtotal
          .times(new Decimal(sourceOrder.discountValueSnapshot))
          .div(100)
          .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      } else {
        newDiscountAmount = new Decimal(sourceOrder.discountValueSnapshot);
      }
      if (newDiscountAmount.gt(newSubtotal)) {
        newDiscountAmount = newSubtotal;
      }
    }

    const newTotal = newSubtotal
      .minus(newDiscountAmount)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const prevTotal = new Decimal(sourceOrder.totalIdr);
    const paymentDelta = newTotal
      .minus(prevTotal)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

    const adjustmentType: 'refund' | 'additional_payment' | 'no_change' =
      paymentDelta.lt(0)
        ? 'refund'
        : paymentDelta.gt(0)
          ? 'additional_payment'
          : 'no_change';

    const nextRevisionSeq = sourceOrder.revisionSequence + 1;
    const baseNumber = (rootOrder?.orderNumber ?? sourceOrder.orderNumber).replace(
      /-S\d*$/,
      ''
    );
    const revisedOrderNumber = buildRevisionOrderNumber(
      baseNumber,
      nextRevisionSeq
    );
    const now = new Date();

    // 4. Mark previous order superseded + isFinalActive = false (prevents double counting!)
    await tx
      .update(orders)
      .set({
        orderStatus: 'superseded',
        isFinalActive: false,
        updatedAt: now,
      })
      .where(eq(orders.id, sourceOrder.id));

    // 5. Create issue report
    const [issueReport] = await tx
      .insert(transactionIssueReports)
      .values({
        orderId: sourceOrder.id,
        rootOrderId,
        branchId: branch.id,
        reasonCategory: input.reasonCategory.trim(),
        description: input.description.trim(),
        status:
          session.sessionKind === 'owner_full' ? 'resolved_by_owner' : 'revised',
        reportedByPicId: session.picEmployeeId ?? sourceOrder.picEmployeeId,
        reportedByUserId: session.authenticatorUserId,
      })
      .returning();

    // 6. Insert revised order as the NEW single final active transaction
    const [revisedOrder] = await tx
      .insert(orders)
      .values({
        orderNumber: revisedOrderNumber,
        rootOrderId,
        parentOrderId: sourceOrder.id,
        revisionSequence: nextRevisionSeq,
        isFinalActive: true,
        idempotencyKey: `rev-${sourceOrder.id}-${nextRevisionSeq}-${Date.now()}`,
        branchId: branch.id,
        cashierSessionId:
          session.cashierSessionId ?? sourceOrder.cashierSessionId,
        picEmployeeId: session.picEmployeeId ?? sourceOrder.picEmployeeId,
        authenticatorUserId: session.authenticatorUserId,
        orderStatus: 'completed',
        paymentStatus:
          input.paymentMethod === 'bank_transfer'
            ? 'waiting_verification'
            : 'paid',
        subtotalIdr: newSubtotal.toFixed(2),
        discountId: sourceOrder.discountId,
        discountCodeSnapshot: sourceOrder.discountCodeSnapshot,
        discountTypeSnapshot: sourceOrder.discountTypeSnapshot,
        discountValueSnapshot: sourceOrder.discountValueSnapshot,
        discountAmountIdr: newDiscountAmount.toFixed(2),
        totalIdr: newTotal.toFixed(2),
        totalCogsIdr: newTotalCogs.toFixed(2),
        notes: (input.notes || input.description || '').trim(),
        completedAt: now,
      })
      .returning();

    await tx.insert(orderItems).values(
      preparedNewLines.map((l) => ({
        orderId: revisedOrder.id,
        productId: l.productId,
        unitId: l.unitId,
        productNameSnapshot: l.productNameSnapshot,
        skuSnapshot: l.skuSnapshot,
        unitCodeSnapshot: l.unitCodeSnapshot,
        qtyInput: l.qtyInput.toFixed(4),
        qtyBase: l.qtyBase.toFixed(4),
        unitPriceSnapshotIdr: l.unitPrice.toFixed(2),
        unitCostWacSnapshotIdr: l.wacCost.toFixed(4),
        lineSubtotalIdr: l.lineSubtotal.toFixed(2),
        lineCogsIdr: l.lineCogs.toFixed(2),
      }))
    );

    // 7. Apply ONLY delta stock movements
    for (const d of stockDeltaSummary) {
      const invState = invMap.get(d.productId)!;
      const deltaDec = new Decimal(d.stockDeltaBase);
      const beforeQty = invState.qtyOnHand;
      const afterQty = beforeQty.plus(deltaDec);

      await tx
        .update(inventory)
        .set({ qtyOnHandBase: afterQty.toFixed(4), updatedAt: now })
        .where(eq(inventory.id, invState.id));

      await tx.insert(inventoryMovements).values({
        branchId: branch.id,
        productId: d.productId,
        inventoryId: invState.id,
        movementType: 'revision_delta',
        qtyDeltaBase: deltaDec.toFixed(4),
        qtyBeforeBase: beforeQty.toFixed(4),
        qtyAfterBase: afterQty.toFixed(4),
        unitCostIdr: invState.wacCost.toFixed(4),
        referenceType: 'order_revision',
        referenceId: revisedOrder.id,
        reason: `Delta stok revisi #${sourceOrder.orderNumber} → #${revisedOrderNumber}`,
        actorUserId: session.authenticatorUserId,
        picEmployeeId: session.picEmployeeId ?? sourceOrder.picEmployeeId,
      });
    }

    // 8. Record revised order payment snapshot + payment adjustment (refund/additional)
    await tx.insert(payments).values({
      orderId: revisedOrder.id,
      branchId: branch.id,
      paymentMethod: input.paymentMethod,
      amountDueIdr: newTotal.toFixed(2),
      amountReceivedIdr: newTotal.toFixed(2),
      changeIdr: '0.00',
      paymentStatus:
        input.paymentMethod === 'bank_transfer'
          ? 'waiting_verification'
          : 'paid',
      notes: `Revisi dari #${sourceOrder.orderNumber}`,
    });

    await tx.insert(paymentAdjustments).values({
      rootOrderId,
      sourceOrderId: sourceOrder.id,
      revisedOrderId: revisedOrder.id,
      adjustmentType,
      paymentMethod: input.adjustmentPaymentMethod ?? input.paymentMethod,
      deltaAmountIdr: paymentDelta.toFixed(2),
      status: adjustmentType === 'no_change' ? 'settled' : 'pending',
      reason: `${input.reasonCategory}: ${input.description}`.trim(),
      settledByUserId:
        adjustmentType === 'no_change' ? session.authenticatorUserId : null,
      settledAt: adjustmentType === 'no_change' ? now : null,
      createdByUserId: session.authenticatorUserId,
    });

    // 9. Link revision chain
    await tx.insert(transactionRevisions).values({
      issueReportId: issueReport.id,
      rootOrderId,
      previousOrderId: sourceOrder.id,
      revisedOrderId: revisedOrder.id,
      revisionNumber: nextRevisionSeq,
      stockDeltaSummaryJson: stockDeltaSummary,
      paymentDeltaIdr: paymentDelta.toFixed(2),
      createdByPicId: session.picEmployeeId ?? sourceOrder.picEmployeeId,
      createdByUserId: session.authenticatorUserId,
      reason: `${input.reasonCategory}: ${input.description}`.trim(),
    });

    await logAudit(
      {
        branchId: branch.id,
        actorUserId: session.authenticatorUserId,
        picEmployeeId: session.picEmployeeId ?? sourceOrder.picEmployeeId,
        action: 'ORDER_REVISED',
        entityType: 'order',
        entityId: revisedOrder.id,
        beforeJson: {
          orderNumber: sourceOrder.orderNumber,
          totalIdr: sourceOrder.totalIdr,
        },
        afterJson: {
          orderNumber: revisedOrderNumber,
          totalIdr: newTotal.toFixed(2),
          paymentDeltaIdr: paymentDelta.toFixed(2),
          adjustmentType,
        },
        reason: input.description || input.reasonCategory,
        ipAddress: input.ipAddress,
      },
      tx
    );

    return {
      revisedOrderId: revisedOrder.id,
      revisionNumber: nextRevisionSeq,
      paymentDeltaIdr: paymentDelta.toFixed(2),
      adjustmentType,
    };
  });

  const receipt = await getReceiptData(outcome.revisedOrderId, session);
  return {
    receipt,
    revisionNumber: outcome.revisionNumber,
    paymentDeltaIdr: outcome.paymentDeltaIdr,
    adjustmentType: outcome.adjustmentType,
  };
}

export async function listIssueReportsAndAdjustmentsForOwner(options?: {
  orderQuery?: string;
  branchId?: string | null;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const cleanQuery = (options?.orderQuery ?? '').trim().replace(/^#+/, '');
  const branchId = options?.branchId || null;

  const activeOrderConditions = [
    eq(orders.isFinalActive, true),
    eq(orders.orderStatus, 'completed'),
  ];
  if (branchId) {
    activeOrderConditions.push(eq(orders.branchId, branchId));
  }
  if (cleanQuery) {
    activeOrderConditions.push(ilike(orders.orderNumber, `%${cleanQuery}%`));
  }

  const reportsBase = db
    .select({
      id: transactionIssueReports.id,
      orderId: transactionIssueReports.orderId,
      rootOrderId: transactionIssueReports.rootOrderId,
      branchName: branches.name,
      orderNumber: orders.orderNumber,
      reasonCategory: transactionIssueReports.reasonCategory,
      description: transactionIssueReports.description,
      status: transactionIssueReports.status,
      reporterPicName: employeeProfiles.displayName,
      createdAt: transactionIssueReports.createdAt,
    })
    .from(transactionIssueReports)
    .innerJoin(branches, eq(transactionIssueReports.branchId, branches.id))
    .innerJoin(orders, eq(transactionIssueReports.orderId, orders.id))
    .leftJoin(
      employeeProfiles,
      eq(transactionIssueReports.reportedByPicId, employeeProfiles.id)
    );

  const adjustmentsBase = db
    .select({
      id: paymentAdjustments.id,
      sourceOrderId: paymentAdjustments.sourceOrderId,
      revisedOrderId: paymentAdjustments.revisedOrderId,
      adjustmentType: paymentAdjustments.adjustmentType,
      paymentMethod: paymentAdjustments.paymentMethod,
      deltaAmountIdr: paymentAdjustments.deltaAmountIdr,
      status: paymentAdjustments.status,
      reason: paymentAdjustments.reason,
      settledAt: paymentAdjustments.settledAt,
      createdAt: paymentAdjustments.createdAt,
    })
    .from(paymentAdjustments)
    .innerJoin(orders, eq(paymentAdjustments.rootOrderId, orders.id));

  const [reports, adjustments, activeOrders] = await Promise.all([
    (branchId
      ? reportsBase.where(eq(transactionIssueReports.branchId, branchId))
      : reportsBase
    )
      .orderBy(desc(transactionIssueReports.createdAt))
      .limit(60),
    (branchId
      ? adjustmentsBase.where(eq(orders.branchId, branchId))
      : adjustmentsBase
    )
      .orderBy(desc(paymentAdjustments.createdAt))
      .limit(60),
    db
      .select({
        id: orders.id,
        orderNumber: orders.orderNumber,
        totalIdr: orders.totalIdr,
        branchName: branches.name,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .innerJoin(branches, eq(orders.branchId, branches.id))
      .where(and(...activeOrderConditions))
      .orderBy(desc(orders.createdAt))
      .limit(50),
  ]);

  const relatedOrderIds = Array.from(
    new Set(
      adjustments.flatMap((a) => [a.sourceOrderId, a.revisedOrderId])
    )
  );
  const orderNums =
    relatedOrderIds.length > 0
      ? await db
          .select({ id: orders.id, orderNumber: orders.orderNumber })
          .from(orders)
          .where(inArray(orders.id, relatedOrderIds))
      : [];
  const numMap = new Map(orderNums.map((o) => [o.id, o.orderNumber]));

  return {
    reports: reports.map((r) => ({
      ...r,
      createdAt: r.createdAt.toISOString(),
    })),
    adjustments: adjustments.map((a) => ({
      ...a,
      sourceOrderNumber: numMap.get(a.sourceOrderId) ?? '-',
      revisedOrderNumber: numMap.get(a.revisedOrderId) ?? '-',
      settledAt: a.settledAt ? a.settledAt.toISOString() : null,
      createdAt: a.createdAt.toISOString(),
    })),
    revisableOrders: activeOrders.map((o) => ({
      ...o,
      createdAt: o.createdAt.toISOString(),
    })),
  };
}

export async function settlePaymentAdjustment(input: {
  adjustmentId: string;
  ownerUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const [adj] = await db
    .select()
    .from(paymentAdjustments)
    .where(eq(paymentAdjustments.id, input.adjustmentId))
    .limit(1);

  if (!adj) {
    throw new NotFoundError('Data penyesuaian pembayaran tidak ditemukan.');
  }

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(paymentAdjustments)
      .set({
        status: 'settled',
        settledByUserId: input.ownerUserId,
        settledAt: now,
      })
      .where(eq(paymentAdjustments.id, adj.id));

    await logAudit(
      {
        actorUserId: input.ownerUserId,
        action: 'PAYMENT_ADJUSTMENT_SETTLED',
        entityType: 'payment_adjustment',
        entityId: adj.id,
        afterJson: {
          adjustmentType: adj.adjustmentType,
          deltaAmountIdr: adj.deltaAmountIdr,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );
  });

  return { id: adj.id, status: 'settled' };
}
