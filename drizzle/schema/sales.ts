import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { branches, employeeProfiles, users } from './auth';
import { cashierSessions } from './cashier';
import { products, productUnits } from './catalog';

export const discounts = pgTable('discounts', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  code: text('code').notNull().unique(),
  discountType: text('discount_type').notNull(), // 'fixed' | 'percentage'
  value: numeric('value', { precision: 14, scale: 2 }).notNull(),
  targetProductId: uuid('target_product_id').references(() => products.id, {
    onDelete: 'set null',
  }),
  minQtyBase: numeric('min_qty_base', { precision: 14, scale: 4 }),
  maxUses: integer('max_uses'),
  usedCount: integer('used_count').notNull().default(0),
  startsAt: timestamp('starts_at', { withTimezone: true }),
  endsAt: timestamp('ends_at', { withTimezone: true }),
  isActive: boolean('is_active').notNull().default(true),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  createdBy: uuid('created_by').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderNumber: text('order_number').notNull().unique(),
    rootOrderId: uuid('root_order_id').references((): AnyPgColumn => orders.id, {
      onDelete: 'restrict',
    }),
    parentOrderId: uuid('parent_order_id').references(
      (): AnyPgColumn => orders.id,
      { onDelete: 'restrict' }
    ),
    revisionSequence: integer('revision_sequence').notNull().default(0),
    isFinalActive: boolean('is_final_active').notNull().default(true),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    cashierSessionId: uuid('cashier_session_id')
      .notNull()
      .references(() => cashierSessions.id, { onDelete: 'restrict' }),
    picEmployeeId: uuid('pic_employee_id')
      .notNull()
      .references(() => employeeProfiles.id, { onDelete: 'restrict' }),
    authenticatorUserId: uuid('authenticator_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    orderStatus: text('order_status').notNull().default('completed'), // draft | completed | cancelled | superseded
    paymentStatus: text('payment_status').notNull().default('paid'), // unpaid | waiting_verification | paid | failed | refunded
    subtotalIdr: numeric('subtotal_idr', { precision: 14, scale: 2 }).notNull(),
    discountId: uuid('discount_id').references(() => discounts.id, {
      onDelete: 'set null',
    }),
    discountCodeSnapshot: text('discount_code_snapshot').notNull().default(''),
    discountTypeSnapshot: text('discount_type_snapshot').notNull().default(''),
    discountValueSnapshot: numeric('discount_value_snapshot', {
      precision: 14,
      scale: 2,
    })
      .notNull()
      .default('0.00'),
    discountAmountIdr: numeric('discount_amount_idr', {
      precision: 14,
      scale: 2,
    })
      .notNull()
      .default('0.00'),
    totalIdr: numeric('total_idr', { precision: 14, scale: 2 }).notNull(),
    totalCogsIdr: numeric('total_cogs_idr', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    cancelReason: text('cancel_reason').notNull().default(''),
    notes: text('notes').notNull().default(''),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    branchFinalCreatedIdx: index('idx_orders_branch_final_created').on(
      table.branchId,
      table.isFinalActive,
      table.createdAt
    ),
    rootOrderIdx: index('idx_orders_root').on(table.rootOrderId),
  })
);

export const orderItems = pgTable(
  'order_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    unitId: uuid('unit_id')
      .notNull()
      .references(() => productUnits.id, { onDelete: 'restrict' }),
    productNameSnapshot: text('product_name_snapshot').notNull(),
    skuSnapshot: text('sku_snapshot').notNull(),
    unitCodeSnapshot: text('unit_code_snapshot').notNull(),
    qtyInput: numeric('qty_input', { precision: 14, scale: 4 }).notNull(),
    qtyBase: numeric('qty_base', { precision: 14, scale: 4 }).notNull(),
    unitPriceSnapshotIdr: numeric('unit_price_snapshot_idr', {
      precision: 14,
      scale: 2,
    }).notNull(),
    unitCostWacSnapshotIdr: numeric('unit_cost_wac_snapshot_idr', {
      precision: 14,
      scale: 4,
    })
      .notNull()
      .default('0.0000'),
    lineSubtotalIdr: numeric('line_subtotal_idr', {
      precision: 14,
      scale: 2,
    }).notNull(),
    discountId: uuid('discount_id').references(() => discounts.id, {
      onDelete: 'set null',
    }),
    discountCodeSnapshot: text('discount_code_snapshot').notNull().default(''),
    discountAmountIdr: numeric('discount_amount_idr', {
      precision: 14,
      scale: 2,
    })
      .notNull()
      .default('0.00'),
    lineCogsIdr: numeric('line_cogs_idr', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
  },
  (table) => ({
    orderIdx: index('idx_order_items_order').on(table.orderId),
  })
);

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    paymentMethod: text('payment_method').notNull(), // cash | bank_transfer | qris
    amountDueIdr: numeric('amount_due_idr', { precision: 14, scale: 2 }).notNull(),
    amountReceivedIdr: numeric('amount_received_idr', {
      precision: 14,
      scale: 2,
    }).notNull(),
    changeIdr: numeric('change_idr', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    paymentStatus: text('payment_status').notNull().default('paid'),
    proofUrl: text('proof_url').notNull().default(''),
    verifiedByUserId: uuid('verified_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    orderIdx: index('idx_payments_order').on(table.orderId),
  })
);

export const paymentAdjustments = pgTable(
  'payment_adjustments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    rootOrderId: uuid('root_order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    sourceOrderId: uuid('source_order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    revisedOrderId: uuid('revised_order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    adjustmentType: text('adjustment_type').notNull(), // refund | additional_payment | no_change | other
    paymentMethod: text('payment_method').notNull().default('cash'),
    deltaAmountIdr: numeric('delta_amount_idr', {
      precision: 14,
      scale: 2,
    }).notNull(),
    status: text('status').notNull().default('pending'), // pending | settled | cancelled
    reason: text('reason').notNull().default(''),
    settledByUserId: uuid('settled_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    settledAt: timestamp('settled_at', { withTimezone: true }),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    rootIdx: index('idx_payment_adjustments_root').on(table.rootOrderId),
  })
);

export const transactionIssueReports = pgTable(
  'transaction_issue_reports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    rootOrderId: uuid('root_order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    reasonCategory: text('reason_category').notNull(),
    description: text('description').notNull().default(''),
    status: text('status').notNull().default('open'), // open | revised | resolved_by_owner
    reportedByPicId: uuid('reported_by_pic_id').references(
      () => employeeProfiles.id,
      { onDelete: 'set null' }
    ),
    reportedByUserId: uuid('reported_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    branchStatusIdx: index('idx_issue_reports_branch_status').on(
      table.branchId,
      table.status
    ),
  })
);

export const transactionRevisions = pgTable('transaction_revisions', {
  id: uuid('id').defaultRandom().primaryKey(),
  issueReportId: uuid('issue_report_id').references(
    () => transactionIssueReports.id,
    { onDelete: 'set null' }
  ),
  rootOrderId: uuid('root_order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'restrict' }),
  previousOrderId: uuid('previous_order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'restrict' }),
  revisedOrderId: uuid('revised_order_id')
    .notNull()
    .unique()
    .references(() => orders.id, { onDelete: 'restrict' }),
  revisionNumber: integer('revision_number').notNull(),
  stockDeltaSummaryJson: jsonb('stock_delta_summary_json').notNull().default([]),
  paymentDeltaIdr: numeric('payment_delta_idr', {
    precision: 14,
    scale: 2,
  }).notNull(),
  createdByPicId: uuid('created_by_pic_id').references(
    () => employeeProfiles.id,
    { onDelete: 'set null' }
  ),
  createdByUserId: uuid('created_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  reason: text('reason').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const discountUsages = pgTable(
  'discount_usages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    discountId: uuid('discount_id')
      .notNull()
      .references(() => discounts.id, { onDelete: 'restrict' }),
    rootOrderId: uuid('root_order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    discountAmountIdr: numeric('discount_amount_idr', {
      precision: 14,
      scale: 2,
    }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    discountRootUq: uniqueIndex('uq_discount_usage_root').on(
      table.discountId,
      table.rootOrderId
    ),
  })
);
