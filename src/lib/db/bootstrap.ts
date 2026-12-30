import fs from 'node:fs/promises';
import path from 'node:path';
import { and, asc, eq, isNull } from 'drizzle-orm';
import {
  accessPins,
  authSessions,
  branches,
  cashierSessionMembers,
  cashierSessions,
  employeeProfiles,
  expenseCategories,
  orders,
  productCategories,
  productUnits,
  receiptSettings,
  userBranchAssignments,
  users,
} from '@drizzle/schema';
import { hashSecret, verifySecret } from '@/lib/auth/crypto';
import { getDb, getPool } from './index';

let bootstrapPromise: Promise<void> | null = null;

async function runInitialMigrationIfNeeded(): Promise<void> {
  const pool = getPool();
  const check = await pool.query<{ exists: boolean }>(
    `SELECT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'receipt_settings'
    ) AS exists`
  );

  if (check.rows[0]?.exists) {
    // Idempotent upgrade: ensure cashier_sessions allows 'owner_direct' auth_method
    const constraintCheck = await pool.query<{ ok: boolean }>(
      `SELECT COALESCE(pg_get_constraintdef(c.oid), '') LIKE '%owner_direct%' AS ok
       FROM pg_constraint c
       JOIN pg_class t ON c.conrelid = t.oid
       WHERE t.relname = 'cashier_sessions'
         AND c.conname = 'cashier_sessions_auth_method_check'
       LIMIT 1`
    );
    if (constraintCheck.rows.length > 0 && !constraintCheck.rows[0]?.ok) {
      await pool.query(`
        ALTER TABLE cashier_sessions DROP CONSTRAINT IF EXISTS cashier_sessions_auth_method_check;
        ALTER TABLE cashier_sessions ADD CONSTRAINT cashier_sessions_auth_method_check
          CHECK (auth_method IN ('owner_pin', 'branch_employee_pin', 'owner_direct'));
      `);
    }
    // Idempotent upgrade: ensure employee_profiles has archived_at for resigned/deleted staff
    await pool.query(
      `ALTER TABLE employee_profiles ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;`
    );
    // Idempotent upgrade: ensure per-item discount columns exist on discounts & order_items
    await pool.query(`
      ALTER TABLE discounts
        ADD COLUMN IF NOT EXISTS target_product_id UUID REFERENCES products(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS min_qty_base NUMERIC(14,4);
      ALTER TABLE order_items
        ADD COLUMN IF NOT EXISTS discount_id UUID REFERENCES discounts(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS discount_code_snapshot TEXT NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS discount_amount_idr NUMERIC(14,2) NOT NULL DEFAULT 0.00;
    `);
    // Upgrade legacy overly-strict GPS defaults (3m radius / 25m accuracy) so desktop Wi-Fi & mobile GPS work reliably
    await pool.query(`
      UPDATE branches SET radius_meters = 50 WHERE radius_meters <= 3;
      UPDATE branches SET max_gps_accuracy_meters = 600 WHERE max_gps_accuracy_meters <= 25;
    `);
    return;
  }

  const sqlPath = path.join(
    process.cwd(),
    'drizzle',
    'migrations',
    '0001_initial_schema.sql'
  );
  const ddl = await fs.readFile(sqlPath, 'utf-8');
  await pool.query(ddl);
  await pool.query(`
    ALTER TABLE discounts
      ADD COLUMN IF NOT EXISTS target_product_id UUID REFERENCES products(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS min_qty_base NUMERIC(14,4);
    ALTER TABLE order_items
      ADD COLUMN IF NOT EXISTS discount_id UUID REFERENCES discounts(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS discount_code_snapshot TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS discount_amount_idr NUMERIC(14,2) NOT NULL DEFAULT 0.00;
  `);
}

async function seedDefaultsIfEmpty(): Promise<void> {
  const db = getDb();

  // 1. Seed default branch (default code KAB-01, KAB-02, ...)
  const existingBranches = await db
    .select()
    .from(branches)
    .orderBy(asc(branches.createdAt));
  let primaryBranch = existingBranches[0];
  if (!primaryBranch) {
    const [inserted] = await db
      .insert(branches)
      .values({
        code: (process.env.BRANCH_CODE || 'KAB-01').trim().toUpperCase(),
        name: (process.env.BRANCH_NAME || 'Cabang Utama').trim(),
        address: (
          process.env.BRANCH_ADDRESS || 'Jl. Contoh No. 123, Jakarta'
        ).trim(),
        phone: (process.env.BRANCH_PHONE || '081234567890').trim(),
        latitude: (process.env.BRANCH_LATITUDE || '-6.2000000').trim(),
        longitude: (process.env.BRANCH_LONGITUDE || '106.8166667').trim(),
        radiusMeters: Math.max(
          1,
          parseInt(process.env.BRANCH_RADIUS_METERS || '50', 10) || 50
        ),
        maxGpsAccuracyMeters: Math.max(
          5,
          parseInt(process.env.BRANCH_MAX_GPS_ACCURACY_METERS || '600', 10) || 600
        ),
        allowNegativeStock: false,
        isActive: true,
      })
      .returning();
    primaryBranch = inserted;
  } else {
    // Idempotently upgrade legacy default branch codes CBG-01, CBG-02, ... -> KAB-01, KAB-02, ...
    const usedCodes = new Set(existingBranches.map((b) => b.code.toUpperCase()));
    const now = new Date();
    for (const b of existingBranches) {
      const match = b.code.trim().match(/^CBG-(\d+)$/i);
      if (!match) continue;
      const numStr = String(parseInt(match[1], 10) || 1).padStart(2, '0');
      const nextCode = `KAB-${numStr}`;
      if (usedCodes.has(nextCode)) continue;

      await db
        .update(branches)
        .set({ code: nextCode, updatedAt: now })
        .where(eq(branches.id, b.id));
      usedCodes.delete(b.code.toUpperCase());
      usedCodes.add(nextCode);

      if (b.id === primaryBranch.id) {
        primaryBranch = { ...primaryBranch, code: nextCode };
      }

      const branchSessions = await db
        .select({
          id: cashierSessions.id,
          sessionNumber: cashierSessions.sessionNumber,
        })
        .from(cashierSessions)
        .where(eq(cashierSessions.branchId, b.id));
      const oldPrefix = `SES-${b.code}-`;
      const newPrefix = `SES-${nextCode}-`;
      for (const s of branchSessions) {
        if (s.sessionNumber.startsWith(oldPrefix)) {
          await db
            .update(cashierSessions)
            .set({
              sessionNumber: newPrefix + s.sessionNumber.slice(oldPrefix.length),
              updatedAt: now,
            })
            .where(eq(cashierSessions.id, s.id));
        }
      }
    }
  }

  // 2. Seed / sync primary Owner user + Owner PIN + Owner employee profile
  const envOwnerEmail = (process.env.OWNER_EMAIL || '').trim().toLowerCase();
  const ownerEmail = envOwnerEmail || 'owner@tokoayamtelur.com';
  const envOwnerName = (process.env.OWNER_NAME || '').trim();
  const ownerName = envOwnerName || 'Pemilik Toko';
  const envOwnerPassword = process.env.OWNER_PASSWORD || '';
  const ownerPassword = envOwnerPassword || 'OwnerPassword123!';
  const envOwnerPin = (process.env.OWNER_PIN || '').trim();
  const ownerPinPlain = /^\d{4,12}$/.test(envOwnerPin) ? envOwnerPin : '123456';

  const existingOwners = await db
    .select()
    .from(users)
    .where(eq(users.role, 'owner'))
    .orderBy(asc(users.createdAt));

  let ownerUser =
    (envOwnerEmail
      ? existingOwners.find((u) => u.email === envOwnerEmail)
      : undefined) ?? existingOwners[0];

  if (!ownerUser) {
    const passwordHash = await hashSecret(ownerPassword);
    const [insertedOwner] = await db
      .insert(users)
      .values({
        fullName: ownerName,
        email: ownerEmail,
        passwordHash,
        role: 'owner',
        isActive: true,
      })
      .returning();
    ownerUser = insertedOwner;

    await db
      .insert(userBranchAssignments)
      .values({
        userId: ownerUser.id,
        branchId: primaryBranch.id,
        isPrimary: true,
        isActive: true,
      })
      .onConflictDoNothing();

    await db
      .insert(employeeProfiles)
      .values({
        userId: ownerUser.id,
        branchId: primaryBranch.id,
        displayName: `${ownerName} (Owner)`,
        phone: primaryBranch.phone,
        notes: 'Profil PIC untuk mode kasir Owner',
        isActive: true,
      })
      .onConflictDoNothing();
  } else {
    // If migrating off factory-default email or password still uses factory default, upgrade from env
    const stillDefaultEmail = ownerUser.email === 'owner@tokoayamtelur.com';
    const stillDefaultPassword = ownerUser.passwordHash
      ? await verifySecret('OwnerPassword123!', ownerUser.passwordHash)
      : false;

    const shouldUpdateEmail =
      Boolean(envOwnerEmail) &&
      stillDefaultEmail &&
      envOwnerEmail !== 'owner@tokoayamtelur.com';
    const shouldUpdatePassword =
      Boolean(envOwnerPassword) &&
      envOwnerPassword !== 'OwnerPassword123!' &&
      stillDefaultPassword;
    const shouldUpdateName =
      Boolean(envOwnerName) &&
      (stillDefaultEmail || ownerUser.fullName === 'Pemilik Toko');

    if (shouldUpdateEmail || shouldUpdatePassword || shouldUpdateName) {
      const nextPasswordHash = shouldUpdatePassword
        ? await hashSecret(envOwnerPassword)
        : ownerUser.passwordHash;
      const [upgradedOwner] = await db
        .update(users)
        .set({
          fullName: shouldUpdateName ? envOwnerName : ownerUser.fullName,
          email: shouldUpdateEmail ? envOwnerEmail : ownerUser.email,
          passwordHash: nextPasswordHash,
          updatedAt: new Date(),
        })
        .where(eq(users.id, ownerUser.id))
        .returning();
      ownerUser = upgradedOwner;

      if (shouldUpdateName) {
        await db
          .update(employeeProfiles)
          .set({ displayName: `${envOwnerName} (Owner)`, updatedAt: new Date() })
          .where(eq(employeeProfiles.userId, ownerUser.id));
      }
    }
  }

  // Archive & safely remove redundant inactive factory-default owner account ("owner@tokoayamtelur.com")
  const activeReplacementOwner = existingOwners.find(
    (u) => u.isActive && u.email !== 'owner@tokoayamtelur.com'
  );
  const legacyDefaultOwner = existingOwners.find(
    (u) => u.email === 'owner@tokoayamtelur.com' && (!u.isActive || Boolean(activeReplacementOwner))
  );

  if (legacyDefaultOwner && activeReplacementOwner && !legacyDefaultOwner.isActive) {
    try {
      await db.transaction(async (tx) => {
        await tx
          .update(accessPins)
          .set({ ownerUserId: activeReplacementOwner.id })
          .where(eq(accessPins.ownerUserId, legacyDefaultOwner.id));
        await tx
          .update(authSessions)
          .set({ authenticatorUserId: activeReplacementOwner.id })
          .where(eq(authSessions.authenticatorUserId, legacyDefaultOwner.id));
        await tx
          .update(cashierSessions)
          .set({ authenticatorUserId: activeReplacementOwner.id })
          .where(eq(cashierSessions.authenticatorUserId, legacyDefaultOwner.id));
        const [legacyEmp] = await tx
          .select({ id: employeeProfiles.id })
          .from(employeeProfiles)
          .where(eq(employeeProfiles.userId, legacyDefaultOwner.id))
          .limit(1);
        if (legacyEmp) {
          const [replacementEmp] = await tx
            .select({ id: employeeProfiles.id })
            .from(employeeProfiles)
            .where(eq(employeeProfiles.userId, activeReplacementOwner.id))
            .limit(1);
          if (replacementEmp) {
            await tx
              .update(orders)
              .set({ picEmployeeId: replacementEmp.id })
              .where(eq(orders.picEmployeeId, legacyEmp.id));
            await tx
              .update(cashierSessions)
              .set({ currentPicEmployeeId: replacementEmp.id })
              .where(eq(cashierSessions.currentPicEmployeeId, legacyEmp.id));
            await tx
              .update(cashierSessionMembers)
              .set({ employeeId: replacementEmp.id })
              .where(eq(cashierSessionMembers.employeeId, legacyEmp.id));
            await tx
              .delete(employeeProfiles)
              .where(eq(employeeProfiles.id, legacyEmp.id));
          } else {
            await tx
              .update(employeeProfiles)
              .set({ userId: activeReplacementOwner.id, isActive: false, archivedAt: new Date() })
              .where(eq(employeeProfiles.id, legacyEmp.id));
          }
        }
        await tx
          .delete(userBranchAssignments)
          .where(eq(userBranchAssignments.userId, legacyDefaultOwner.id));
        await tx.delete(users).where(eq(users.id, legacyDefaultOwner.id));
      });
    } catch {
      // Safe fallback: leave legacy row untouched if unexpected constraint blocks cleanup
    }
  }

  // Archive redundant/inactive factory-default "Pemilik Toko (Owner)" PIC entry safely
  const factoryOwnerPics = await db
    .select({
      id: employeeProfiles.id,
      userId: employeeProfiles.userId,
      isActive: employeeProfiles.isActive,
    })
    .from(employeeProfiles)
    .where(
      and(
        eq(employeeProfiles.displayName, 'Pemilik Toko (Owner)'),
        isNull(employeeProfiles.archivedAt)
      )
    );

  if (factoryOwnerPics.length > 0) {
    const activeNamedOwnerExists = existingOwners.some(
      (u) => u.isActive && u.fullName !== 'Pemilik Toko'
    );
    const shouldArchiveFactoryPic =
      activeNamedOwnerExists || Boolean(envOwnerName && envOwnerName !== 'Pemilik Toko');

    for (const pic of factoryOwnerPics) {
      if (!pic.isActive || shouldArchiveFactoryPic) {
        await db
          .update(employeeProfiles)
          .set({
            isActive: false,
            archivedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(employeeProfiles.id, pic.id));
      }
    }
  }

  // 3. Seed or upgrade Owner PIN from factory-default 123456 when OWNER_PIN env is set
  const activeOwnerPins = await db
    .select()
    .from(accessPins)
    .where(and(eq(accessPins.pinType, 'owner'), eq(accessPins.isActive, true)));

  if (activeOwnerPins.length === 0) {
    const pinHash = await hashSecret(ownerPinPlain);
    await db.insert(accessPins).values({
      pinType: 'owner',
      ownerUserId: ownerUser.id,
      branchId: null,
      pinHash,
      isActive: true,
      createdBy: ownerUser.id,
    });
  } else if (/^\d{4,12}$/.test(envOwnerPin) && envOwnerPin !== '123456') {
    const currentPin = activeOwnerPins[0];
    const stillDefaultPin = await verifySecret('123456', currentPin.pinHash);
    const matchesEnvAlready = await verifySecret(
      envOwnerPin,
      currentPin.pinHash
    );

    if (stillDefaultPin && !matchesEnvAlready) {
      const nextPinHash = await hashSecret(envOwnerPin);
      await db
        .update(accessPins)
        .set({ isActive: false, updatedAt: new Date() })
        .where(eq(accessPins.pinType, 'owner'));
      await db.insert(accessPins).values({
        pinType: 'owner',
        ownerUserId: ownerUser.id,
        branchId: null,
        pinHash: nextPinHash,
        isActive: true,
        createdBy: ownerUser.id,
      });
    } else if (currentPin.ownerUserId !== ownerUser.id) {
      // Ensure active Owner PIN points to the resolved primary ownerUser
      await db
        .update(accessPins)
        .set({ ownerUserId: ownerUser.id, updatedAt: new Date() })
        .where(eq(accessPins.id, currentPin.id));
    }
  }

  // 4. Seed Branch Shared Employee PIN if none exists
  const existingBranchPin = await db
    .select()
    .from(accessPins)
    .where(eq(accessPins.pinType, 'branch_employee'))
    .limit(1);
  if (existingBranchPin.length === 0) {
    const branchPinPlain = (process.env.BRANCH_EMPLOYEE_PIN || '112233').trim();
    const branchPinHash = await hashSecret(branchPinPlain);
    await db.insert(accessPins).values({
      pinType: 'branch_employee',
      branchId: primaryBranch.id,
      ownerUserId: null,
      pinHash: branchPinHash,
      isActive: true,
      createdBy: ownerUser.id,
    });
  }

  // 5. Seed default active cashier PIC employee if only owner exists
  const existingEmps = await db.select().from(employeeProfiles).limit(2);
  if (existingEmps.length < 2) {
    const [staffUser] = await db
      .insert(users)
      .values({
        fullName: 'Kasir 1',
        email: null,
        passwordHash: null,
        role: 'employee',
        isActive: true,
      })
      .returning();

    await db
      .insert(userBranchAssignments)
      .values({
        userId: staffUser.id,
        branchId: primaryBranch.id,
        isPrimary: true,
        isActive: true,
      })
      .onConflictDoNothing();

    await db
      .insert(employeeProfiles)
      .values({
        userId: staffUser.id,
        branchId: primaryBranch.id,
        displayName: 'Kasir 1',
        phone: '',
        notes: 'PIC default awal (dapat diubah di menu Karyawan)',
        isActive: true,
      })
      .onConflictDoNothing();
  }

  // 6. Seed default units
  const defaultUnits = [
    { code: 'kg', name: 'Kilogram', allowDecimal: true },
    { code: 'gram', name: 'Gram', allowDecimal: true },
    { code: 'butir', name: 'Butir', allowDecimal: false },
    { code: 'ikat', name: 'Ikat', allowDecimal: false },
    { code: 'pack', name: 'Pack', allowDecimal: false },
    { code: 'ekor', name: 'Ekor', allowDecimal: false },
    { code: 'tray', name: 'Tray (Papan)', allowDecimal: false },
  ];
  for (const unit of defaultUnits) {
    await db.insert(productUnits).values(unit).onConflictDoNothing();
  }

  // 7. Seed default product categories
  const defaultCategories = [
    { name: 'Ayam', slug: 'ayam', sortOrder: 1 },
    { name: 'Telur', slug: 'telur', sortOrder: 2 },
    { name: 'Olahan', slug: 'olahan', sortOrder: 3 },
    { name: 'Add-ons', slug: 'add-ons', sortOrder: 4 },
    { name: 'Lainnya', slug: 'lainnya', sortOrder: 5 },
  ];
  for (const cat of defaultCategories) {
    await db.insert(productCategories).values(cat).onConflictDoNothing();
  }

  // 8. Seed default expense categories
  const defaultExpenseCats = [
    'Transportasi',
    'Listrik',
    'Air',
    'Sewa',
    'Peralatan',
    'Operasional',
    'Lainnya',
  ];
  for (const name of defaultExpenseCats) {
    await db.insert(expenseCategories).values({ name }).onConflictDoNothing();
  }

  // 9. Seed default receipt settings (and upgrade legacy default name & footer)
  const DEFAULT_RECEIPT_FOOTER =
    'Terima kasih telah berbelanja. Simpan struk ini sebagai bukti transaksi.';
  const LEGACY_RECEIPT_FOOTERS = new Set([
    'Terima kasih sudah berbelanja!',
    'Terima kasih sudah berbelanja! Simpan struk ini.',
  ]);
  const existingReceipt = await db.select().from(receiptSettings);
  if (existingReceipt.length === 0) {
    await db.insert(receiptSettings).values({
      branchId: primaryBranch.id,
      businessName: 'KANDANG AYAM BABEH',
      logoUrl: '',
      showLogo: false,
      address: primaryBranch.address,
      phone: primaryBranch.phone,
      footerMessage: DEFAULT_RECEIPT_FOOTER,
      paperWidthMm: '58',
      updatedBy: ownerUser.id,
    });
  } else {
    for (const r of existingReceipt) {
      const updates: {
        businessName?: string;
        footerMessage?: string;
        updatedAt: Date;
      } = { updatedAt: new Date() };
      let needsUpdate = false;
      if (r.businessName === 'TOKO AYAM & TELUR') {
        updates.businessName = 'KANDANG AYAM BABEH';
        needsUpdate = true;
      }
      if (LEGACY_RECEIPT_FOOTERS.has((r.footerMessage || '').trim())) {
        updates.footerMessage = DEFAULT_RECEIPT_FOOTER;
        needsUpdate = true;
      }
      if (needsUpdate) {
        await db
          .update(receiptSettings)
          .set(updates)
          .where(eq(receiptSettings.id, r.id));
      }
    }
  }
}

/**
 * Ensures the 33-table schema & initial Owner/Branch records exist idempotently.
 * Safe to invoke on first auth request in Vercel Serverless without manual SQL steps.
 */
export async function ensureDatabaseBootstrapped(): Promise<void> {
  if (!bootstrapPromise) {
    bootstrapPromise = (async () => {
      await runInitialMigrationIfNeeded();
      await seedDefaultsIfEmpty();
    })().catch((err) => {
      bootstrapPromise = null;
      throw err;
    });
  }
  await bootstrapPromise;
}
