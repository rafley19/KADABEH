import { and, asc, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import Decimal from 'decimal.js';
import {
  branches,
  inventory,
  inventoryMovements,
  orderItems,
  productCategories,
  productPrices,
  products,
  productUnitConversions,
  productUnits,
  purchaseItems,
} from '@drizzle/schema';
import { getDb } from '@/lib/db';
import { ensureDatabaseBootstrapped } from '@/lib/db/bootstrap';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '@/lib/utils/errors';
import { logAudit } from './audit.service';
import { ensureBranchInventoryRows } from './inventory.service';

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

export async function updateProductCategory(input: {
  categoryId: string;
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

  const [existing] = await db
    .select()
    .from(productCategories)
    .where(eq(productCategories.id, input.categoryId))
    .limit(1);
  if (!existing) throw new NotFoundError('Kategori produk tidak ditemukan.');

  const nextSlug = slugify(trimmedName);
  const [dup] = await db
    .select({ id: productCategories.id })
    .from(productCategories)
    .where(
      and(
        eq(productCategories.slug, nextSlug),
        ne(productCategories.id, existing.id)
      )
    )
    .limit(1);
  if (dup) {
    throw new ConflictError(
      'CATEGORY_EXISTS',
      `Nama kategori "${trimmedName}" sudah digunakan.`
    );
  }

  const [updated] = await db
    .update(productCategories)
    .set({ name: trimmedName, slug: nextSlug })
    .where(eq(productCategories.id, existing.id))
    .returning();

  await logAudit({
    actorUserId: input.actorUserId,
    action: 'CATEGORY_UPDATED',
    entityType: 'product_category',
    entityId: existing.id,
    beforeJson: { name: existing.name, slug: existing.slug },
    afterJson: { name: updated.name, slug: updated.slug },
    ipAddress: input.ipAddress,
  });

  return updated;
}

export async function deleteProductCategory(input: {
  categoryId: string;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const [existing] = await db
    .select()
    .from(productCategories)
    .where(eq(productCategories.id, input.categoryId))
    .limit(1);
  if (!existing) throw new NotFoundError('Kategori produk tidak ditemukan.');

  const linkedProducts = await db
    .select({ id: products.id, archivedAt: products.archivedAt })
    .from(products)
    .where(eq(products.categoryId, existing.id));

  const activeLinked = linkedProducts.filter((p) => !p.archivedAt);
  if (activeLinked.length > 0) {
    throw new ConflictError(
      'CATEGORY_IN_USE',
      `Kategori "${existing.name}" masih dipakai oleh ${activeLinked.length} produk aktif. Pindahkan produk ke kategori lain terlebih dahulu sebelum menghapus.`
    );
  }

  if (linkedProducts.length > 0) {
    // Only archived products reference it -> hide category cleanly to preserve FK integrity
    await db
      .update(productCategories)
      .set({ isActive: false })
      .where(eq(productCategories.id, existing.id));
  } else {
    await db
      .delete(productCategories)
      .where(eq(productCategories.id, existing.id));
  }

  await logAudit({
    actorUserId: input.actorUserId,
    action: 'CATEGORY_DELETED',
    entityType: 'product_category',
    entityId: existing.id,
    beforeJson: { name: existing.name, slug: existing.slug },
    ipAddress: input.ipAddress,
  });

  return { id: existing.id, name: existing.name, deleted: true };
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
  await ensureBranchInventoryRows(branchId);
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

    // Optional extra units (e.g. gram -> 0.001 kg, tray -> 30 butir, butir -> 1 butir)
    if (input.extraUnits && input.extraUnits.length > 0) {
      const unitRows = await tx
        .select({ id: productUnits.id, code: productUnits.code })
        .from(productUnits);
      const unitCodeById = new Map(unitRows.map((u) => [u.id, u.code]));

      for (const extra of input.extraUnits) {
        if (!extra.unitId) continue;
        const unitCode = unitCodeById.get(extra.unitId);

        if (extra.unitId === input.baseUnitId) {
          if (
            unitCode === 'butir' &&
            extra.salePriceIdr !== undefined &&
            extra.salePriceIdr.trim() !== '' &&
            new Decimal(extra.salePriceIdr).gte(0)
          ) {
            await tx
              .update(productPrices)
              .set({ isActive: false, effectiveUntil: new Date() })
              .where(
                and(
                  eq(productPrices.productId, prod.id),
                  eq(productPrices.unitId, extra.unitId),
                  eq(productPrices.isActive, true)
                )
              );
            await tx.insert(productPrices).values({
              productId: prod.id,
              unitId: extra.unitId,
              branchId: null,
              salePriceIdr: new Decimal(extra.salePriceIdr).toFixed(2),
              isActive: true,
              createdBy: input.actorUserId,
            });
          }
          continue;
        }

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
  sku?: string;
  categoryId?: string;
  baseUnitId?: string;
  description?: string;
  photoUrl?: string;
  isActive?: boolean;
  salePriceIdr?: string;
  costWacIdr?: string;
  stockQtyBase?: string;
  lowStockThresholdBase?: string;
  extraUnits?: Array<{
    unitId: string;
    toBaseMultiplier: string;
    salePriceIdr?: string;
  }>;
  branchId?: string | null;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const [existing] = await db
    .select()
    .from(products)
    .where(and(eq(products.id, input.productId), isNull(products.archivedAt)))
    .limit(1);

  if (!existing) {
    throw new NotFoundError('Produk tidak ditemukan.');
  }

  const nextSku =
    input.sku !== undefined && input.sku.trim() !== ''
      ? input.sku.trim().toUpperCase()
      : existing.sku;

  if (nextSku !== existing.sku) {
    const [dupSku] = await db
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.sku, nextSku), ne(products.id, existing.id)))
      .limit(1);
    if (dupSku) {
      throw new ConflictError('SKU_EXISTS', `SKU "${nextSku}" sudah digunakan produk lain.`);
    }
  }

  const nextBaseUnitId = input.baseUnitId ?? existing.baseUnitId;
  const targetBranchId = await resolveDefaultBranchId(input.branchId);
  const now = new Date();

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(products)
      .set({
        name: input.name !== undefined ? input.name.trim() : existing.name,
        sku: nextSku,
        categoryId: input.categoryId ?? existing.categoryId,
        baseUnitId: nextBaseUnitId,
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

    // Ensure base unit conversion (1:1) stays aligned if baseUnitId changed
    if (nextBaseUnitId !== existing.baseUnitId) {
      await tx
        .update(productUnitConversions)
        .set({ isDefaultSaleUnit: false })
        .where(eq(productUnitConversions.productId, existing.id));

      const [existingBaseConv] = await tx
        .select()
        .from(productUnitConversions)
        .where(
          and(
            eq(productUnitConversions.productId, existing.id),
            eq(productUnitConversions.fromUnitId, nextBaseUnitId)
          )
        )
        .limit(1);

      if (existingBaseConv) {
        await tx
          .update(productUnitConversions)
          .set({ toBaseMultiplier: '1.000000', isDefaultSaleUnit: true })
          .where(eq(productUnitConversions.id, existingBaseConv.id));
      } else {
        await tx.insert(productUnitConversions).values({
          productId: existing.id,
          fromUnitId: nextBaseUnitId,
          toBaseMultiplier: '1.000000',
          isDefaultSaleUnit: true,
        });
      }
    }

    // Update sale price if provided & changed
    if (input.salePriceIdr !== undefined && input.salePriceIdr.trim() !== '') {
      const nextPrice = new Decimal(input.salePriceIdr);
      if (nextPrice.isNegative()) {
        throw new ValidationError('Harga jual tidak boleh negatif.');
      }
      const [currentPriceRow] = await tx
        .select()
        .from(productPrices)
        .where(
          and(
            eq(productPrices.productId, existing.id),
            eq(productPrices.unitId, nextBaseUnitId),
            eq(productPrices.isActive, true)
          )
        )
        .orderBy(desc(productPrices.effectiveFrom))
        .limit(1);

      const priceChanged =
        !currentPriceRow ||
        !new Decimal(currentPriceRow.salePriceIdr).equals(nextPrice);

      if (priceChanged) {
        await tx
          .update(productPrices)
          .set({ isActive: false, effectiveUntil: now })
          .where(
            and(
              eq(productPrices.productId, existing.id),
              eq(productPrices.unitId, nextBaseUnitId),
              eq(productPrices.isActive, true)
            )
          );
        await tx.insert(productPrices).values({
          productId: existing.id,
          unitId: nextBaseUnitId,
          branchId: null,
          salePriceIdr: nextPrice.toFixed(2),
          isActive: true,
          effectiveFrom: now,
          createdBy: input.actorUserId,
        });
      }
    }

    // Update extra unit conversions & prices if submitted
    if (input.extraUnits !== undefined) {
      const unitRows = await tx
        .select({ id: productUnits.id, code: productUnits.code })
        .from(productUnits);
      const unitCodeById = new Map(unitRows.map((u) => [u.id, u.code]));

      await tx
        .delete(productUnitConversions)
        .where(
          and(
            eq(productUnitConversions.productId, existing.id),
            ne(productUnitConversions.fromUnitId, nextBaseUnitId)
          )
        );

      for (const extra of input.extraUnits) {
        if (!extra.unitId) continue;
        const unitCode = unitCodeById.get(extra.unitId);

        if (extra.unitId === nextBaseUnitId) {
          if (
            unitCode === 'butir' &&
            extra.salePriceIdr !== undefined &&
            extra.salePriceIdr.trim() !== '' &&
            new Decimal(extra.salePriceIdr).gte(0)
          ) {
            const extraPrice = new Decimal(extra.salePriceIdr);
            await tx
              .update(productPrices)
              .set({ isActive: false, effectiveUntil: now })
              .where(
                and(
                  eq(productPrices.productId, existing.id),
                  eq(productPrices.unitId, extra.unitId),
                  eq(productPrices.isActive, true)
                )
              );
            await tx.insert(productPrices).values({
              productId: existing.id,
              unitId: extra.unitId,
              branchId: null,
              salePriceIdr: extraPrice.toFixed(2),
              isActive: true,
              effectiveFrom: now,
              createdBy: input.actorUserId,
            });
          }
          continue;
        }

        const mult = new Decimal(extra.toBaseMultiplier || 0);
        if (mult.lte(0)) {
          throw new ValidationError('Nilai konversi satuan tambahan harus lebih dari 0.');
        }
        await tx
          .insert(productUnitConversions)
          .values({
            productId: existing.id,
            fromUnitId: extra.unitId,
            toBaseMultiplier: mult.toFixed(6),
            isDefaultSaleUnit: false,
          })
          .onConflictDoNothing();

        if (extra.salePriceIdr !== undefined && extra.salePriceIdr.trim() !== '') {
          const extraPrice = new Decimal(extra.salePriceIdr);
          if (extraPrice.gte(0)) {
            await tx
              .update(productPrices)
              .set({ isActive: false, effectiveUntil: now })
              .where(
                and(
                  eq(productPrices.productId, existing.id),
                  eq(productPrices.unitId, extra.unitId),
                  eq(productPrices.isActive, true)
                )
              );
            await tx.insert(productPrices).values({
              productId: existing.id,
              unitId: extra.unitId,
              branchId: null,
              salePriceIdr: extraPrice.toFixed(2),
              isActive: true,
              effectiveFrom: now,
              createdBy: input.actorUserId,
            });
          }
        }
      }
    }

    // Update inventory (stock, WAC cost, low threshold) atomically if any submitted
    if (
      input.stockQtyBase !== undefined ||
      input.costWacIdr !== undefined ||
      input.lowStockThresholdBase !== undefined
    ) {
      const locked = await tx.execute(
        sql`SELECT id, qty_on_hand_base, wac_cost_per_base_unit_idr, low_stock_threshold_base
            FROM inventory
            WHERE branch_id = ${targetBranchId} AND product_id = ${existing.id}
            FOR UPDATE`
      );
      const invRow = locked.rows[0] as
        | {
            id: string;
            qty_on_hand_base: string;
            wac_cost_per_base_unit_idr: string;
            low_stock_threshold_base: string;
          }
        | undefined;

      const prevQty = new Decimal(invRow?.qty_on_hand_base ?? '0');
      const prevWac = new Decimal(invRow?.wac_cost_per_base_unit_idr ?? '0');
      const prevThresh = new Decimal(invRow?.low_stock_threshold_base ?? '5');

      const nextQty =
        input.stockQtyBase !== undefined && input.stockQtyBase.trim() !== ''
          ? new Decimal(input.stockQtyBase)
          : prevQty;
      const nextWac =
        input.costWacIdr !== undefined && input.costWacIdr.trim() !== ''
          ? new Decimal(input.costWacIdr)
          : prevWac;
      const nextThresh =
        input.lowStockThresholdBase !== undefined &&
        input.lowStockThresholdBase.trim() !== ''
          ? new Decimal(input.lowStockThresholdBase)
          : prevThresh;

      if (nextQty.isNegative()) {
        throw new ValidationError('Stok produk tidak boleh negatif.');
      }
      if (nextWac.isNegative()) {
        throw new ValidationError('Harga modal (WAC) tidak boleh negatif.');
      }
      if (nextThresh.isNegative()) {
        throw new ValidationError('Batas stok menipis tidak boleh negatif.');
      }

      let inventoryId = invRow?.id;
      if (!inventoryId) {
        const [createdInv] = await tx
          .insert(inventory)
          .values({
            branchId: targetBranchId,
            productId: existing.id,
            qtyOnHandBase: nextQty.toFixed(4),
            wacCostPerBaseUnitIdr: nextWac.toFixed(4),
            lowStockThresholdBase: nextThresh.toFixed(4),
          })
          .returning();
        inventoryId = createdInv.id;
      } else {
        await tx
          .update(inventory)
          .set({
            qtyOnHandBase: nextQty.toFixed(4),
            wacCostPerBaseUnitIdr: nextWac.toFixed(4),
            lowStockThresholdBase: nextThresh.toFixed(4),
            updatedAt: now,
          })
          .where(eq(inventory.id, inventoryId));
      }

      const qtyDelta = nextQty.minus(prevQty);
      if (!qtyDelta.isZero()) {
        await tx.insert(inventoryMovements).values({
          branchId: targetBranchId,
          productId: existing.id,
          inventoryId,
          movementType: 'owner_adjustment',
          qtyDeltaBase: qtyDelta.toFixed(4),
          qtyBeforeBase: prevQty.toFixed(4),
          qtyAfterBase: nextQty.toFixed(4),
          unitCostIdr: nextWac.toFixed(4),
          referenceType: 'owner_product_edit',
          referenceId: existing.id,
          reason: 'Pembaruan stok dari edit produk',
          actorUserId: input.actorUserId,
        });
      }
    }

    await logAudit(
      {
        branchId: targetBranchId,
        actorUserId: input.actorUserId,
        action: 'PRODUCT_UPDATED',
        entityType: 'product',
        entityId: existing.id,
        beforeJson: {
          name: existing.name,
          sku: existing.sku,
          isActive: existing.isActive,
        },
        afterJson: {
          name: row.name,
          sku: row.sku,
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

export async function deleteOrArchiveProduct(input: {
  productId: string;
  actorUserId: string | null;
  ipAddress: string;
}): Promise<{ id: string; name: string; mode: 'deleted' | 'archived' }> {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const [existing] = await db
    .select()
    .from(products)
    .where(and(eq(products.id, input.productId), isNull(products.archivedAt)))
    .limit(1);

  if (!existing) {
    throw new NotFoundError('Produk tidak ditemukan atau sudah dihapus.');
  }

  const [hasOrder, hasPurchase] = await Promise.all([
    db
      .select({ id: orderItems.id })
      .from(orderItems)
      .where(eq(orderItems.productId, existing.id))
      .limit(1),
    db
      .select({ id: purchaseItems.id })
      .from(purchaseItems)
      .where(eq(purchaseItems.productId, existing.id))
      .limit(1),
  ]);

  const hasHistory = hasOrder.length > 0 || hasPurchase.length > 0;
  const now = new Date();

  await db.transaction(async (tx) => {
    if (hasHistory) {
      await tx
        .update(products)
        .set({
          isActive: false,
          archivedAt: now,
          updatedAt: now,
        })
        .where(eq(products.id, existing.id));

      await tx
        .update(productPrices)
        .set({ isActive: false, effectiveUntil: now })
        .where(eq(productPrices.productId, existing.id));
    } else {
      await tx
        .delete(inventoryMovements)
        .where(eq(inventoryMovements.productId, existing.id));
      await tx.delete(inventory).where(eq(inventory.productId, existing.id));
      await tx.delete(products).where(eq(products.id, existing.id));
    }

    await logAudit(
      {
        actorUserId: input.actorUserId,
        action: hasHistory ? 'PRODUCT_ARCHIVED' : 'PRODUCT_DELETED',
        entityType: 'product',
        entityId: existing.id,
        beforeJson: {
          sku: existing.sku,
          name: existing.name,
        },
        reason: hasHistory
          ? 'Produk dihapus dari katalog aktif (histori transaksi tetap dijaga)'
          : 'Produk dihapus permanen karena belum memiliki histori transaksi',
        ipAddress: input.ipAddress,
      },
      tx
    );
  });

  return {
    id: existing.id,
    name: existing.name,
    mode: hasHistory ? 'archived' : 'deleted',
  };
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

export interface PriceHistoryFilters {
  limit?: number;
  year?: number | null;
  month?: number | null;
  productId?: string | null;
  sort?: 'newest' | 'highest' | 'lowest';
}

export async function listPriceHistoryForOwner(
  filters: PriceHistoryFilters = {}
) {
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
    .limit(1000);

  const wibYearMonthFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
  });

  const yearSet = new Set<number>();
  const annotated = rows.map((r) => {
    const ym = wibYearMonthFmt.format(r.effectiveFrom); // "YYYY-MM"
    const wibYear = Number(ym.slice(0, 4));
    const wibMonth = Number(ym.slice(5, 7));
    if (Number.isFinite(wibYear)) yearSet.add(wibYear);
    return { row: r, wibYear, wibMonth };
  });

  const availableYears = Array.from(yearSet).sort((a, b) => b - a);

  let filtered = annotated;
  if (filters.productId) {
    filtered = filtered.filter((x) => x.row.productId === filters.productId);
  }
  if (typeof filters.year === 'number' && Number.isFinite(filters.year)) {
    filtered = filtered.filter((x) => x.wibYear === filters.year);
  }
  if (typeof filters.month === 'number' && Number.isFinite(filters.month)) {
    filtered = filtered.filter((x) => x.wibMonth === filters.month);
  }

  const sortMode = filters.sort ?? 'newest';
  if (sortMode === 'highest') {
    filtered.sort((a, b) => {
      const diff = Number(b.row.salePriceIdr) - Number(a.row.salePriceIdr);
      if (diff !== 0) return diff;
      return b.row.effectiveFrom.getTime() - a.row.effectiveFrom.getTime();
    });
  } else if (sortMode === 'lowest') {
    filtered.sort((a, b) => {
      const diff = Number(a.row.salePriceIdr) - Number(b.row.salePriceIdr);
      if (diff !== 0) return diff;
      return b.row.effectiveFrom.getTime() - a.row.effectiveFrom.getTime();
    });
  } else {
    filtered.sort(
      (a, b) => b.row.effectiveFrom.getTime() - a.row.effectiveFrom.getTime()
    );
  }

  const maxItems = filters.limit ?? 200;
  const totalFiltered = filtered.length;
  const items = filtered.slice(0, maxItems).map(({ row }) => ({
    ...row,
    effectiveFrom: row.effectiveFrom.toISOString(),
    effectiveUntil: row.effectiveUntil
      ? row.effectiveUntil.toISOString()
      : null,
  }));

  return {
    items,
    availableYears,
    totalFiltered,
  };
}

export async function deletePriceHistoryEntries(input: {
  priceIds: string[];
  actorUserId: string | null;
  ipAddress: string;
}): Promise<{ deletedCount: number; protectedCount: number }> {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const uniqueIds = Array.from(new Set(input.priceIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    throw new ValidationError('Pilih minimal 1 riwayat harga untuk dihapus.');
  }

  const targetRows = await db
    .select({
      id: productPrices.id,
      productId: productPrices.productId,
      unitId: productPrices.unitId,
      isActive: productPrices.isActive,
    })
    .from(productPrices)
    .where(inArray(productPrices.id, uniqueIds));

  if (targetRows.length === 0) {
    throw new NotFoundError('Riwayat perubahan harga tidak ditemukan.');
  }

  const affectedProductIds = Array.from(
    new Set(targetRows.map((r) => r.productId))
  );

  const allProductPriceRows = await db
    .select({
      id: productPrices.id,
      productId: productPrices.productId,
      unitId: productPrices.unitId,
      isActive: productPrices.isActive,
      effectiveFrom: productPrices.effectiveFrom,
    })
    .from(productPrices)
    .where(inArray(productPrices.productId, affectedProductIds))
    .orderBy(desc(productPrices.effectiveFrom));

  const selectedSet = new Set(targetRows.map((r) => r.id));
  const groups = new Map<string, (typeof allProductPriceRows)[number][]>();
  for (const row of allProductPriceRows) {
    const key = `${row.productId}:${row.unitId}`;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }

  const deletableIds: string[] = [];
  const promoteToActiveIds: string[] = [];
  let protectedCount = 0;

  for (const rows of groups.values()) {
    const toDelete = rows.filter((r) => selectedSet.has(r.id));
    if (toDelete.length === 0) continue;

    const remaining = rows.filter((r) => !selectedSet.has(r.id));

    if (remaining.length === 0) {
      // Protect the sole/active price entry so product sale price never drops to Rp 0
      const keepRow = toDelete.find((r) => r.isActive) ?? toDelete[0];
      protectedCount += 1;
      for (const r of toDelete) {
        if (r.id !== keepRow.id) {
          deletableIds.push(r.id);
        }
      }
      if (!keepRow.isActive) {
        promoteToActiveIds.push(keepRow.id);
      }
    } else {
      for (const r of toDelete) {
        deletableIds.push(r.id);
      }
      const stillHasActive = remaining.some((r) => r.isActive);
      if (!stillHasActive) {
        // remaining is already sorted desc(effectiveFrom)
        promoteToActiveIds.push(remaining[0].id);
      }
    }
  }

  if (deletableIds.length === 0) {
    throw new ConflictError(
      'ACTIVE_PRICE_PROTECTED',
      'Baris yang dipilih adalah satu-satunya harga aktif produk sehingga tidak dapat dihapus agar harga jual tidak menjadi Rp 0. Ubah harga produk terlebih dahulu atau pilih baris berstatus Riwayat.'
    );
  }

  await db.transaction(async (tx) => {
    await tx
      .delete(productPrices)
      .where(inArray(productPrices.id, deletableIds));

    if (promoteToActiveIds.length > 0) {
      await tx
        .update(productPrices)
        .set({ isActive: true, effectiveUntil: null })
        .where(inArray(productPrices.id, promoteToActiveIds));
    }

    await logAudit(
      {
        actorUserId: input.actorUserId,
        action: 'PRODUCT_PRICE_HISTORY_DELETED',
        entityType: 'product_price',
        entityId: deletableIds[0],
        afterJson: {
          deletedCount: deletableIds.length,
          protectedCount,
          deletedIds: deletableIds,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );
  });

  return {
    deletedCount: deletableIds.length,
    protectedCount,
  };
}
