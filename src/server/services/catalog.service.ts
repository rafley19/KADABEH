import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import Decimal from 'decimal.js';
import {
  branches,
  inventory,
  inventoryMovements,
  productCategories,
  productPrices,
  products,
  productUnitConversions,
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

export interface ProductSaleOption {
  unitId: string;
  unitCode: string;
  unitName: string;
  allowDecimal: boolean;
  toBaseMultiplier: string;
  isDefaultSaleUnit: boolean;
  salePriceIdr: string;
}

export interface CashierProductView {
  id: string;
  sku: string;
  name: string;
  description: string;
  photoUrl: string;
  categoryId: string;
  categoryName: string;
  baseUnitId: string;
  baseUnitCode: string;
  baseUnitName: string;
  allowDecimalBase: boolean;
  qtyOnHandBase: string;
  lowStockThresholdBase: string;
  stockStatus: 'habis' | 'menipis' | 'aman';
  saleOptions: ProductSaleOption[];
}

export interface OwnerProductView extends CashierProductView {
  isActive: boolean;
  wacCostPerBaseUnitIdr: string;
  createdAt: string;
  updatedAt: string;
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `cat-${Date.now()}`;
}

function generateAutoSku(name: string): string {
  const prefix =
    name
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 3) || 'PRD';
  const suffix = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${suffix}`;
}

export async function getCatalogMeta() {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const [categoriesList, unitsList, branchesList] = await Promise.all([
    db
      .select()
      .from(productCategories)
      .where(eq(productCategories.isActive, true))
      .orderBy(asc(productCategories.sortOrder), asc(productCategories.name)),
    db.select().from(productUnits).orderBy(asc(productUnits.name)),
    db
      .select({
        id: branches.id,
        code: branches.code,
        name: branches.name,
        address: branches.address,
        allowNegativeStock: branches.allowNegativeStock,
      })
      .from(branches)
      .where(eq(branches.isActive, true))
      .orderBy(asc(branches.createdAt)),
  ]);

  return {
    categories: categoriesList.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      sortOrder: c.sortOrder,
    })),
    units: unitsList.map((u) => ({
      id: u.id,
      code: u.code,
      name: u.name,
      allowDecimal: u.allowDecimal,
    })),
    branches: branchesList,
  };
}

export async function createProductCategory(input: {
  name: string;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const trimmedName = input.name.trim();
  if (trimmedName.length < 2) {
    throw new ValidationError('Nama kategori minimal 2 karakter.');
  }

  const slug = slugify(trimmedName);
  const existing = await db
    .select()
    .from(productCategories)
    .where(eq(productCategories.slug, slug))
    .limit(1);

  if (existing.length > 0) {
    throw new ConflictError(
      'CATEGORY_EXISTS',
      `Kategori "${trimmedName}" sudah ada.`
    );
  }

  const [created] = await db
    .insert(productCategories)
    .values({
      name: trimmedName,
      slug,
      sortOrder: 50,
      isActive: true,
    })
    .returning();

  await logAudit({
    actorUserId: input.actorUserId,
    action: 'CATEGORY_CREATED',
    entityType: 'product_category',
    entityId: created.id,
    afterJson: { name: created.name, slug: created.slug },
    ipAddress: input.ipAddress,
  });

  return created;
}

async function resolveDefaultBranchId(requestedBranchId?: string | null): Promise<string> {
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
  if (!first) {
    throw new NotFoundError('Cabang aktif tidak ditemukan.');
  }
  return first.id;
}

async function loadProductsCombined(options: {
  branchId: string;
  onlyActive: boolean;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const [prodRows, catRows, unitRows, convRows, priceRows, invRows] =
    await Promise.all([
      options.onlyActive
        ? db
            .select()
            .from(products)
            .where(and(eq(products.isActive, true), isNull(products.archivedAt)))
            .orderBy(asc(products.name))
        : db
            .select()
            .from(products)
            .where(isNull(products.archivedAt))
            .orderBy(desc(products.createdAt)),
      db.select().from(productCategories),
      db.select().from(productUnits),
      db.select().from(productUnitConversions),
      db
        .select()
        .from(productPrices)
        .where(eq(productPrices.isActive, true))
        .orderBy(desc(productPrices.effectiveFrom)),
      db
        .select()
        .from(inventory)
        .where(eq(inventory.branchId, options.branchId)),
    ]);

  const catMap = new Map(catRows.map((c) => [c.id, c]));
  const unitMap = new Map(unitRows.map((u) => [u.id, u]));
  const invMap = new Map(invRows.map((i) => [i.productId, i]));

  const convByProd = new Map<string, (typeof convRows)[number][]>();
  for (const c of convRows) {
    const list = convByProd.get(c.productId) ?? [];
    list.push(c);
    convByProd.set(c.productId, list);
  }

  // Active prices indexed by productId + unitId (branch-specific overrides global null branchId)
  const priceByProdUnit = new Map<string, string>();
  for (const p of priceRows) {
    if (p.branchId && p.branchId !== options.branchId) continue;
    const key = `${p.productId}:${p.unitId}`;
    if (!priceByProdUnit.has(key) || p.branchId === options.branchId) {
      priceByProdUnit.set(key, p.salePriceIdr);
    }
  }

  return prodRows.map((prod) => {
    const cat = catMap.get(prod.categoryId);
    const baseUnit = unitMap.get(prod.baseUnitId);
    const inv = invMap.get(prod.id);
    const qtyOnHand = new Decimal(inv?.qtyOnHandBase ?? '0');
    const lowThreshold = new Decimal(inv?.lowStockThresholdBase ?? '5');

    const stockStatus: 'habis' | 'menipis' | 'aman' = qtyOnHand.lte(0)
      ? 'habis'
      : qtyOnHand.lte(lowThreshold)
        ? 'menipis'
        : 'aman';

    const basePriceStr =
      priceByProdUnit.get(`${prod.id}:${prod.baseUnitId}`) ?? '0.00';

    const convs = convByProd.get(prod.id) ?? [];
    const saleOptions: ProductSaleOption[] = [];

    if (convs.length === 0 && baseUnit) {
      saleOptions.push({
        unitId: baseUnit.id,
        unitCode: baseUnit.code,
        unitName: baseUnit.name,
        allowDecimal: baseUnit.allowDecimal,
        toBaseMultiplier: '1.000000',
        isDefaultSaleUnit: true,
        salePriceIdr: basePriceStr,
      });
    } else {
      for (const conv of convs) {
        const u = unitMap.get(conv.fromUnitId);
        if (!u) continue;
        const explicitPrice = priceByProdUnit.get(`${prod.id}:${u.id}`);
        // If no explicit price on secondary unit, derive proportionally from base price * multiplier
        const computedPrice =
          explicitPrice ??
          new Decimal(basePriceStr)
            .times(new Decimal(conv.toBaseMultiplier))
            .toFixed(2);
        saleOptions.push({
          unitId: u.id,
          unitCode: u.code,
          unitName: u.name,
          allowDecimal: u.allowDecimal,
          toBaseMultiplier: conv.toBaseMultiplier,
          isDefaultSaleUnit: conv.isDefaultSaleUnit,
          salePriceIdr: computedPrice,
        });
      }
      // Put default sale unit first
      saleOptions.sort((a, b) =>
        a.isDefaultSaleUnit === b.isDefaultSaleUnit
          ? 0
          : a.isDefaultSaleUnit
            ? -1
            : 1
      );
    }

    return {
      prod,
      cat,
      baseUnit,
      inv,
      stockStatus,
      saleOptions,
    };
  });
}

export async function listProductsForOwner(
  requestedBranchId?: string | null
): Promise<{ branchId: string; products: OwnerProductView[] }> {
  const branchId = await resolveDefaultBranchId(requestedBranchId);
  const combined = await loadProductsCombined({ branchId, onlyActive: false });

  return {
    branchId,
    products: combined.map(
      ({ prod, cat, baseUnit, inv, stockStatus, saleOptions }) => ({
        id: prod.id,
        sku: prod.sku,
        name: prod.name,
        description: prod.description,
        photoUrl: prod.photoUrl,
        categoryId: prod.categoryId,
        categoryName: cat?.name ?? 'Lainnya',
        baseUnitId: prod.baseUnitId,
        baseUnitCode: baseUnit?.code ?? 'kg',
        baseUnitName: baseUnit?.name ?? 'Kilogram',
        allowDecimalBase: baseUnit?.allowDecimal ?? true,
        qtyOnHandBase: inv?.qtyOnHandBase ?? '0.0000',
        lowStockThresholdBase: inv?.lowStockThresholdBase ?? '5.0000',
        wacCostPerBaseUnitIdr: inv?.wacCostPerBaseUnitIdr ?? '0.0000',
        stockStatus,
        saleOptions,
        isActive: prod.isActive,
        createdAt: prod.createdAt.toISOString(),
        updatedAt: prod.updatedAt.toISOString(),
      })
    ),
  };
}

/**
 * Strictly strips cost, WAC, and margin data before returning to Cashier UI.
 */
export async function listProductsForCashier(
  branchId: string
): Promise<{ branchId: string; products: CashierProductView[] }> {
  const combined = await loadProductsCombined({ branchId, onlyActive: true });

  return {
    branchId,
    products: combined.map(
      ({ prod, cat, baseUnit, inv, stockStatus, saleOptions }) => ({
        id: prod.id,
        sku: prod.sku,
        name: prod.name,
        description: prod.description,
        photoUrl: prod.photoUrl,
        categoryId: prod.categoryId,
        categoryName: cat?.name ?? 'Lainnya',
        baseUnitId: prod.baseUnitId,
        baseUnitCode: baseUnit?.code ?? 'kg',
        baseUnitName: baseUnit?.name ?? 'Kilogram',
        allowDecimalBase: baseUnit?.allowDecimal ?? true,
        qtyOnHandBase: inv?.qtyOnHandBase ?? '0.0000',
        lowStockThresholdBase: inv?.lowStockThresholdBase ?? '5.0000',
        stockStatus,
        saleOptions,
      })
    ),
  };
}

export interface CreateProductInput {
  name: string;
  sku?: string;
  categoryId: string;
  baseUnitId: string;
  description?: string;
  photoUrl?: string;
  salePriceIdr: string;
  initialCostWacIdr: string;
  initialStockBase: string;
  lowStockThresholdBase: string;
  branchId?: string | null;
  extraUnits?: Array<{
    unitId: string;
    toBaseMultiplier: string;
    salePriceIdr?: string;
  }>;
  actorUserId: string | null;
  ipAddress: string;
}

export async function createProductWithInitialSetup(input: CreateProductInput) {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const targetBranchId = await resolveDefaultBranchId(input.branchId);

  const name = input.name.trim();
  if (name.length < 2) {
    throw new ValidationError('Nama produk minimal 2 karakter.');
  }

  const salePrice = new Decimal(input.salePriceIdr || 0);
  const initialCost = new Decimal(input.initialCostWacIdr || 0);
  const initialStock = new Decimal(input.initialStockBase || 0);
  const lowThreshold = new Decimal(input.lowStockThresholdBase || 5);

  if (salePrice.isNegative()) {
    throw new ValidationError('Harga jual tidak boleh negatif.');
  }
  if (initialCost.isNegative()) {
    throw new ValidationError('Harga modal tidak boleh negatif.');
  }
  if (initialStock.isNegative()) {
    throw new ValidationError('Stok awal tidak boleh negatif.');
  }

  const sku = (input.sku?.trim() || generateAutoSku(name)).toUpperCase();

  const existingSku = await db
    .select({ id: products.id })
    .from(products)
    .where(eq(products.sku, sku))
    .limit(1);
  if (existingSku.length > 0) {
    throw new ConflictError('SKU_EXISTS', `SKU "${sku}" sudah digunakan.`);
  }

  const allBranches = await db
    .select({ id: branches.id })
    .from(branches)
    .where(eq(branches.isActive, true));

  const created = await db.transaction(async (tx) => {
    const [prod] = await tx
      .insert(products)
      .values({
        sku,
        name,
        categoryId: input.categoryId,
        baseUnitId: input.baseUnitId,
        description: (input.description || '').trim(),
        photoUrl: (input.photoUrl || '').trim(),
        isActive: true,
      })
      .returning();

    // Base unit conversion (1:1)
    await tx.insert(productUnitConversions).values({
      productId: prod.id,
      fromUnitId: input.baseUnitId,
      toBaseMultiplier: '1.000000',
      isDefaultSaleUnit: true,
    });

    // Base sale price
    await tx.insert(productPrices).values({
      productId: prod.id,
      unitId: input.baseUnitId,
      branchId: null,
      salePriceIdr: salePrice.toFixed(2),
      isActive: true,
      createdBy: input.actorUserId,
    });

    // Optional extra units (e.g. gram -> 0.001 kg, tray -> 30 butir)
    if (input.extraUnits && input.extraUnits.length > 0) {
      for (const extra of input.extraUnits) {
        if (extra.unitId === input.baseUnitId) continue;
        const mult = new Decimal(extra.toBaseMultiplier || 0);
        if (mult.lte(0)) {
          throw new ValidationError('Nilai konversi satuan harus lebih dari 0.');
        }
        await tx
          .insert(productUnitConversions)
          .values({
            productId: prod.id,
            fromUnitId: extra.unitId,
            toBaseMultiplier: mult.toFixed(6),
            isDefaultSaleUnit: false,
          })
          .onConflictDoNothing();

        if (extra.salePriceIdr && new Decimal(extra.salePriceIdr).gte(0)) {
          await tx.insert(productPrices).values({
            productId: prod.id,
            unitId: extra.unitId,
            branchId: null,
            salePriceIdr: new Decimal(extra.salePriceIdr).toFixed(2),
            isActive: true,
            createdBy: input.actorUserId,
          });
        }
      }
    }

    // Create inventory rows for every active branch
    for (const b of allBranches) {
      const isTarget = b.id === targetBranchId;
      const qtyForBranch = isTarget ? initialStock : new Decimal(0);
      const [invRow] = await tx
        .insert(inventory)
        .values({
          branchId: b.id,
          productId: prod.id,
          qtyOnHandBase: qtyForBranch.toFixed(4),
          wacCostPerBaseUnitIdr: initialCost.toFixed(4),
          lowStockThresholdBase: lowThreshold.toFixed(4),
        })
        .returning();

      if (isTarget && qtyForBranch.gt(0)) {
        await tx.insert(inventoryMovements).values({
          branchId: b.id,
          productId: prod.id,
          inventoryId: invRow.id,
          movementType: 'owner_adjustment',
          qtyDeltaBase: qtyForBranch.toFixed(4),
          qtyBeforeBase: '0.0000',
          qtyAfterBase: qtyForBranch.toFixed(4),
          unitCostIdr: initialCost.toFixed(4),
          referenceType: 'initial_stock',
          referenceId: prod.id,
          reason: 'Stok awal saat penambahan produk',
          actorUserId: input.actorUserId,
        });
      }
    }

    await logAudit(
      {
        branchId: targetBranchId,
        actorUserId: input.actorUserId,
        action: 'PRODUCT_CREATED',
        entityType: 'product',
        entityId: prod.id,
        afterJson: {
          sku: prod.sku,
          name: prod.name,
          salePriceIdr: salePrice.toFixed(2),
          initialStockBase: initialStock.toFixed(4),
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return prod;
  });

  return created;
}

export async function updateProduct(input: {
  productId: string;
  name?: string;
  categoryId?: string;
  description?: string;
  photoUrl?: string;
  isActive?: boolean;
  lowStockThresholdBase?: string;
  branchId?: string | null;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const [existing] = await db
    .select()
    .from(products)
    .where(eq(products.id, input.productId))
    .limit(1);

  if (!existing) {
    throw new NotFoundError('Produk tidak ditemukan.');
  }

  const now = new Date();
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(products)
      .set({
        name: input.name !== undefined ? input.name.trim() : existing.name,
        categoryId: input.categoryId ?? existing.categoryId,
        description:
          input.description !== undefined
            ? input.description.trim()
            : existing.description,
        photoUrl:
          input.photoUrl !== undefined
            ? input.photoUrl.trim()
            : existing.photoUrl,
        isActive: input.isActive ?? existing.isActive,
        updatedAt: now,
      })
      .where(eq(products.id, existing.id))
      .returning();

    if (input.lowStockThresholdBase !== undefined) {
      const thresh = new Decimal(input.lowStockThresholdBase || 0);
      if (thresh.isNegative()) {
        throw new ValidationError('Batas stok menipis tidak boleh negatif.');
      }
      const targetBranchId = await resolveDefaultBranchId(input.branchId);
      await tx
        .update(inventory)
        .set({
          lowStockThresholdBase: thresh.toFixed(4),
          updatedAt: now,
        })
        .where(
          and(
            eq(inventory.productId, existing.id),
            eq(inventory.branchId, targetBranchId)
          )
        );
    }

    await logAudit(
      {
        actorUserId: input.actorUserId,
        action: 'PRODUCT_UPDATED',
        entityType: 'product',
        entityId: existing.id,
        beforeJson: {
          name: existing.name,
          isActive: existing.isActive,
        },
        afterJson: {
          name: row.name,
          isActive: row.isActive,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return row;
  });

  return updated;
}

export async function updateProductSalePrice(input: {
  productId: string;
  unitId: string;
  salePriceIdr: string;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const priceDec = new Decimal(input.salePriceIdr || 0);
  if (priceDec.isNegative()) {
    throw new ValidationError('Harga jual tidak boleh negatif.');
  }

  const [prod] = await db
    .select()
    .from(products)
    .where(eq(products.id, input.productId))
    .limit(1);

  if (!prod) {
    throw new NotFoundError('Produk tidak ditemukan.');
  }

  const now = new Date();

  const inserted = await db.transaction(async (tx) => {
    const prevActive = await tx
      .select()
      .from(productPrices)
      .where(
        and(
          eq(productPrices.productId, prod.id),
          eq(productPrices.unitId, input.unitId),
          eq(productPrices.isActive, true)
        )
      );

    await tx
      .update(productPrices)
      .set({ isActive: false, effectiveUntil: now })
      .where(
        and(
          eq(productPrices.productId, prod.id),
          eq(productPrices.unitId, input.unitId),
          eq(productPrices.isActive, true)
        )
      );

    const [createdPrice] = await tx
      .insert(productPrices)
      .values({
        productId: prod.id,
        unitId: input.unitId,
        branchId: null,
        salePriceIdr: priceDec.toFixed(2),
        isActive: true,
        effectiveFrom: now,
        createdBy: input.actorUserId,
      })
      .returning();

    await logAudit(
      {
        actorUserId: input.actorUserId,
        action: 'PRODUCT_PRICE_UPDATED',
        entityType: 'product_price',
        entityId: createdPrice.id,
        beforeJson: {
          productName: prod.name,
          previousPriceIdr: prevActive[0]?.salePriceIdr ?? null,
        },
        afterJson: {
          productName: prod.name,
          newPriceIdr: createdPrice.salePriceIdr,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return createdPrice;
  });

  return inserted;
}

export async function listPriceHistoryForOwner(limit = 40) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const rows = await db
    .select({
      id: productPrices.id,
      productId: productPrices.productId,
      productName: products.name,
      sku: products.sku,
      unitCode: productUnits.code,
      salePriceIdr: productPrices.salePriceIdr,
      isActive: productPrices.isActive,
      effectiveFrom: productPrices.effectiveFrom,
      effectiveUntil: productPrices.effectiveUntil,
    })
    .from(productPrices)
    .innerJoin(products, eq(productPrices.productId, products.id))
    .innerJoin(productUnits, eq(productPrices.unitId, productUnits.id))
    .orderBy(desc(productPrices.effectiveFrom))
    .limit(limit);

  return rows.map((r) => ({
    ...r,
    effectiveFrom: r.effectiveFrom.toISOString(),
    effectiveUntil: r.effectiveUntil ? r.effectiveUntil.toISOString() : null,
  }));
}
