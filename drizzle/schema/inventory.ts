import {
  boolean,
  index,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { branches, employeeProfiles, users } from './auth';
import { products, productUnits } from './catalog';

export const inventory = pgTable(
  'inventory',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    qtyOnHandBase: numeric('qty_on_hand_base', { precision: 14, scale: 4 })
      .notNull()
      .default('0.0000'),
    wacCostPerBaseUnitIdr: numeric('wac_cost_per_base_unit_idr', {
      precision: 14,
      scale: 4,
    })
      .notNull()
      .default('0.0000'),
    lowStockThresholdBase: numeric('low_stock_threshold_base', {
      precision: 14,
      scale: 4,
    })
      .notNull()
      .default('5.0000'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    branchProductUq: uniqueIndex('uq_inventory_branch_product').on(
      table.branchId,
      table.productId
    ),
  })
);

export const inventoryMovements = pgTable(
  'inventory_movements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    inventoryId: uuid('inventory_id')
      .notNull()
      .references(() => inventory.id, { onDelete: 'restrict' }),
    movementType: text('movement_type').notNull(), // purchase_in | sale_out | order_cancel | revision_delta | return_in | damaged_out | expired_out | owner_adjustment | transfer_in | transfer_out
    qtyDeltaBase: numeric('qty_delta_base', { precision: 14, scale: 4 }).notNull(),
    qtyBeforeBase: numeric('qty_before_base', { precision: 14, scale: 4 }).notNull(),
    qtyAfterBase: numeric('qty_after_base', { precision: 14, scale: 4 }).notNull(),
    unitCostIdr: numeric('unit_cost_idr', { precision: 14, scale: 4 })
      .notNull()
      .default('0.0000'),
    referenceType: text('reference_type').notNull().default('manual'),
    referenceId: uuid('reference_id'),
    reason: text('reason').notNull().default(''),
    actorUserId: uuid('actor_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    picEmployeeId: uuid('pic_employee_id').references(() => employeeProfiles.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    branchCreatedIdx: index('idx_inv_movements_branch_created').on(
      table.branchId,
      table.createdAt
    ),
  })
);

export const suppliers = pgTable('suppliers', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  phone: text('phone').notNull().default(''),
  contactPerson: text('contact_person').notNull().default(''),
  address: text('address').notNull().default(''),
  notes: text('notes').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const purchases = pgTable(
  'purchases',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    purchaseNumber: text('purchase_number').notNull().unique(),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => suppliers.id, { onDelete: 'restrict' }),
    purchaseDate: timestamp('purchase_date', { withTimezone: true })
      .defaultNow()
      .notNull(),
    subtotalIdr: numeric('subtotal_idr', { precision: 14, scale: 2 }).notNull(),
    totalIdr: numeric('total_idr', { precision: 14, scale: 2 }).notNull(),
    paymentMethod: text('payment_method').notNull().default('cash'),
    paymentStatus: text('payment_status').notNull().default('unpaid'), // unpaid | partial | paid
    receiveStatus: text('receive_status').notNull().default('pending'), // pending | received | cancelled
    receivedAt: timestamp('received_at', { withTimezone: true }),
    proofUrl: text('proof_url').notNull().default(''),
    notes: text('notes').notNull().default(''),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    branchDateIdx: index('idx_purchases_branch_date').on(
      table.branchId,
      table.purchaseDate
    ),
  })
);

export const purchaseItems = pgTable(
  'purchase_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    purchaseId: uuid('purchase_id')
      .notNull()
      .references(() => purchases.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    unitId: uuid('unit_id')
      .notNull()
      .references(() => productUnits.id, { onDelete: 'restrict' }),
    qtyInput: numeric('qty_input', { precision: 14, scale: 4 }).notNull(),
    qtyBase: numeric('qty_base', { precision: 14, scale: 4 }).notNull(),
    unitCostInputIdr: numeric('unit_cost_input_idr', {
      precision: 14,
      scale: 2,
    }).notNull(),
    unitCostBaseIdr: numeric('unit_cost_base_idr', {
      precision: 14,
      scale: 4,
    }).notNull(),
    lineTotalIdr: numeric('line_total_idr', { precision: 14, scale: 2 }).notNull(),
  },
  (table) => ({
    purchaseIdx: index('idx_purchase_items_purchase').on(table.purchaseId),
  })
);
