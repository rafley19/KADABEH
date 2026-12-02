import {
  boolean,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { branches, users } from './auth';

export const productCategories = pgTable('product_categories', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull().unique(),
  slug: text('slug').notNull().unique(),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const productUnits = pgTable('product_units', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: text('code').notNull().unique(), // kg, gram, butir, ikat, pack, ekor, tray
  name: text('name').notNull(),
  allowDecimal: boolean('allow_decimal').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const products = pgTable(
  'products',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sku: text('sku').notNull().unique(),
    name: text('name').notNull(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => productCategories.id, { onDelete: 'restrict' }),
    baseUnitId: uuid('base_unit_id')
      .notNull()
      .references(() => productUnits.id, { onDelete: 'restrict' }),
    description: text('description').notNull().default(''),
    photoUrl: text('photo_url').notNull().default(''),
    isActive: boolean('is_active').notNull().default(true),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    catActiveIdx: index('idx_products_category_active').on(
      table.categoryId,
      table.isActive
    ),
  })
);

export const productUnitConversions = pgTable(
  'product_unit_conversions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    fromUnitId: uuid('from_unit_id')
      .notNull()
      .references(() => productUnits.id, { onDelete: 'restrict' }),
    toBaseMultiplier: numeric('to_base_multiplier', {
      precision: 14,
      scale: 6,
    }).notNull(),
    isDefaultSaleUnit: boolean('is_default_sale_unit').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    prodUnitUq: uniqueIndex('uq_product_unit_conversion').on(
      table.productId,
      table.fromUnitId
    ),
  })
);

export const productPrices = pgTable(
  'product_prices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    unitId: uuid('unit_id')
      .notNull()
      .references(() => productUnits.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id').references(() => branches.id, {
      onDelete: 'cascade',
    }),
    salePriceIdr: numeric('sale_price_idr', { precision: 14, scale: 2 }).notNull(),
    isActive: boolean('is_active').notNull().default(true),
    effectiveFrom: timestamp('effective_from', { withTimezone: true })
      .defaultNow()
      .notNull(),
    effectiveUntil: timestamp('effective_until', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    prodActiveIdx: index('idx_product_prices_prod_active').on(
      table.productId,
      table.isActive
    ),
  })
);
