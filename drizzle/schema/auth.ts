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
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

export const branches = pgTable('branches', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  address: text('address').notNull().default(''),
  phone: text('phone').notNull().default(''),
  latitude: numeric('latitude', { precision: 10, scale: 7 }).notNull(),
  longitude: numeric('longitude', { precision: 10, scale: 7 }).notNull(),
  radiusMeters: integer('radius_meters').notNull().default(50),
  maxGpsAccuracyMeters: integer('max_gps_accuracy_meters').notNull().default(600),
  allowNegativeStock: boolean('allow_negative_stock').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  fullName: text('full_name').notNull(),
  email: text('email').unique(),
  passwordHash: text('password_hash'),
  role: text('role').notNull().default('employee'), // 'owner' | 'employee'
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const employeeProfiles = pgTable(
  'employee_profiles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    displayName: text('display_name').notNull(),
    phone: text('phone').notNull().default(''),
    joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow().notNull(),
    notes: text('notes').notNull().default(''),
    isActive: boolean('is_active').notNull().default(true),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    branchActiveIdx: index('idx_employee_profiles_branch_active').on(
      table.branchId,
      table.isActive
    ),
  })
);

export const userBranchAssignments = pgTable(
  'user_branch_assignments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    isPrimary: boolean('is_primary').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    userBranchUq: uniqueIndex('uq_user_branch_assignment').on(
      table.userId,
      table.branchId
    ),
  })
);

export const accessPins = pgTable(
  'access_pins',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    pinType: text('pin_type').notNull(), // 'owner' | 'branch_employee'
    branchId: uuid('branch_id').references(() => branches.id, {
      onDelete: 'cascade',
    }),
    ownerUserId: uuid('owner_user_id').references(() => users.id, {
      onDelete: 'cascade',
    }),
    pinHash: text('pin_hash').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    rotatedAt: timestamp('rotated_at', { withTimezone: true }).defaultNow().notNull(),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    pinTypeActiveIdx: index('idx_access_pins_type_active').on(
      table.pinType,
      table.isActive
    ),
  })
);

export const locationVerificationLogs = pgTable(
  'location_verification_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    authenticatorUserId: uuid('authenticator_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    pinId: uuid('pin_id').references(() => accessPins.id, { onDelete: 'set null' }),
    latitude: numeric('latitude', { precision: 10, scale: 7 }),
    longitude: numeric('longitude', { precision: 10, scale: 7 }),
    accuracyMeters: numeric('accuracy_meters', { precision: 10, scale: 2 }),
    distanceMeters: numeric('distance_meters', { precision: 10, scale: 2 }),
    radiusLimitMeters: integer('radius_limit_meters').notNull(),
    status: text('status').notNull(), // 'passed' | 'out_of_radius' | 'inaccurate_gps' | 'permission_denied' | 'unavailable' | 'suspicious'
    ipAddress: text('ip_address').notNull().default(''),
    userAgent: text('user_agent').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    branchCreatedIdx: index('idx_location_logs_branch_created').on(
      table.branchId,
      table.createdAt
    ),
  })
);

export const pinAttemptLogs = pgTable(
  'pin_attempt_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ipAddress: text('ip_address').notNull(),
    branchId: uuid('branch_id').references(() => branches.id, {
      onDelete: 'set null',
    }),
    attemptType: text('attempt_type').notNull(), // 'pin' | 'owner_email'
    success: boolean('success').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    ipCreatedIdx: index('idx_pin_attempt_ip_created').on(
      table.ipAddress,
      table.createdAt
    ),
  })
);

export const authSessions = pgTable(
  'auth_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tokenHash: text('token_hash').notNull().unique(),
    sessionKind: text('session_kind').notNull(), // 'owner_full' | 'owner_cashier' | 'employee_cashier' | 'owner_pin_challenge' | 'employee_pin_challenge' | 'employee_location_passed'
    authenticatorUserId: uuid('authenticator_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    branchId: uuid('branch_id').references(() => branches.id, {
      onDelete: 'restrict',
    }),
    cashierSessionId: uuid('cashier_session_id'),
    locationLogId: uuid('location_log_id').references(
      (): AnyPgColumn => locationVerificationLogs.id,
      { onDelete: 'set null' }
    ),
    pinId: uuid('pin_id').references(() => accessPins.id, {
      onDelete: 'set null',
    }),
    ipAddress: text('ip_address').notNull().default(''),
    userAgent: text('user_agent').notNull().default(''),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    kindExpiresIdx: index('idx_auth_sessions_kind_expires').on(
      table.sessionKind,
      table.expiresAt
    ),
  })
);
