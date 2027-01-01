import { and, asc, desc, eq, gt, gte, inArray, or, sql } from 'drizzle-orm';
import Decimal from 'decimal.js';
import {
  branches,
  cashClosings,
  cashierSessionMembers,
  cashierSessions,
  discounts,
  discountUsages,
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
  receiptSettings,
  transactionIssueReports,
  transactionRevisions,
  users,
} from '@drizzle/schema';
import type { ActiveAuthContext } from '@/lib/auth/session';
import { getDb } from '@/lib/db';
import { ensureDatabaseBootstrapped } from '@/lib/db/bootstrap';
import { computeOrderLinePricing } from '@/lib/money';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '@/lib/utils/errors';
import { logAudit } from './audit.service';
import { getRetailMarkupPercent } from './management.service';

export interface CreateOrderItemInput {
  productId: string;
  unitId: string;
  qtyInput: string;
  discountCode?: string;
}

export interface CreatePosOrderInput {
  idempotencyKey: string;
  branchId?: string | null;
  items: CreateOrderItemInput[];
  paymentMethod: 'cash' | 'bank_transfer' | 'qris';
  amountReceivedIdr?: string;
  proofUrl?: string;
  discountCode?: string;
  notes?: string;
  ipAddress: string;
}

export interface ReceiptSnapshotData {
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  paymentStatus: string;
  createdAt: string;
  completedAt: string | null;
  branchName: string;
  branchAddress: string;
  branchPhone: string;
  picName: string;
  sessionNumber: string;
  store: {
    businessName: string;
    logoUrl: string;
    showLogo: boolean;
    address: string;
    phone: string;
    footerMessage: string;
    paperWidthMm: '58' | '80';
  };
  items: Array<{
    id: string;
    productName: string;
    sku: string;
    unitCode: string;
    qtyInput: string;
    unitPriceIdr: string;
    lineSubtotalIdr: string;
    discountCode?: string;
    discountAmountIdr?: string;
  }>;
  subtotalIdr: string;
  discountCode: string;
  discountAmountIdr: string;
  totalIdr: string;
  payment: {
    method: 'cash' | 'bank_transfer' | 'qris';
    amountDueIdr: string;
    amountReceivedIdr: string;
    changeIdr: string;
    status: string;
    proofUrl: string;
  };
  notes: string;
}

function getJakartaStartOfTodayUtc(): Date {
  const now = new Date();
  const dateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  // Asia/Jakarta is UTC+07:00 without DST
  return new Date(`${dateStr}T00:00:00+07:00`);
}

async function ensureOperationalSessionForOrder(
  session: ActiveAuthContext,
  requestedBranchId?: string | null
): Promise<{
  branchId: string;
  cashierSessionId: string;
  picEmployeeId: string;
  authenticatorUserId: string | null;
}> {
  if (
    session.sessionKind === 'owner_cashier' ||
    session.sessionKind === 'employee_cashier'
  ) {
    if (!session.branchId || !session.cashierSessionId || !session.picEmployeeId) {
      throw new ForbiddenError('Sesi kasir aktif tidak ditemukan.');
    }
    return {
      branchId: session.branchId,
      cashierSessionId: session.cashierSessionId,
      picEmployeeId: session.picEmployeeId,
      authenticatorUserId: session.authenticatorUserId,
    };
  }

  // Owner full direct POS: locate or auto-open an owner direct session on target branch
  const db = getDb();
  let targetBranchId = requestedBranchId || session.branchId;
  if (!targetBranchId) {
    const [b] = await db
      .select({ id: branches.id })
      .from(branches)
      .where(eq(branches.isActive, true))
      .orderBy(asc(branches.createdAt))
      .limit(1);
    if (!b) throw new NotFoundError('Cabang aktif tidak ditemukan.');
    targetBranchId = b.id;
  }

  // Owner full direct POS: ALWAYS use the logged-in Owner's own PIC profile across all branches
  let ownerPic: (typeof employeeProfiles.$inferSelect) | undefined;

  if (session.authenticatorUserId) {
    const [existingOwnerPic] = await db
      .select()
      .from(employeeProfiles)
      .where(eq(employeeProfiles.userId, session.authenticatorUserId))
      .orderBy(asc(employeeProfiles.createdAt))
      .limit(1);

    if (existingOwnerPic) {
      if (!existingOwnerPic.isActive || existingOwnerPic.archivedAt) {
        const [reactivated] = await db
          .update(employeeProfiles)
          .set({ isActive: true, archivedAt: null, updatedAt: new Date() })
          .where(eq(employeeProfiles.id, existingOwnerPic.id))
          .returning();
        ownerPic = reactivated ?? existingOwnerPic;
      } else {
        ownerPic = existingOwnerPic;
      }
    } else {
      const [ownerUser] = await db
        .select({ fullName: users.fullName })
        .from(users)
        .where(eq(users.id, session.authenticatorUserId))
        .limit(1);
      const displayName = `${ownerUser?.fullName || session.authenticatorName || 'Owner'} (Owner)`;
      const [createdOwnerPic] = await db
        .insert(employeeProfiles)
        .values({
          userId: session.authenticatorUserId,
          branchId: targetBranchId,
          displayName,
          phone: '',
          notes: 'Akses Default Owner (Semua Cabang)',
          isActive: true,
        })
        .onConflictDoNothing()
        .returning();

      if (createdOwnerPic) {
        ownerPic = createdOwnerPic;
      } else {
        const [retryOwnerPic] = await db
          .select()
          .from(employeeProfiles)
          .where(eq(employeeProfiles.userId, session.authenticatorUserId))
          .limit(1);
        ownerPic = retryOwnerPic;
      }
    }
  }

  if (!ownerPic) {
    const [anyOwnerPic] = await db
      .select({ profile: employeeProfiles })
      .from(employeeProfiles)
      .innerJoin(users, eq(employeeProfiles.userId, users.id))
      .where(and(eq(users.role, 'owner'), eq(users.isActive, true)))
      .orderBy(asc(employeeProfiles.createdAt))
      .limit(1);
    ownerPic = anyOwnerPic?.profile;
  }

  if (!ownerPic) {
    throw new ValidationError(
      'Profil PIC Owner tidak ditemukan untuk mencatat transaksi kasir.'
    );
  }

  // Reuse an existing open owner_direct session for this Owner on the target branch
  const [existingOpen] = await db
    .select()
    .from(cashierSessions)
    .where(
      session.authenticatorUserId
        ? and(
            eq(cashierSessions.branchId, targetBranchId),
            eq(cashierSessions.authMethod, 'owner_direct'),
            eq(cashierSessions.authenticatorUserId, session.authenticatorUserId),
            eq(cashierSessions.status, 'open')
          )
        : and(
            eq(cashierSessions.branchId, targetBranchId),
            eq(cashierSessions.authMethod, 'owner_direct'),
            eq(cashierSessions.status, 'open')
          )
    )
    .orderBy(desc(cashierSessions.startedAt))
    .limit(1);

  if (existingOpen) {
    // Ensure existing open owner_direct session strictly uses Owner's PIC (auto-heal legacy employee fallback)
    if (existingOpen.currentPicEmployeeId !== ownerPic.id) {
      await db
        .update(cashierSessions)
        .set({ currentPicEmployeeId: ownerPic.id, updatedAt: new Date() })
        .where(eq(cashierSessions.id, existingOpen.id));
    }
    return {
      branchId: targetBranchId,
      cashierSessionId: existingOpen.id,
      picEmployeeId: ownerPic.id,
      authenticatorUserId: session.authenticatorUserId,
    };
  }

  const [branchRow] = await db
    .select({ code: branches.code })
    .from(branches)
    .where(eq(branches.id, targetBranchId))
    .limit(1);

  const dateCode = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(new Date())
    .replace(/-/g, '');
  const sessionNumber = `SES-${branchRow?.code || 'CBG'}-${dateCode}-OWN${Math.floor(
    100 + Math.random() * 900
  )}`;

  const [createdSession] = await db
    .insert(cashierSessions)
    .values({
      sessionNumber,
      branchId: targetBranchId,
      authenticatorUserId: session.authenticatorUserId,
      authMethod: 'owner_direct',
      currentPicEmployeeId: ownerPic.id,
      openingCashIdr: '0.00',
      deviceInfo: 'Owner Direct POS',
      status: 'open',
    })
    .returning();

  await db.insert(cashierSessionMembers).values({
    cashierSessionId: createdSession.id,
    employeeId: ownerPic.id,
    assignedByUserId: session.authenticatorUserId,
    changeReason: 'Sesi otomatis Kasir Langsung Owner',
  });

  return {
    branchId: targetBranchId,
    cashierSessionId: createdSession.id,
    picEmployeeId: ownerPic.id,
    authenticatorUserId: session.authenticatorUserId,
  };
}

export async function createPosOrder(
  session: ActiveAuthContext,
  input: CreatePosOrderInput
): Promise<ReceiptSnapshotData> {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  if (!input.idempotencyKey || input.idempotencyKey.trim().length < 8) {
    throw new ValidationError('Kunci idempotensi transaksi tidak valid.');
  }

  if (!input.items || input.items.length === 0) {
    throw new ValidationError('Keranjang belanja masih kosong.');
  }

  // Idempotency fast-path: if already committed, return existing receipt safely
  const [existingByKey] = await db
    .select({ id: orders.id })
    .from(orders)
    .where(eq(orders.idempotencyKey, input.idempotencyKey.trim()))
    .limit(1);

  if (existingByKey) {
    return getReceiptData(existingByKey.id, session);
  }

  const opContext = await ensureOperationalSessionForOrder(
    session,
    input.branchId
  );

  const createdOrderId = await db.transaction(async (tx) => {
    // 1. Advisory lock for sequential order numbering per branch
    await tx.execute(sql`SELECT pg_advisory_xact_lock(904211)`);

    // Verify branch active
    const [branch] = await tx
      .select()
      .from(branches)
      .where(and(eq(branches.id, opContext.branchId), eq(branches.isActive, true)))
      .limit(1);
    if (!branch) {
      throw new NotFoundError('Cabang tidak ditemukan atau nonaktif.');
    }

    // Load products, units, conversions, active prices
    const uniqueProductIds = Array.from(
      new Set(input.items.map((i) => i.productId))
    ).sort();

    const [prodRows, catRows, unitRows, convRows, priceRows] = await Promise.all([
      tx
        .select()
        .from(products)
        .where(
          and(inArray(products.id, uniqueProductIds), eq(products.isActive, true))
        ),
      tx.select().from(productCategories),
      tx.select().from(productUnits),
      tx
        .select()
        .from(productUnitConversions)
        .where(inArray(productUnitConversions.productId, uniqueProductIds)),
      tx
        .select()
        .from(productPrices)
        .where(
          and(
            inArray(productPrices.productId, uniqueProductIds),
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

    // Lock inventory rows deterministically by productId to prevent deadlocks
    const invMap = new Map<
      string,
      { id: string; qtyOnHand: Decimal; wacCost: Decimal }
    >();
    for (const productId of uniqueProductIds) {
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
      if (!row) {
        const pName = prodMap.get(productId)?.name ?? productId;
        throw new ConflictError(
          'INVENTORY_MISSING',
          `Data stok untuk produk "${pName}" belum tersedia di cabang ini.`
        );
      }
      invMap.set(productId, {
        id: row.id,
        qtyOnHand: new Decimal(row.qty_on_hand_base),
        wacCost: new Decimal(row.wac_cost_per_base_unit_idr),
      });
    }

    // Validate items & compute exact line totals + base stock demand
    const preparedLines: Array<{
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
      requestedDiscountCode: string;
      discountId: string | null;
      discountCodeSnapshot: string;
      discountAmount: Decimal;
    }> = [];

    const retailMarkupPercent = await getRetailMarkupPercent();
    const totalDemandByProduct = new Map<string, Decimal>();

    for (const item of input.items) {
      const prod = prodMap.get(item.productId);
      if (!prod) {
        throw new ValidationError(
          'Salah satu produk di keranjang tidak aktif atau tidak ditemukan.'
        );
      }
      const unit = unitMap.get(item.unitId);
      if (!unit) {
        throw new ValidationError(`Satuan untuk produk "${prod.name}" tidak valid.`);
      }

      const qtyInput = new Decimal(item.qtyInput || 0);
      if (qtyInput.lte(0)) {
        throw new ValidationError(`Jumlah "${prod.name}" harus lebih dari 0.`);
      }
      if (!unit.allowDecimal && !qtyInput.isInteger()) {
        throw new ValidationError(
          `Satuan ${unit.code} untuk "${prod.name}" tidak menerima angka desimal.`
        );
      }

      const conv = convMap.get(`${prod.id}:${unit.id}`);
      const multiplier =
        unit.id === prod.baseUnitId
          ? new Decimal(1)
          : conv
            ? new Decimal(conv.toBaseMultiplier)
            : null;
      if (!multiplier || multiplier.lte(0)) {
        throw new ValidationError(
          `Konversi satuan ${unit.code} belum diatur untuk "${prod.name}".`
        );
      }

      const explicitUnitPrice = priceMap.get(`${prod.id}:${unit.id}`);
      const baseUnitPrice = priceMap.get(`${prod.id}:${prod.baseUnitId}`);
      const rawUnitPrice = explicitUnitPrice
        ? new Decimal(explicitUnitPrice)
        : baseUnitPrice
          ? new Decimal(baseUnitPrice).times(multiplier)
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

      const qtyBase = qtyInput.times(multiplier).toDecimalPlaces(4);

      const invState = invMap.get(prod.id)!;
      const lineCogs = qtyBase
        .times(invState.wacCost)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

      preparedLines.push({
        productId: prod.id,
        unitId: unit.id,
        productNameSnapshot: prod.name,
        skuSnapshot: prod.sku,
        unitCodeSnapshot: unit.code,
        qtyInput,
        qtyBase,
        unitPrice: effectiveUnitPrice,
        wacCost: invState.wacCost,
        lineSubtotal,
        lineCogs,
        requestedDiscountCode: (item.discountCode || '').trim().toUpperCase(),
        discountId: null as string | null,
        discountCodeSnapshot: '',
        discountAmount: new Decimal(0),
      });

      const prevDemand = totalDemandByProduct.get(prod.id) ?? new Decimal(0);
      totalDemandByProduct.set(prod.id, prevDemand.plus(qtyBase));
    }

    // Verify sufficient stock for every product before mutating anything
    for (const [productId, neededQty] of Array.from(
      totalDemandByProduct.entries()
    )) {
      const invState = invMap.get(productId)!;
      if (!branch.allowNegativeStock && invState.qtyOnHand.lt(neededQty)) {
        const prod = prodMap.get(productId);
        const baseUnit = prod ? unitMap.get(prod.baseUnitId) : null;
        throw new ConflictError(
          'INSUFFICIENT_STOCK',
          `Stok "${prod?.name ?? 'Produk'}" tidak cukup. Tersedia ${invState.qtyOnHand.toFixed(
            2
          )} ${baseUnit?.code ?? ''}, dibutuhkan ${neededQty.toFixed(2)} ${
            baseUnit?.code ?? ''
          }.`
        );
      }
    }

    const subtotal = preparedLines.reduce(
      (acc, line) => acc.plus(line.lineSubtotal),
      new Decimal(0)
    );
    const totalCogs = preparedLines.reduce(
      (acc, line) => acc.plus(line.lineCogs),
      new Decimal(0)
    );

    // Per-item & optional order-level Discount Code atomic validation
    type LockedDiscountRow = {
      id: string;
      code: string;
      discount_type: string;
      value: string;
      target_product_id: string | null;
      min_qty_base: string | null;
      max_uses: number | null;
      used_count: number;
      starts_at: string | null;
      ends_at: string | null;
      is_active: boolean;
      archived_at: string | null;
    };

    const requestedCodes = Array.from(
      new Set([
        ...preparedLines
          .map((l) => l.requestedDiscountCode)
          .filter((c) => Boolean(c)),
        ...(input.discountCode && input.discountCode.trim() !== ''
          ? [input.discountCode.trim().toUpperCase()]
          : []),
      ])
    );

    const discMap = new Map<string, LockedDiscountRow>();
    const pendingUsesByDiscId = new Map<string, number>();
    const usageAmountByDiscId = new Map<string, Decimal>();

    if (requestedCodes.length > 0) {
      for (const codeKey of requestedCodes) {
        const lockedDisc = await tx.execute(
          sql`SELECT id, code, discount_type, value, target_product_id, min_qty_base, max_uses, used_count, starts_at, ends_at, is_active, archived_at
              FROM discounts
              WHERE UPPER(code) = ${codeKey}
              FOR UPDATE`
        );
        const disc = lockedDisc.rows[0] as LockedDiscountRow | undefined;

        if (!disc || !disc.is_active || disc.archived_at) {
          throw new ValidationError(
            `Kode diskon "${codeKey}" tidak valid atau sudah nonaktif.`
          );
        }
        const nowMs = Date.now();
        if (disc.starts_at && new Date(disc.starts_at).getTime() > nowMs) {
          throw new ValidationError(`Kode diskon "${codeKey}" belum berlaku.`);
        }
        if (disc.ends_at && new Date(disc.ends_at).getTime() < nowMs) {
          throw new ValidationError(`Kode diskon "${codeKey}" sudah kedaluwarsa.`);
        }
        discMap.set(codeKey, disc);
      }
    }

    let discountId: string | null = null;
    let discountCodeSnapshot = '';
    let discountTypeSnapshot = '';
    let discountValueSnapshot = '0.00';
    let discountAmount = new Decimal(0);

    const hasPerItemDiscounts = preparedLines.some((l) => Boolean(l.requestedDiscountCode));
    const appliedCodeList: string[] = [];

    if (hasPerItemDiscounts) {
      for (const line of preparedLines) {
        if (!line.requestedDiscountCode) continue;
        const disc = discMap.get(line.requestedDiscountCode);
        if (!disc) continue;

        if (disc.target_product_id && disc.target_product_id !== line.productId) {
          throw new ValidationError(
            `Diskon "${disc.code}" tidak berlaku untuk "${line.productNameSnapshot}".`
          );
        }
        if (disc.min_qty_base && line.qtyBase.lt(new Decimal(disc.min_qty_base))) {
          throw new ValidationError(
            `Diskon "${disc.code}" untuk "${line.productNameSnapshot}" memerlukan minimal ${Number(disc.min_qty_base)} ${line.unitCodeSnapshot}.`
          );
        }
        const alreadyPending = pendingUsesByDiscId.get(disc.id) ?? 0;
        if (disc.max_uses !== null && disc.used_count + alreadyPending >= disc.max_uses) {
          throw new ConflictError(
            'DISCOUNT_QUOTA_EXCEEDED',
            `Kuota pemakaian kode diskon "${disc.code}" sudah habis.`
          );
        }

        let lineDiscAmt =
          disc.discount_type === 'percentage'
            ? line.lineSubtotal
                .times(new Decimal(disc.value))
                .div(100)
                .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
            : new Decimal(disc.value);
        if (lineDiscAmt.gt(line.lineSubtotal)) {
          lineDiscAmt = line.lineSubtotal;
        }

        line.discountId = disc.id;
        line.discountCodeSnapshot = disc.code;
        line.discountAmount = lineDiscAmt;
        discountAmount = discountAmount.plus(lineDiscAmt);
        pendingUsesByDiscId.set(disc.id, alreadyPending + 1);
        usageAmountByDiscId.set(
          disc.id,
          (usageAmountByDiscId.get(disc.id) ?? new Decimal(0)).plus(lineDiscAmt)
        );
        if (!appliedCodeList.includes(disc.code)) {
          appliedCodeList.push(disc.code);
        }
        if (!discountId) {
          discountId = disc.id;
          discountTypeSnapshot = disc.discount_type;
          discountValueSnapshot = new Decimal(disc.value).toFixed(2);
        }
      }
      discountCodeSnapshot = appliedCodeList.join(', ');
    } else if (input.discountCode && input.discountCode.trim() !== '') {
      const normalizedCode = input.discountCode.trim().toUpperCase();
      const disc = discMap.get(normalizedCode)!;

      if (disc.max_uses !== null && disc.used_count >= disc.max_uses) {
        throw new ConflictError(
          'DISCOUNT_QUOTA_EXCEEDED',
          'Kuota pemakaian kode diskon ini sudah habis.'
        );
      }

      if (disc.target_product_id) {
        const matchedLines = preparedLines.filter(
          (l) => l.productId === disc.target_product_id
        );
        if (matchedLines.length === 0) {
          throw new ValidationError(
            `Diskon "${disc.code}" hanya berlaku untuk produk tertentu yang belum ada di keranjang.`
          );
        }
        const totalMatchedBase = matchedLines.reduce(
          (s, l) => s.plus(l.qtyBase),
          new Decimal(0)
        );
        if (disc.min_qty_base && totalMatchedBase.lt(new Decimal(disc.min_qty_base))) {
          throw new ValidationError(
            `Diskon "${disc.code}" memerlukan pembelian minimal ${Number(disc.min_qty_base)} satuan dasar.`
          );
        }
        const matchedSubtotal = matchedLines.reduce(
          (s, l) => s.plus(l.lineSubtotal),
          new Decimal(0)
        );
        discountAmount =
          disc.discount_type === 'percentage'
            ? matchedSubtotal
                .times(new Decimal(disc.value))
                .div(100)
                .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
            : new Decimal(disc.value);
        if (discountAmount.gt(matchedSubtotal)) {
          discountAmount = matchedSubtotal;
        }
        matchedLines[0].discountId = disc.id;
        matchedLines[0].discountCodeSnapshot = disc.code;
        matchedLines[0].discountAmount = discountAmount;
      } else {
        if (disc.discount_type === 'percentage') {
          discountAmount = subtotal
            .times(new Decimal(disc.value))
            .div(100)
            .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
        } else {
          discountAmount = new Decimal(disc.value);
        }
        if (discountAmount.gt(subtotal)) {
          discountAmount = subtotal;
        }
      }

      discountId = disc.id;
      discountCodeSnapshot = disc.code;
      discountTypeSnapshot = disc.discount_type;
      discountValueSnapshot = new Decimal(disc.value).toFixed(2);
      pendingUsesByDiscId.set(disc.id, 1);
      usageAmountByDiscId.set(disc.id, discountAmount);
    }

    const total = subtotal
      .minus(discountAmount)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

    // Validate payment amounts according to confirmed rules
    let amountReceived: Decimal;
    let changeAmount: Decimal;
    let paymentStatus: 'paid' | 'waiting_verification';

    if (input.paymentMethod === 'cash') {
      amountReceived = new Decimal(input.amountReceivedIdr || 0);
      if (amountReceived.lt(total)) {
        throw new ValidationError(
          `Uang tunai diterima (Rp ${amountReceived.toFixed(
            0
          )}) kurang dari total tagihan (Rp ${total.toFixed(0)}).`
        );
      }
      changeAmount = amountReceived.minus(total).toDecimalPlaces(2);
      paymentStatus = 'paid';
    } else if (input.paymentMethod === 'qris') {
      amountReceived = total;
      changeAmount = new Decimal(0);
      paymentStatus = 'paid';
    } else {
      // bank_transfer: proof photo required, order completes & deducts stock immediately, payment waits owner verification
      amountReceived = total;
      changeAmount = new Decimal(0);
      paymentStatus = 'waiting_verification';
    }

    // Generate next sequential order number: KAB{YY}{0001}{A..Z} based on Asia/Jakarta (WIB) year
    // Letter increments every 1000 orders: 1..1000 -> A, 1001..2000 -> B, 2001..3000 -> C, ...
    const now = new Date();
    const wibYear2 = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
    })
      .format(now)
      .slice(-2);
    const orderPrefix = `KAB${wibYear2}`;
    const orderRegex = `^${orderPrefix}[0-9]+[A-Z]*$`;
    const orderCaptureRegex = `^${orderPrefix}([0-9]+)[A-Z]*$`;

    // Serialize per-year sequence generation inside the current transaction
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${orderPrefix}))`
    );

    const seqRes = await tx.execute(
      sql`SELECT COALESCE(
            MAX(CAST((REGEXP_MATCH(order_number, ${orderCaptureRegex}))[1] AS BIGINT)),
            0
          ) AS max_num
          FROM orders
          WHERE order_number ~ ${orderRegex}`
    );
    const maxNum = Number(
      (seqRes.rows[0] as { max_num?: string | number } | undefined)?.max_num ??
        0
    );
    const nextSeq = maxNum + 1;
    let blockIdx = Math.floor(Math.max(0, nextSeq - 1) / 1000);
    let blockLetters = '';
    do {
      blockLetters = String.fromCharCode(65 + (blockIdx % 26)) + blockLetters;
      blockIdx = Math.floor(blockIdx / 26) - 1;
    } while (blockIdx >= 0);

    const orderNumber = `${orderPrefix}${String(nextSeq).padStart(4, '0')}${blockLetters}`;

    const [createdOrder] = await tx
      .insert(orders)
      .values({
        orderNumber,
        revisionSequence: 0,
        isFinalActive: true,
        idempotencyKey: input.idempotencyKey.trim(),
        branchId: branch.id,
        cashierSessionId: opContext.cashierSessionId,
        picEmployeeId: opContext.picEmployeeId,
        authenticatorUserId: opContext.authenticatorUserId,
        orderStatus: 'completed',
        paymentStatus,
        subtotalIdr: subtotal.toFixed(2),
        discountId,
        discountCodeSnapshot,
        discountTypeSnapshot,
        discountValueSnapshot,
        discountAmountIdr: discountAmount.toFixed(2),
        totalIdr: total.toFixed(2),
        totalCogsIdr: totalCogs.toFixed(2),
        notes: (input.notes || '').trim(),
        completedAt: now,
      })
      .returning();

    // Set root_order_id = self
    await tx
      .update(orders)
      .set({ rootOrderId: createdOrder.id })
      .where(eq(orders.id, createdOrder.id));

    // Insert order_items snapshots
    await tx.insert(orderItems).values(
      preparedLines.map((line) => ({
        orderId: createdOrder.id,
        productId: line.productId,
        unitId: line.unitId,
        productNameSnapshot: line.productNameSnapshot,
        skuSnapshot: line.skuSnapshot,
        unitCodeSnapshot: line.unitCodeSnapshot,
        qtyInput: line.qtyInput.toFixed(4),
        qtyBase: line.qtyBase.toFixed(4),
        unitPriceSnapshotIdr: line.unitPrice.toFixed(2),
        unitCostWacSnapshotIdr: line.wacCost.toFixed(4),
        lineSubtotalIdr: line.lineSubtotal.toFixed(2),
        discountId: line.discountId,
        discountCodeSnapshot: line.discountCodeSnapshot,
        discountAmountIdr: line.discountAmount.toFixed(2),
        lineCogsIdr: line.lineCogs.toFixed(2),
      }))
    );

    // Deduct stock atomically 1x & record ledger movements
    for (const [productId, neededQty] of Array.from(
      totalDemandByProduct.entries()
    )) {
      const invState = invMap.get(productId)!;
      const beforeQty = invState.qtyOnHand;
      const afterQty = beforeQty.minus(neededQty);

      await tx
        .update(inventory)
        .set({
          qtyOnHandBase: afterQty.toFixed(4),
          updatedAt: now,
        })
        .where(eq(inventory.id, invState.id));

      await tx.insert(inventoryMovements).values({
        branchId: branch.id,
        productId,
        inventoryId: invState.id,
        movementType: 'sale_out',
        qtyDeltaBase: neededQty.negated().toFixed(4),
        qtyBeforeBase: beforeQty.toFixed(4),
        qtyAfterBase: afterQty.toFixed(4),
        unitCostIdr: invState.wacCost.toFixed(4),
        referenceType: 'order',
        referenceId: createdOrder.id,
        reason: `Penjualan kasir #${orderNumber}`,
        actorUserId: opContext.authenticatorUserId,
        picEmployeeId: opContext.picEmployeeId,
      });
    }

    // Record discount usages atomically for every discount applied
    for (const [discId, usesDelta] of Array.from(pendingUsesByDiscId.entries())) {
      const usedAmt = usageAmountByDiscId.get(discId) ?? new Decimal(0);
      await tx.insert(discountUsages).values({
        discountId: discId,
        rootOrderId: createdOrder.id,
        orderId: createdOrder.id,
        discountAmountIdr: usedAmt.toFixed(2),
      });
      await tx
        .update(discounts)
        .set({
          usedCount: sql`${discounts.usedCount} + ${usesDelta}`,
          updatedAt: now,
        })
        .where(eq(discounts.id, discId));
    }

    // Record payment row
    await tx.insert(payments).values({
      orderId: createdOrder.id,
      branchId: branch.id,
      paymentMethod: input.paymentMethod,
      amountDueIdr: total.toFixed(2),
      amountReceivedIdr: amountReceived.toFixed(2),
      changeIdr: changeAmount.toFixed(2),
      paymentStatus,
      proofUrl: (input.proofUrl || '').trim(),
      notes: (input.notes || '').trim(),
    });

    await logAudit(
      {
        branchId: branch.id,
        actorUserId: opContext.authenticatorUserId,
        picEmployeeId: opContext.picEmployeeId,
        action: 'ORDER_COMPLETED',
        entityType: 'order',
        entityId: createdOrder.id,
        afterJson: {
          orderNumber,
          paymentMethod: input.paymentMethod,
          paymentStatus,
          totalIdr: total.toFixed(2),
          itemCount: preparedLines.length,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return createdOrder.id;
  });

  return getReceiptData(createdOrderId, session);
}

/**
 * 100% Read-Only Receipt Snapshot — safe for Reprint (Cetak Ulang) without touching stock or orders.
 */
export async function getReceiptData(
  orderId: string,
  session: ActiveAuthContext
): Promise<ReceiptSnapshotData> {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const [orderRow] = await db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      orderStatus: orders.orderStatus,
      paymentStatus: orders.paymentStatus,
      branchId: orders.branchId,
      subtotalIdr: orders.subtotalIdr,
      discountCodeSnapshot: orders.discountCodeSnapshot,
      discountAmountIdr: orders.discountAmountIdr,
      totalIdr: orders.totalIdr,
      notes: orders.notes,
      createdAt: orders.createdAt,
      completedAt: orders.completedAt,
      branchName: branches.name,
      branchAddress: branches.address,
      branchPhone: branches.phone,
      picName: employeeProfiles.displayName,
      sessionNumber: cashierSessions.sessionNumber,
    })
    .from(orders)
    .innerJoin(branches, eq(orders.branchId, branches.id))
    .innerJoin(employeeProfiles, eq(orders.picEmployeeId, employeeProfiles.id))
    .innerJoin(cashierSessions, eq(orders.cashierSessionId, cashierSessions.id))
    .where(eq(orders.id, orderId))
    .limit(1);

  if (!orderRow) {
    throw new NotFoundError('Transaksi tidak ditemukan.');
  }

  // Cashier can only print receipts from their own branch
  if (
    session.sessionKind !== 'owner_full' &&
    session.branchId !== orderRow.branchId
  ) {
    throw new ForbiddenError('Anda tidak memiliki akses ke struk cabang lain.');
  }

  const [itemsRows, paymentRows, settingRows] = await Promise.all([
    db
      .select({
        id: orderItems.id,
        productName: orderItems.productNameSnapshot,
        sku: orderItems.skuSnapshot,
        unitCode: orderItems.unitCodeSnapshot,
        qtyInput: orderItems.qtyInput,
        unitPriceIdr: orderItems.unitPriceSnapshotIdr,
        lineSubtotalIdr: orderItems.lineSubtotalIdr,
        discountCode: orderItems.discountCodeSnapshot,
        discountAmountIdr: orderItems.discountAmountIdr,
      })
      .from(orderItems)
      .where(eq(orderItems.orderId, orderRow.id)),
    db
      .select()
      .from(payments)
      .where(eq(payments.orderId, orderRow.id))
      .orderBy(desc(payments.createdAt))
      .limit(1),
    db
      .select()
      .from(receiptSettings)
      .where(eq(receiptSettings.branchId, orderRow.branchId))
      .limit(1),
  ]);

  const fallbackSetting =
    settingRows[0] ?? (await db.select().from(receiptSettings).limit(1))[0];
  const payment = paymentRows[0];

  return {
    orderId: orderRow.id,
    orderNumber: orderRow.orderNumber,
    orderStatus: orderRow.orderStatus,
    paymentStatus: orderRow.paymentStatus,
    createdAt: orderRow.createdAt.toISOString(),
    completedAt: orderRow.completedAt ? orderRow.completedAt.toISOString() : null,
    branchName: orderRow.branchName,
    branchAddress: orderRow.branchAddress,
    branchPhone: orderRow.branchPhone,
    picName: orderRow.picName,
    sessionNumber: orderRow.sessionNumber,
    store: {
      businessName: fallbackSetting?.businessName || 'KANDANG AYAM BABEH',
      logoUrl:
        fallbackSetting?.logoUrl ||
        (fallbackSetting?.showLogo ? '/logo-kandang-babeh.png' : ''),
      showLogo: fallbackSetting?.showLogo ?? false,
      address: fallbackSetting?.address || orderRow.branchAddress,
      phone: fallbackSetting?.phone || orderRow.branchPhone,
      footerMessage:
        fallbackSetting?.footerMessage ||
        'Terima kasih telah berbelanja. Simpan struk ini sebagai bukti transaksi.',
      paperWidthMm: fallbackSetting?.paperWidthMm === '80' ? '80' : '58',
    },
    items: itemsRows,
    subtotalIdr: orderRow.subtotalIdr,
    discountCode: orderRow.discountCodeSnapshot,
    discountAmountIdr: orderRow.discountAmountIdr,
    totalIdr: orderRow.totalIdr,
    payment: {
      method:
        payment?.paymentMethod === 'bank_transfer' ||
        payment?.paymentMethod === 'qris'
          ? payment.paymentMethod
          : 'cash',
      amountDueIdr: payment?.amountDueIdr ?? orderRow.totalIdr,
      amountReceivedIdr: payment?.amountReceivedIdr ?? orderRow.totalIdr,
      changeIdr: payment?.changeIdr ?? '0.00',
      status: payment?.paymentStatus ?? orderRow.paymentStatus,
      proofUrl: payment?.proofUrl ?? '',
    },
    notes: orderRow.notes,
  };
}

/**
 * Today's cashier history (Asia/Jakarta). Strictly omits COGS & profit.
 */
export async function listTodayOrdersForCashier(branchId: string) {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const startOfToday = getJakartaStartOfTodayUtc();

  const rows = await db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      orderStatus: orders.orderStatus,
      paymentStatus: orders.paymentStatus,
      isFinalActive: orders.isFinalActive,
      subtotalIdr: orders.subtotalIdr,
      discountAmountIdr: orders.discountAmountIdr,
      totalIdr: orders.totalIdr,
      notes: orders.notes,
      picName: employeeProfiles.displayName,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .innerJoin(employeeProfiles, eq(orders.picEmployeeId, employeeProfiles.id))
    .where(
      and(
        eq(orders.branchId, branchId),
        gte(orders.createdAt, startOfToday)
      )
    )
    .orderBy(desc(orders.createdAt))
    .limit(100);

  const orderIds = rows.map((r) => r.id);
  const paymentRows =
    orderIds.length > 0
      ? await db
          .select({
            orderId: payments.orderId,
            paymentMethod: payments.paymentMethod,
            proofUrl: payments.proofUrl,
          })
          .from(payments)
          .where(inArray(payments.orderId, orderIds))
      : [];

  const payMap = new Map(paymentRows.map((p) => [p.orderId, p]));

  return rows.map((r) => {
    const pay = payMap.get(r.id);
    return {
      id: r.id,
      orderNumber: r.orderNumber,
      orderStatus: r.orderStatus,
      paymentStatus: r.paymentStatus,
      isFinalActive: r.isFinalActive,
      subtotalIdr: r.subtotalIdr,
      discountAmountIdr: r.discountAmountIdr,
      totalIdr: r.totalIdr,
      notes: r.notes || '',
      picName: r.picName,
      paymentMethod: pay?.paymentMethod ?? 'cash',
      proofUrl: pay?.proofUrl ?? '',
      createdAt: r.createdAt.toISOString(),
    };
  });
}

export async function listOrdersForOwner(options?: {
  branchId?: string | null;
  paymentStatus?: string | null;
  limit?: number;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const conditions = [];
  if (options?.branchId) {
    conditions.push(eq(orders.branchId, options.branchId));
  }
  if (options?.paymentStatus) {
    conditions.push(eq(orders.paymentStatus, options.paymentStatus));
  }

  const baseQuery = db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      orderStatus: orders.orderStatus,
      paymentStatus: orders.paymentStatus,
      isFinalActive: orders.isFinalActive,
      subtotalIdr: orders.subtotalIdr,
      discountAmountIdr: orders.discountAmountIdr,
      totalIdr: orders.totalIdr,
      totalCogsIdr: orders.totalCogsIdr,
      notes: orders.notes,
      branchName: branches.name,
      picName: employeeProfiles.displayName,
      sessionNumber: cashierSessions.sessionNumber,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .innerJoin(branches, eq(orders.branchId, branches.id))
    .innerJoin(employeeProfiles, eq(orders.picEmployeeId, employeeProfiles.id))
    .innerJoin(cashierSessions, eq(orders.cashierSessionId, cashierSessions.id));

  const rows =
    conditions.length > 0
      ? await baseQuery
          .where(and(...conditions))
          .orderBy(desc(orders.createdAt))
          .limit(options?.limit ?? 100)
      : await baseQuery
          .orderBy(desc(orders.createdAt))
          .limit(options?.limit ?? 100);

  const orderIds = rows.map((r) => r.id);
  const paymentRows =
    orderIds.length > 0
      ? await db
          .select({
            orderId: payments.orderId,
            paymentMethod: payments.paymentMethod,
            proofUrl: payments.proofUrl,
            verifiedAt: payments.verifiedAt,
          })
          .from(payments)
          .where(inArray(payments.orderId, orderIds))
      : [];
  const payMap = new Map(paymentRows.map((p) => [p.orderId, p]));

  return rows.map((r) => {
    const pay = payMap.get(r.id);
    const grossProfit = new Decimal(r.totalIdr)
      .minus(new Decimal(r.totalCogsIdr))
      .toFixed(2);
    return {
      ...r,
      grossProfitIdr: grossProfit,
      paymentMethod: pay?.paymentMethod ?? 'cash',
      proofUrl: pay?.proofUrl ?? '',
      verifiedAt: pay?.verifiedAt ? pay.verifiedAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
    };
  });
}

export async function verifyBankTransferPayment(input: {
  orderId: string;
  ownerUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const [ord] = await db
    .select()
    .from(orders)
    .where(eq(orders.id, input.orderId))
    .limit(1);

  if (!ord) {
    throw new NotFoundError('Transaksi tidak ditemukan.');
  }
  if (ord.paymentStatus === 'paid') {
    return { orderId: ord.id, paymentStatus: 'paid' };
  }

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(orders)
      .set({ paymentStatus: 'paid', updatedAt: now })
      .where(eq(orders.id, ord.id));

    await tx
      .update(payments)
      .set({
        paymentStatus: 'paid',
        verifiedByUserId: input.ownerUserId,
        verifiedAt: now,
      })
      .where(eq(payments.orderId, ord.id));

    await logAudit(
      {
        branchId: ord.branchId,
        actorUserId: input.ownerUserId,
        action: 'PAYMENT_TRANSFER_VERIFIED',
        entityType: 'order',
        entityId: ord.id,
        beforeJson: { paymentStatus: ord.paymentStatus },
        afterJson: { paymentStatus: 'paid' },
        ipAddress: input.ipAddress,
      },
      tx
    );
  });

  return { orderId: ord.id, paymentStatus: 'paid' };
}

export async function deleteOrdersForOwner(input: {
  orderIds: string[];
  restoreStock?: boolean;
  ownerUserId: string | null;
  ipAddress: string;
}): Promise<{
  deletedCount: number;
  deletedOrderNumbers: string[];
  stockRestored: boolean;
}> {
  await ensureDatabaseBootstrapped();
  const uniqueIds = Array.from(new Set(input.orderIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    throw new ValidationError('Pilih minimal satu transaksi untuk dihapus.');
  }

  const db = getDb();
  const shouldRestoreStock = input.restoreStock !== false;

  const result = await db.transaction(async (tx) => {
    const selectedRows = await tx
      .select({
        id: orders.id,
        rootOrderId: orders.rootOrderId,
      })
      .from(orders)
      .where(inArray(orders.id, uniqueIds));

    if (selectedRows.length === 0) {
      throw new NotFoundError('Transaksi yang dipilih tidak ditemukan.');
    }

    // Collect full revision groups so self-referencing FK constraints remain intact
    const rootIdSet = new Set<string>();
    for (const r of selectedRows) {
      rootIdSet.add(r.rootOrderId ?? r.id);
    }
    const rootIds = Array.from(rootIdSet);

    const groupOrders = await tx
      .select({
        id: orders.id,
        branchId: orders.branchId,
        orderNumber: orders.orderNumber,
        orderStatus: orders.orderStatus,
        isFinalActive: orders.isFinalActive,
      })
      .from(orders)
      .where(
        or(
          inArray(orders.id, uniqueIds),
          inArray(orders.id, rootIds),
          inArray(orders.rootOrderId, rootIds)
        )
      );

    const allOrderIds = groupOrders.map((o) => o.id);
    const deletedOrderNumbers = groupOrders.map((o) => o.orderNumber);

    // Optionally restore stock for final active completed orders
    if (shouldRestoreStock) {
      const activeCompleted = groupOrders.filter(
        (o) => o.isFinalActive && o.orderStatus === 'completed'
      );
      if (activeCompleted.length > 0) {
        const activeIds = activeCompleted.map((o) => o.id);
        const orderBranchMap = new Map(
          activeCompleted.map((o) => [o.id, { branchId: o.branchId, orderNumber: o.orderNumber }])
        );
        const itemsToRestore = await tx
          .select({
            orderId: orderItems.orderId,
            productId: orderItems.productId,
            qtyBase: orderItems.qtyBase,
          })
          .from(orderItems)
          .where(inArray(orderItems.orderId, activeIds));

        for (const item of itemsToRestore) {
          const meta = orderBranchMap.get(item.orderId);
          if (!meta) continue;
          const locked = await tx.execute(
            sql`SELECT id, qty_on_hand_base, wac_cost_per_base_unit_idr
                FROM inventory
                WHERE branch_id = ${meta.branchId} AND product_id = ${item.productId}
                FOR UPDATE`
          );
          const invRow = locked.rows[0] as
            | {
                id: string;
                qty_on_hand_base: string;
                wac_cost_per_base_unit_idr: string;
              }
            | undefined;
          if (!invRow) continue;

          const before = new Decimal(invRow.qty_on_hand_base);
          const delta = new Decimal(item.qtyBase);
          const after = before.plus(delta);

          await tx
            .update(inventory)
            .set({
              qtyOnHandBase: after.toFixed(4),
              updatedAt: new Date(),
            })
            .where(eq(inventory.id, invRow.id));

          await tx.insert(inventoryMovements).values({
            branchId: meta.branchId,
            productId: item.productId,
            inventoryId: invRow.id,
            movementType: 'owner_adjustment',
            qtyDeltaBase: delta.toFixed(4),
            qtyBeforeBase: before.toFixed(4),
            qtyAfterBase: after.toFixed(4),
            unitCostIdr: invRow.wac_cost_per_base_unit_idr,
            referenceType: 'order_delete',
            referenceId: item.orderId,
            reason: `Pengembalian stok dari penghapusan transaksi #${meta.orderNumber}`,
            actorUserId: input.ownerUserId,
          });
        }
      }
    }

    // Reclaim discount usage counters before deleting discount_usages
    const usages = await tx
      .select({
        id: discountUsages.id,
        discountId: discountUsages.discountId,
      })
      .from(discountUsages)
      .where(
        or(
          inArray(discountUsages.orderId, allOrderIds),
          inArray(discountUsages.rootOrderId, allOrderIds)
        )
      );

    if (usages.length > 0) {
      const countByDiscount = new Map<string, number>();
      for (const u of usages) {
        countByDiscount.set(
          u.discountId,
          (countByDiscount.get(u.discountId) ?? 0) + 1
        );
      }
      await tx
        .delete(discountUsages)
        .where(
          inArray(
            discountUsages.id,
            usages.map((u) => u.id)
          )
        );
      for (const [discountId, dec] of Array.from(countByDiscount.entries())) {
        await tx.execute(
          sql`UPDATE discounts
              SET used_count = GREATEST(0, used_count - ${dec}), updated_at = NOW()
              WHERE id = ${discountId}`
        );
      }
    }

    // Delete dependent records in FK-safe order
    await tx
      .delete(transactionRevisions)
      .where(
        or(
          inArray(transactionRevisions.rootOrderId, allOrderIds),
          inArray(transactionRevisions.previousOrderId, allOrderIds),
          inArray(transactionRevisions.revisedOrderId, allOrderIds)
        )
      );

    await tx
      .delete(paymentAdjustments)
      .where(
        or(
          inArray(paymentAdjustments.rootOrderId, allOrderIds),
          inArray(paymentAdjustments.sourceOrderId, allOrderIds),
          inArray(paymentAdjustments.revisedOrderId, allOrderIds)
        )
      );

    await tx
      .delete(transactionIssueReports)
      .where(
        or(
          inArray(transactionIssueReports.orderId, allOrderIds),
          inArray(transactionIssueReports.rootOrderId, allOrderIds)
        )
      );

    await tx.delete(payments).where(inArray(payments.orderId, allOrderIds));
    await tx.delete(orderItems).where(inArray(orderItems.orderId, allOrderIds));

    // Break self-references on orders before deleting rows
    await tx
      .update(orders)
      .set({ parentOrderId: null, rootOrderId: null })
      .where(inArray(orders.id, allOrderIds));

    await tx.delete(orders).where(inArray(orders.id, allOrderIds));

    // If all orders in the active period of an affected branch are now deleted,
    // reset cashier opening cash to Rp 0 so the drawer starts fresh on next cashier login.
    const affectedBranchIds = Array.from(
      new Set(groupOrders.map((o) => o.branchId))
    );
    const openingCashResetBranches: string[] = [];
    const resetNow = new Date();

    for (const branchId of affectedBranchIds) {
      const [lastClosing] = await tx
        .select({ closedAt: cashClosings.closedAt })
        .from(cashClosings)
        .where(eq(cashClosings.branchId, branchId))
        .orderBy(desc(cashClosings.closedAt))
        .limit(1);

      const remainingOrders = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(
          lastClosing
            ? and(
                eq(orders.branchId, branchId),
                gt(orders.createdAt, lastClosing.closedAt)
              )
            : eq(orders.branchId, branchId)
        )
        .limit(1);

      if (remainingOrders.length === 0) {
        await tx
          .update(cashierSessions)
          .set({ openingCashIdr: '0.00', updatedAt: resetNow })
          .where(eq(cashierSessions.branchId, branchId));
        openingCashResetBranches.push(branchId);
      }
    }

    await logAudit(
      {
        branchId: groupOrders[0]?.branchId ?? null,
        actorUserId: input.ownerUserId,
        action: 'ORDERS_DELETED',
        entityType: 'order',
        afterJson: {
          deletedCount: allOrderIds.length,
          deletedOrderNumbers,
          stockRestored: shouldRestoreStock,
          openingCashResetBranches,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return {
      deletedCount: allOrderIds.length,
      deletedOrderNumbers,
      stockRestored: shouldRestoreStock,
    };
  });

  return result;
}
