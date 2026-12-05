import { and, asc, desc, eq } from 'drizzle-orm';
import {
  accessPins,
  auditLogs,
  branches,
  employeeProfiles,
  receiptSettings,
  userBranchAssignments,
  users,
} from '@drizzle/schema';
import { hashSecret } from '@/lib/auth/crypto';
import { getDb } from '@/lib/db';
import { ensureDatabaseBootstrapped } from '@/lib/db/bootstrap';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '@/lib/utils/errors';
import { logAudit } from './audit.service';

// ============================================================================
// EMPLOYEES & PICs
// ============================================================================

export async function listEmployeesForOwner() {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const [empRows, branchRows] = await Promise.all([
    db
      .select({
        id: employeeProfiles.id,
        userId: employeeProfiles.userId,
        displayName: employeeProfiles.displayName,
        phone: employeeProfiles.phone,
        notes: employeeProfiles.notes,
        isActive: employeeProfiles.isActive,
        branchId: employeeProfiles.branchId,
        branchName: branches.name,
        userRole: users.role,
        createdAt: employeeProfiles.createdAt,
      })
      .from(employeeProfiles)
      .innerJoin(branches, eq(employeeProfiles.branchId, branches.id))
      .innerJoin(users, eq(employeeProfiles.userId, users.id))
      .orderBy(asc(branches.name), asc(employeeProfiles.displayName)),
    db
      .select({
        id: branches.id,
        code: branches.code,
        name: branches.name,
      })
      .from(branches)
      .where(eq(branches.isActive, true))
      .orderBy(asc(branches.createdAt)),
  ]);

  return {
    branches: branchRows,
    employees: empRows.map((e) => ({
      ...e,
      createdAt: e.createdAt.toISOString(),
    })),
  };
}

export async function createEmployeePic(input: {
  displayName: string;
  branchId: string;
  phone?: string;
  notes?: string;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const name = input.displayName.trim();
  if (name.length < 2) {
    throw new ValidationError('Nama karyawan/PIC minimal 2 karakter.');
  }

  const created = await db.transaction(async (tx) => {
    const [u] = await tx
      .insert(users)
      .values({
        fullName: name,
        email: null,
        passwordHash: null,
        role: 'employee',
        isActive: true,
      })
      .returning();

    await tx.insert(userBranchAssignments).values({
      userId: u.id,
      branchId: input.branchId,
      isPrimary: true,
      isActive: true,
    });

    const [profile] = await tx
      .insert(employeeProfiles)
      .values({
        userId: u.id,
        branchId: input.branchId,
        displayName: name,
        phone: (input.phone || '').trim(),
        notes: (input.notes || '').trim(),
        isActive: true,
      })
      .returning();

    await logAudit(
      {
        branchId: input.branchId,
        actorUserId: input.actorUserId,
        action: 'EMPLOYEE_PIC_CREATED',
        entityType: 'employee_profile',
        entityId: profile.id,
        afterJson: { displayName: name },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return profile;
  });

  return created;
}

export async function toggleEmployeePicStatus(input: {
  employeeProfileId: string;
  isActive: boolean;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const [emp] = await db
    .select()
    .from(employeeProfiles)
    .where(eq(employeeProfiles.id, input.employeeProfileId))
    .limit(1);
  if (!emp) throw new NotFoundError('Data karyawan tidak ditemukan.');

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(employeeProfiles)
      .set({ isActive: input.isActive, updatedAt: now })
      .where(eq(employeeProfiles.id, emp.id));

    await logAudit(
      {
        branchId: emp.branchId,
        actorUserId: input.actorUserId,
        action: 'EMPLOYEE_PIC_STATUS_CHANGED',
        entityType: 'employee_profile',
        entityId: emp.id,
        beforeJson: { isActive: emp.isActive },
        afterJson: { isActive: input.isActive },
        ipAddress: input.ipAddress,
      },
      tx
    );
  });

  return { id: emp.id, isActive: input.isActive };
}

// ============================================================================
// BRANCHES, GPS CALIBRATION & BRANCH SHARED PINs
// ============================================================================

export async function listBranchesForOwner() {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const [branchRows, pinRows] = await Promise.all([
    db.select().from(branches).orderBy(asc(branches.createdAt)),
    db
      .select({
        id: accessPins.id,
        branchId: accessPins.branchId,
        isActive: accessPins.isActive,
        updatedAt: accessPins.updatedAt,
      })
      .from(accessPins)
      .where(
        and(
          eq(accessPins.pinType, 'branch_employee'),
          eq(accessPins.isActive, true)
        )
      ),
  ]);

  const pinByBranch = new Map(pinRows.map((p) => [p.branchId, p]));

  return branchRows.map((b) => {
    const activePin = pinByBranch.get(b.id);
    return {
      id: b.id,
      code: b.code,
      name: b.name,
      address: b.address,
      phone: b.phone,
      latitude: b.latitude,
      longitude: b.longitude,
      radiusMeters: b.radiusMeters,
      maxGpsAccuracyMeters: b.maxGpsAccuracyMeters,
      allowNegativeStock: b.allowNegativeStock,
      isActive: b.isActive,
      hasActiveEmployeePin: Boolean(activePin),
      pinUpdatedAt: activePin ? activePin.updatedAt.toISOString() : null,
    };
  });
}

export async function createBranch(input: {
  code: string;
  name: string;
  address: string;
  phone?: string;
  latitude: string;
  longitude: string;
  radiusMeters: number;
  maxGpsAccuracyMeters: number;
  employeePin?: string;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const code = input.code.trim().toUpperCase().replace(/\s+/g, '-');
  const existing = await db
    .select({ id: branches.id })
    .from(branches)
    .where(eq(branches.code, code))
    .limit(1);
  if (existing.length > 0) {
    throw new ConflictError('BRANCH_CODE_EXISTS', `Kode cabang "${code}" sudah ada.`);
  }

  const created = await db.transaction(async (tx) => {
    const [b] = await tx
      .insert(branches)
      .values({
        code,
        name: input.name.trim(),
        address: input.address.trim(),
        phone: (input.phone || '').trim(),
        latitude: Number(input.latitude).toFixed(7),
        longitude: Number(input.longitude).toFixed(7),
        radiusMeters: Math.max(1, input.radiusMeters),
        maxGpsAccuracyMeters: Math.max(5, input.maxGpsAccuracyMeters),
        allowNegativeStock: false,
        isActive: true,
      })
      .returning();

    if (input.employeePin && /^\d{4,12}$/.test(input.employeePin.trim())) {
      const pinHash = await hashSecret(input.employeePin.trim());
      await tx.insert(accessPins).values({
        pinType: 'branch_employee',
        branchId: b.id,
        pinHash,
        isActive: true,
        createdBy: input.actorUserId,
      });
    }

    await tx.insert(receiptSettings).values({
      branchId: b.id,
      businessName: 'KANDANG AYAM BABEH',
      address: b.address,
      phone: b.phone,
      footerMessage: 'Terima kasih sudah berbelanja!',
      paperWidthMm: '58',
      updatedBy: input.actorUserId,
    });

    await logAudit(
      {
        branchId: b.id,
        actorUserId: input.actorUserId,
        action: 'BRANCH_CREATED',
        entityType: 'branch',
        entityId: b.id,
        afterJson: { code: b.code, name: b.name },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return b;
  });

  return created;
}

export async function updateBranchConfig(input: {
  branchId: string;
  name?: string;
  address?: string;
  phone?: string;
  latitude?: string;
  longitude?: string;
  radiusMeters?: number;
  maxGpsAccuracyMeters?: number;
  allowNegativeStock?: boolean;
  isActive?: boolean;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const [b] = await db
    .select()
    .from(branches)
    .where(eq(branches.id, input.branchId))
    .limit(1);
  if (!b) throw new NotFoundError('Cabang tidak ditemukan.');

  const [updated] = await db
    .update(branches)
    .set({
      name: input.name !== undefined ? input.name.trim() : b.name,
      address: input.address !== undefined ? input.address.trim() : b.address,
      phone: input.phone !== undefined ? input.phone.trim() : b.phone,
      latitude:
        input.latitude !== undefined
          ? Number(input.latitude).toFixed(7)
          : b.latitude,
      longitude:
        input.longitude !== undefined
          ? Number(input.longitude).toFixed(7)
          : b.longitude,
      radiusMeters:
        input.radiusMeters !== undefined
          ? Math.max(1, input.radiusMeters)
          : b.radiusMeters,
      maxGpsAccuracyMeters:
        input.maxGpsAccuracyMeters !== undefined
          ? Math.max(5, input.maxGpsAccuracyMeters)
          : b.maxGpsAccuracyMeters,
      allowNegativeStock:
        input.allowNegativeStock !== undefined
          ? input.allowNegativeStock
          : b.allowNegativeStock,
      isActive: input.isActive !== undefined ? input.isActive : b.isActive,
      updatedAt: new Date(),
    })
    .where(eq(branches.id, b.id))
    .returning();

  await logAudit({
    branchId: b.id,
    actorUserId: input.actorUserId,
    action: 'BRANCH_CONFIG_UPDATED',
    entityType: 'branch',
    entityId: b.id,
    afterJson: {
      latitude: updated.latitude,
      longitude: updated.longitude,
      radiusMeters: updated.radiusMeters,
      maxGpsAccuracyMeters: updated.maxGpsAccuracyMeters,
      allowNegativeStock: updated.allowNegativeStock,
    },
    ipAddress: input.ipAddress,
  });

  return updated;
}

export async function setBranchEmployeePin(input: {
  branchId: string;
  newPin: string;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const pin = input.newPin.trim();
  if (!/^\d{4,12}$/.test(pin)) {
    throw new ValidationError('PIN karyawan harus 4 hingga 12 digit angka.');
  }

  const db = getDb();
  const pinHash = await hashSecret(pin);
  const now = new Date();

  await db.transaction(async (tx) => {
    await tx
      .update(accessPins)
      .set({ isActive: false, updatedAt: now })
      .where(
        and(
          eq(accessPins.pinType, 'branch_employee'),
          eq(accessPins.branchId, input.branchId)
        )
      );

    await tx.insert(accessPins).values({
      pinType: 'branch_employee',
      branchId: input.branchId,
      pinHash,
      isActive: true,
      createdBy: input.actorUserId,
    });

    await logAudit(
      {
        branchId: input.branchId,
        actorUserId: input.actorUserId,
        action: 'BRANCH_PIN_ROTATED',
        entityType: 'access_pin',
        entityId: input.branchId,
        ipAddress: input.ipAddress,
      },
      tx
    );
  });

  return { branchId: input.branchId, updated: true };
}

// ============================================================================
// OWNER SECURITY SETTINGS (PROFILE, EMAIL, PIN OWNER & PASSWORD)
// ============================================================================

export async function getOwnerSecurityProfile(ownerUserId: string) {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const [owner] = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
    })
    .from(users)
    .where(eq(users.id, ownerUserId))
    .limit(1);
  if (!owner) throw new NotFoundError('Akun Owner tidak ditemukan.');
  return owner;
}

export async function updateOwnerSecurity(input: {
  ownerUserId: string;
  fullName?: string;
  email?: string;
  newOwnerPin?: string;
  newPassword?: string;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const now = new Date();

  await db.transaction(async (tx) => {
    const [currentOwner] = await tx
      .select()
      .from(users)
      .where(eq(users.id, input.ownerUserId))
      .limit(1);
    if (!currentOwner) throw new NotFoundError('Akun Owner tidak ditemukan.');

    const nextFullName = input.fullName?.trim();
    const nextEmail = input.email?.trim().toLowerCase();

    if (nextEmail && nextEmail !== currentOwner.email) {
      const [taken] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, nextEmail))
        .limit(1);
      if (taken) {
        throw new ConflictError(
          'EMAIL_EXISTS',
          `Email "${nextEmail}" sudah digunakan akun lain.`
        );
      }
    }

    if (nextFullName || nextEmail) {
      await tx
        .update(users)
        .set({
          fullName: nextFullName || currentOwner.fullName,
          email: nextEmail || currentOwner.email,
          updatedAt: now,
        })
        .where(eq(users.id, input.ownerUserId));

      if (nextFullName) {
        await tx
          .update(employeeProfiles)
          .set({ displayName: `${nextFullName} (Owner)`, updatedAt: now })
          .where(eq(employeeProfiles.userId, input.ownerUserId));
      }

      await logAudit(
        {
          actorUserId: input.ownerUserId,
          action: 'OWNER_PROFILE_UPDATED',
          entityType: 'user',
          entityId: input.ownerUserId,
          beforeJson: {
            fullName: currentOwner.fullName,
            email: currentOwner.email,
          },
          afterJson: {
            fullName: nextFullName || currentOwner.fullName,
            email: nextEmail || currentOwner.email,
          },
          ipAddress: input.ipAddress,
        },
        tx
      );
    }

    if (input.newOwnerPin && input.newOwnerPin.trim() !== '') {
      const pin = input.newOwnerPin.trim();
      if (!/^\d{4,12}$/.test(pin)) {
        throw new ValidationError('PIN Owner harus 4 hingga 12 digit angka.');
      }
      const pinHash = await hashSecret(pin);
      await tx
        .update(accessPins)
        .set({ isActive: false, updatedAt: now })
        .where(eq(accessPins.pinType, 'owner'));
      await tx.insert(accessPins).values({
        pinType: 'owner',
        ownerUserId: input.ownerUserId,
        pinHash,
        isActive: true,
        createdBy: input.ownerUserId,
      });

      await logAudit(
        {
          actorUserId: input.ownerUserId,
          action: 'OWNER_PIN_ROTATED',
          entityType: 'access_pin',
          entityId: input.ownerUserId,
          ipAddress: input.ipAddress,
        },
        tx
      );
    }

    if (input.newPassword && input.newPassword.trim() !== '') {
      if (input.newPassword.length < 8) {
        throw new ValidationError('Password Owner minimal 8 karakter.');
      }
      const passwordHash = await hashSecret(input.newPassword);
      await tx
        .update(users)
        .set({ passwordHash, updatedAt: now })
        .where(eq(users.id, input.ownerUserId));

      await logAudit(
        {
          actorUserId: input.ownerUserId,
          action: 'OWNER_PASSWORD_CHANGED',
          entityType: 'user',
          entityId: input.ownerUserId,
          ipAddress: input.ipAddress,
        },
        tx
      );
    }
  });

  return { updated: true };
}

// ============================================================================
// RECEIPT SETTINGS
// ============================================================================

export async function getReceiptSettingsForOwner() {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const [row] = await db.select().from(receiptSettings).limit(1);
  return (
    row ?? {
      id: '',
      branchId: null,
      businessName: 'KANDANG AYAM BABEH',
      logoUrl: '',
      showLogo: false,
      address: '',
      phone: '',
      footerMessage: 'Terima kasih sudah berbelanja!',
      paperWidthMm: '58',
    }
  );
}

export async function updateReceiptSettingsForOwner(input: {
  businessName: string;
  logoUrl: string;
  showLogo: boolean;
  address: string;
  phone: string;
  footerMessage: string;
  paperWidthMm: '58' | '80';
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const [existing] = await db.select().from(receiptSettings).limit(1);
  const now = new Date();

  let saved;
  if (existing) {
    const [updated] = await db
      .update(receiptSettings)
      .set({
        businessName: input.businessName.trim() || 'KANDANG AYAM BABEH',
        logoUrl: input.logoUrl.trim(),
        showLogo: input.showLogo,
        address: input.address.trim(),
        phone: input.phone.trim(),
        footerMessage: input.footerMessage.trim(),
        paperWidthMm: input.paperWidthMm,
        updatedBy: input.actorUserId,
        updatedAt: now,
      })
      .where(eq(receiptSettings.id, existing.id))
      .returning();
    saved = updated;
  } else {
    const [created] = await db
      .insert(receiptSettings)
      .values({
        businessName: input.businessName.trim() || 'KANDANG AYAM BABEH',
        logoUrl: input.logoUrl.trim(),
        showLogo: input.showLogo,
        address: input.address.trim(),
        phone: input.phone.trim(),
        footerMessage: input.footerMessage.trim(),
        paperWidthMm: input.paperWidthMm,
        updatedBy: input.actorUserId,
      })
      .returning();
    saved = created;
  }

  await logAudit({
    actorUserId: input.actorUserId,
    action: 'RECEIPT_SETTINGS_UPDATED',
    entityType: 'receipt_settings',
    entityId: saved.id,
    afterJson: {
      businessName: saved.businessName,
      paperWidthMm: saved.paperWidthMm,
    },
    ipAddress: input.ipAddress,
  });

  return saved;
}

// ============================================================================
// AUDIT LOGS
// ============================================================================

export async function listAuditLogsForOwner(options?: {
  actionFilter?: string | null;
  limit?: number;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const base = db
    .select({
      id: auditLogs.id,
      action: auditLogs.action,
      entityType: auditLogs.entityType,
      entityId: auditLogs.entityId,
      reason: auditLogs.reason,
      ipAddress: auditLogs.ipAddress,
      beforeJson: auditLogs.beforeJson,
      afterJson: auditLogs.afterJson,
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs);

  const rows = options?.actionFilter
    ? await base
        .where(eq(auditLogs.action, options.actionFilter))
        .orderBy(desc(auditLogs.createdAt))
        .limit(options?.limit ?? 100)
    : await base
        .orderBy(desc(auditLogs.createdAt))
        .limit(options?.limit ?? 100);

  return rows.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
  }));
}
