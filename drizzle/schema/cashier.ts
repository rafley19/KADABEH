import {
  index,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  branches,
  employeeProfiles,
  locationVerificationLogs,
  users,
} from './auth';

export const cashierSessions = pgTable(
  'cashier_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionNumber: text('session_number').notNull().unique(),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    authenticatorUserId: uuid('authenticator_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    authMethod: text('auth_method').notNull(), // 'owner_pin' | 'branch_employee_pin'
    currentPicEmployeeId: uuid('current_pic_employee_id')
      .notNull()
      .references(() => employeeProfiles.id, { onDelete: 'restrict' }),
    locationLogId: uuid('location_log_id').references(
      () => locationVerificationLogs.id,
      { onDelete: 'set null' }
    ),
    openingCashIdr: numeric('opening_cash_idr', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    deviceInfo: text('device_info').notNull().default(''),
    status: text('status').notNull().default('open'), // 'open' | 'closed'
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    branchStatusIdx: index('idx_cashier_sessions_branch_status').on(
      table.branchId,
      table.status
    ),
  })
);

export const cashierSessionMembers = pgTable(
  'cashier_session_members',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    cashierSessionId: uuid('cashier_session_id')
      .notNull()
      .references(() => cashierSessions.id, { onDelete: 'restrict' }),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employeeProfiles.id, { onDelete: 'restrict' }),
    assignedByUserId: uuid('assigned_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    changeReason: text('change_reason').notNull().default(''),
  },
  (table) => ({
    sessionIdx: index('idx_cashier_session_members_session').on(
      table.cashierSessionId
    ),
  })
);
