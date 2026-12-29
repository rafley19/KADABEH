import {
  boolean,
  index,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { branches, employeeProfiles, users } from './auth';
import { cashierSessions } from './cashier';

export const expenseCategories = pgTable('expense_categories', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull().unique(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const expenses = pgTable(
  'expenses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => expenseCategories.id, { onDelete: 'restrict' }),
    amountIdr: numeric('amount_idr', { precision: 14, scale: 2 }).notNull(),
    expenseDate: timestamp('expense_date', { withTimezone: true })
      .defaultNow()
      .notNull(),
    paymentMethod: text('payment_method').notNull().default('cash'),
    notes: text('notes').notNull().default(''),
    proofUrl: text('proof_url').notNull().default(''),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    branchDateIdx: index('idx_expenses_branch_date').on(
      table.branchId,
      table.expenseDate
    ),
  })
);

export const cashClosings = pgTable(
  'cash_closings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    cashierSessionId: uuid('cashier_session_id').references(
      () => cashierSessions.id,
      { onDelete: 'restrict' }
    ),
    picEmployeeId: uuid('pic_employee_id').references(() => employeeProfiles.id, {
      onDelete: 'restrict',
    }),
    closedByUserId: uuid('closed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    openingCashIdr: numeric('opening_cash_idr', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    cashSalesIdr: numeric('cash_sales_idr', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    nonCashSalesIdr: numeric('non_cash_sales_idr', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    cashExpensesIdr: numeric('cash_expenses_idr', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    cashRefundsIdr: numeric('cash_refunds_idr', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    expectedCashIdr: numeric('expected_cash_idr', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    actualCashIdr: numeric('actual_cash_idr', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    varianceIdr: numeric('variance_idr', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    notes: text('notes').notNull().default(''),
    closedAt: timestamp('closed_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    branchClosedIdx: index('idx_cash_closings_branch_closed').on(
      table.branchId,
      table.closedAt
    ),
  })
);

export const cashClosingDetails = pgTable('cash_closing_details', {
  id: uuid('id').defaultRandom().primaryKey(),
  cashClosingId: uuid('cash_closing_id')
    .notNull()
    .references(() => cashClosings.id, { onDelete: 'cascade' }),
  lineType: text('line_type').notNull(),
  label: text('label').notNull(),
  amountIdr: numeric('amount_idr', { precision: 14, scale: 2 }).notNull(),
  referenceId: uuid('reference_id'),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    branchId: uuid('branch_id').references(() => branches.id, {
      onDelete: 'set null',
    }),
    actorUserId: uuid('actor_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    picEmployeeId: uuid('pic_employee_id').references(() => employeeProfiles.id, {
      onDelete: 'set null',
    }),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull().default(''),
    beforeJson: jsonb('before_json'),
    afterJson: jsonb('after_json'),
    reason: text('reason').notNull().default(''),
    ipAddress: text('ip_address').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    createdIdx: index('idx_audit_logs_created').on(table.createdAt),
    actionIdx: index('idx_audit_logs_action').on(table.action),
  })
);

export const appSettings = pgTable('app_settings', {
  id: uuid('id').defaultRandom().primaryKey(),
  key: text('key').notNull().unique(),
  valueJson: jsonb('value_json').notNull(),
  updatedBy: uuid('updated_by').references(() => users.id, {
    onDelete: 'set null',
  }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const receiptSettings = pgTable('receipt_settings', {
  id: uuid('id').defaultRandom().primaryKey(),
  branchId: uuid('branch_id').references(() => branches.id, {
    onDelete: 'cascade',
  }),
  businessName: text('business_name').notNull().default('KANDANG AYAM BABEH'),
  logoUrl: text('logo_url').notNull().default(''),
  showLogo: boolean('show_logo').notNull().default(false),
  address: text('address').notNull().default(''),
  phone: text('phone').notNull().default(''),
  footerMessage: text('footer_message')
    .notNull()
    .default(
      'Terima kasih telah berbelanja. Simpan struk ini sebagai bukti transaksi.'
    ),
  paperWidthMm: text('paper_width_mm').notNull().default('58'), // '58' | '80'
  updatedBy: uuid('updated_by').references(() => users.id, {
    onDelete: 'set null',
  }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
