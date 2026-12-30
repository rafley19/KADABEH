import { randomInt } from 'crypto';
import { and, asc, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import {
  accessPins,
  appSettings,
  auditLogs,
  authSessions,
  branches,
  cashClosings,
  cashierSessionMembers,
  cashierSessions,
  employeeProfiles,
  orders,
  receiptSettings,
  userBranchAssignments,
  users,
} from '@drizzle/schema';
import { hashSecret, verifySecret } from '@/lib/auth/crypto';
import { getDb } from '@/lib/db';
import { ensureDatabaseBootstrapped } from '@/lib/db/bootstrap';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '@/lib/utils/errors';
import { logAudit } from './audit.service';
import { ensureBranchInventoryRows } from './inventory.service';

// ============================================================================
// EMPLOYEES & PICs
// ============================================================================

/**
 * Ensures every active Owner user automatically has an active, non-archived
 * PIC profile so Owner always has default access across all branches without
 * ever needing to register manually in Menu Karyawan.
 */
async function ensureActiveOwnersHavePicProfiles(): Promise<void> {
  const db = getDb();
  const [activeOwners, firstBranchRows] = await Promise.all([
    db
      .select({
        id: users.id,
        fullName: users.fullName,
      })
      .from(users)
      .where(and(eq(users.role, 'owner'), eq(users.isActive, true))),
    db
      .select({ id: branches.id, phone: branches.phone })
      .from(branches)
      .where(eq(branches.isActive, true))
      .orderBy(asc(branches.createdAt))
      .limit(1),
  ]);

  const primaryBranch = firstBranchRows[0];
  if (activeOwners.length === 0 || !primaryBranch) return;

  const ownerIds = activeOwners.map((o) => o.id);
  const existingProfiles = await db
    .select({
      id: employeeProfiles.id,
      userId: employeeProfiles.userId,
      isActive: employeeProfiles.isActive,
      archivedAt: employeeProfiles.archivedAt,
    })
    .from(employeeProfiles)
    .where(inArray(employeeProfiles.userId, ownerIds));

  const profileByUserId = new Map(existingProfiles.map((p) => [p.userId, p]));
  const now = new Date();

  for (const owner of activeOwners) {
    const existing = profileByUserId.get(owner.id);
    if (!existing) {
      await db
        .insert(employeeProfiles)
        .values({
          userId: owner.id,
          branchId: primaryBranch.id,
          displayName: `${owner.fullName} (Owner)`,
          phone: primaryBranch.phone || '',
          notes: 'Akses Default Owner (Semua Cabang)',
          isActive: true,
        })
        .onConflictDoNothing();
    } else if (!existing.isActive || existing.archivedAt) {
      await db
        .update(employeeProfiles)
        .set({ isActive: true, archivedAt: null, updatedAt: now })
        .where(eq(employeeProfiles.id, existing.id));
    }
  }
}

export async function listEmployeesForOwner() {
  await ensureDatabaseBootstrapped();
  await ensureActiveOwnersHavePicProfiles();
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
      .where(isNull(employeeProfiles.archivedAt))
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
  return updateEmployeePic({
    employeeProfileId: input.employeeProfileId,
    isActive: input.isActive,
    actorUserId: input.actorUserId,
    ipAddress: input.ipAddress,
  });
}

export async function updateEmployeePic(input: {
  employeeProfileId: string;
  displayName?: string;
  branchId?: string;
  phone?: string;
  notes?: string;
  isActive?: boolean;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const [empRow] = await db
    .select({
      profile: employeeProfiles,
      userRole: users.role,
    })
    .from(employeeProfiles)
    .innerJoin(users, eq(employeeProfiles.userId, users.id))
    .where(
      and(
        eq(employeeProfiles.id, input.employeeProfileId),
        isNull(employeeProfiles.archivedAt)
      )
    )
    .limit(1);
  if (!empRow) throw new NotFoundError('Data karyawan tidak ditemukan.');
  const emp = empRow.profile;
  const isOwnerUser = empRow.userRole === 'owner';

  if (isOwnerUser) {
    throw new ConflictError(
      'OWNER_DEFAULT_ACCESS',
      'Akun Owner sudah menjadi default akses semua cabang dan dikelola melalui menu Pengaturan.'
    );
  }

  const nextName =
    input.displayName !== undefined ? input.displayName.trim() : emp.displayName;
  if (nextName.length < 2) {
    throw new ValidationError('Nama karyawan/PIC minimal 2 karakter.');
  }

  let nextBranchId = emp.branchId;
  if (input.branchId && input.branchId !== emp.branchId) {
    const [targetBranch] = await db
      .select({ id: branches.id })
      .from(branches)
      .where(eq(branches.id, input.branchId))
      .limit(1);
    if (!targetBranch) {
      throw new NotFoundError('Cabang tujuan tidak ditemukan.');
    }
    nextBranchId = targetBranch.id;
  }

  const nextPhone = input.phone !== undefined ? input.phone.trim() : emp.phone;
  const nextNotes = input.notes !== undefined ? input.notes.trim() : emp.notes;
  const nextActive =
    input.isActive !== undefined ? input.isActive : emp.isActive;
  const now = new Date();

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(employeeProfiles)
      .set({
        displayName: nextName,
        branchId: nextBranchId,
        phone: nextPhone,
        notes: nextNotes,
        isActive: nextActive,
        updatedAt: now,
      })
      .where(eq(employeeProfiles.id, emp.id))
      .returning();

    if (!isOwnerUser) {
      await tx
        .update(users)
        .set({ fullName: nextName, isActive: nextActive, updatedAt: now })
        .where(eq(users.id, emp.userId));
    }

    if (nextBranchId !== emp.branchId) {
      await tx
        .update(userBranchAssignments)
        .set({ isPrimary: false, isActive: false })
        .where(eq(userBranchAssignments.userId, emp.userId));

      await tx
        .insert(userBranchAssignments)
        .values({
          userId: emp.userId,
          branchId: nextBranchId,
          isPrimary: true,
          isActive: nextActive,
        })
        .onConflictDoUpdate({
          target: [userBranchAssignments.userId, userBranchAssignments.branchId],
          set: { isPrimary: true, isActive: nextActive },
        });
    } else if (input.isActive !== undefined) {
      await tx
        .update(userBranchAssignments)
        .set({ isActive: nextActive })
        .where(
          and(
            eq(userBranchAssignments.userId, emp.userId),
            eq(userBranchAssignments.branchId, nextBranchId)
          )
        );
    }

    await logAudit(
      {
        branchId: nextBranchId,
        actorUserId: input.actorUserId,
        action: 'EMPLOYEE_PIC_UPDATED',
        entityType: 'employee_profile',
        entityId: emp.id,
        beforeJson: {
          displayName: emp.displayName,
          branchId: emp.branchId,
          isActive: emp.isActive,
        },
        afterJson: {
          displayName: nextName,
          branchId: nextBranchId,
          isActive: nextActive,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return row;
  });

  return updated;
}

export async function deleteEmployeePic(input: {
  employeeProfileId: string;
  actorUserId: string | null;
  ipAddress: string;
}): Promise<{ id: string; displayName: string; mode: 'deleted' | 'archived' }> {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const [emp] = await db
    .select({
      id: employeeProfiles.id,
      userId: employeeProfiles.userId,
      branchId: employeeProfiles.branchId,
      displayName: employeeProfiles.displayName,
      userRole: users.role,
    })
    .from(employeeProfiles)
    .innerJoin(users, eq(employeeProfiles.userId, users.id))
    .where(
      and(
        eq(employeeProfiles.id, input.employeeProfileId),
        isNull(employeeProfiles.archivedAt)
      )
    )
    .limit(1);

  if (!emp) throw new NotFoundError('Data karyawan tidak ditemukan.');

  if (emp.userRole === 'owner') {
    throw new ConflictError(
      'OWNER_DEFAULT_ACCESS',
      'Akun Owner sudah menjadi default akses semua cabang dan tidak dapat dihapus dari menu Karyawan. Kelola akun Owner di menu Pengaturan.'
    );
  }

  const keepLoginAccount = false;

  const [ordRef, csRef, csmRef, ccRef] = await Promise.all([
    db
      .select({ id: orders.id })
      .from(orders)
      .where(eq(orders.picEmployeeId, emp.id))
      .limit(1),
    db
      .select({ id: cashierSessions.id })
      .from(cashierSessions)
      .where(eq(cashierSessions.currentPicEmployeeId, emp.id))
      .limit(1),
    db
      .select({ id: cashierSessionMembers.id })
      .from(cashierSessionMembers)
      .where(eq(cashierSessionMembers.employeeId, emp.id))
      .limit(1),
    db
      .select({ id: cashClosings.id })
      .from(cashClosings)
      .where(eq(cashClosings.picEmployeeId, emp.id))
      .limit(1),
  ]);

  const hasHistory =
    ordRef.length > 0 ||
    csRef.length > 0 ||
    csmRef.length > 0 ||
    ccRef.length > 0;
  const now = new Date();

  await db.transaction(async (tx) => {
    // Revoke any active cashier sessions currently held by this employee
    const openSessions = await tx
      .select({ id: cashierSessions.id })
      .from(cashierSessions)
      .where(
        and(
          eq(cashierSessions.currentPicEmployeeId, emp.id),
          eq(cashierSessions.status, 'open')
        )
      );
    if (openSessions.length > 0) {
      await tx
        .update(authSessions)
        .set({ revokedAt: now })
        .where(
          and(
            inArray(
              authSessions.cashierSessionId,
              openSessions.map((s) => s.id)
            ),
            isNull(authSessions.revokedAt)
          )
        );
    }

    if (hasHistory) {
      // Soft-delete / archive so all historical orders, receipts & reports keep displaying the name
      await tx
        .update(employeeProfiles)
        .set({ isActive: false, archivedAt: now, updatedAt: now })
        .where(eq(employeeProfiles.id, emp.id));

      if (!keepLoginAccount) {
        await tx
          .update(users)
          .set({ isActive: false, updatedAt: now })
          .where(eq(users.id, emp.userId));

        await tx
          .update(userBranchAssignments)
          .set({ isActive: false, isPrimary: false })
          .where(eq(userBranchAssignments.userId, emp.userId));
      }
    } else {
      await tx
        .delete(employeeProfiles)
        .where(eq(employeeProfiles.id, emp.id));
      if (!keepLoginAccount) {
        await tx
          .delete(userBranchAssignments)
          .where(eq(userBranchAssignments.userId, emp.userId));
        await tx.delete(users).where(eq(users.id, emp.userId));
      }
    }

    await logAudit(
      {
        branchId: emp.branchId,
        actorUserId: input.actorUserId,
        action: hasHistory ? 'EMPLOYEE_PIC_ARCHIVED' : 'EMPLOYEE_PIC_DELETED',
        entityType: 'employee_profile',
        entityId: emp.id,
        beforeJson: { displayName: emp.displayName },
        afterJson: { mode: hasHistory ? 'archived' : 'deleted' },
        ipAddress: input.ipAddress,
      },
      tx
    );
  });

  return {
    id: emp.id,
    displayName: emp.displayName,
    mode: hasHistory ? 'archived' : 'deleted',
  };
}

// ============================================================================
// BRANCHES, GPS CALIBRATION & BRANCH SHARED PINs
// ============================================================================

export async function listBranchesForOwner() {
  await ensureDatabaseBootstrapped();
  await ensureActiveOwnersHavePicProfiles();
  const db = getDb();

  const [branchRows, pinRows, empRows] = await Promise.all([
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
    db
      .select({
        id: employeeProfiles.id,
        branchId: employeeProfiles.branchId,
        displayName: employeeProfiles.displayName,
        isActive: employeeProfiles.isActive,
        userRole: users.role,
      })
      .from(employeeProfiles)
      .innerJoin(users, eq(employeeProfiles.userId, users.id))
      .where(isNull(employeeProfiles.archivedAt))
      .orderBy(asc(employeeProfiles.displayName)),
  ]);

  const pinByBranch = new Map(pinRows.map((p) => [p.branchId, p]));
  const ownerDefaultEmps = empRows
    .filter((e) => e.userRole === 'owner' && e.isActive)
    .map((e) => ({
      id: e.id,
      displayName: e.displayName,
      isActive: e.isActive,
      userRole: e.userRole,
    }));
  const empsByBranch = new Map<
    string,
    Array<{ id: string; displayName: string; isActive: boolean; userRole: string }>
  >();
  for (const e of empRows) {
    if (e.userRole === 'owner') continue;
    const arr = empsByBranch.get(e.branchId) ?? [];
    arr.push({
      id: e.id,
      displayName: e.displayName,
      isActive: e.isActive,
      userRole: e.userRole,
    });
    empsByBranch.set(e.branchId, arr);
  }

  return branchRows.map((b) => {
    const activePin = pinByBranch.get(b.id);
    const staffList = empsByBranch.get(b.id) ?? [];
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
      employees: [...ownerDefaultEmps, ...staffList],
    };
  });
}

export async function createBranch(input: {
  code?: string;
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

  let code = (input.code || '').trim().toUpperCase().replace(/\s+/g, '-');
  if (!code) {
    const existingAll = await db
      .select({ code: branches.code })
      .from(branches);
    const usedSet = new Set(existingAll.map((b) => b.code.toUpperCase()));
    let maxKabNum = 0;
    for (const b of existingAll) {
      const m = b.code.trim().match(/^KAB-(\d+)$/i);
      if (m) {
        const n = parseInt(m[1], 10);
        if (Number.isFinite(n) && n > maxKabNum) maxKabNum = n;
      }
    }
    let nextNum = Math.max(maxKabNum, existingAll.length) + 1;
    code = `KAB-${String(nextNum).padStart(2, '0')}`;
    while (usedSet.has(code)) {
      nextNum += 1;
      code = `KAB-${String(nextNum).padStart(2, '0')}`;
    }
  } else {
    const existing = await db
      .select({ id: branches.id })
      .from(branches)
      .where(eq(branches.code, code))
      .limit(1);
    if (existing.length > 0) {
      throw new ConflictError(
        'BRANCH_CODE_EXISTS',
        `Kode cabang "${code}" sudah ada.`
      );
    }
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
      footerMessage:
        'Terima kasih telah berbelanja. Simpan struk ini sebagai bukti transaksi.',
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

  await ensureBranchInventoryRows(created.id);

  return created;
}

export async function updateBranchConfig(input: {
  branchId: string;
  code?: string;
  name?: string;
  address?: string;
  phone?: string;
  latitude?: string;
  longitude?: string;
  radiusMeters?: number;
  maxGpsAccuracyMeters?: number;
  allowNegativeStock?: boolean;
  isActive?: boolean;
  assignedEmployeeIds?: string[];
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

  let nextCode = b.code;
  if (input.code !== undefined) {
    const cleanedCode = input.code.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{2,20}$/.test(cleanedCode)) {
      throw new ValidationError(
        'Kode cabang harus 2–20 karakter (huruf, angka, tanda hubung -, atau garis bawah _).'
      );
    }
    if (cleanedCode !== b.code) {
      const [dupCode] = await db
        .select({ id: branches.id })
        .from(branches)
        .where(and(eq(branches.code, cleanedCode), ne(branches.id, b.id)))
        .limit(1);
      if (dupCode) {
        throw new ConflictError(
          'BRANCH_CODE_EXISTS',
          `Kode cabang "${cleanedCode}" sudah digunakan cabang lain.`
        );
      }
      nextCode = cleanedCode;
    }
  }

  const now = new Date();
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(branches)
      .set({
        code: nextCode,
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
        updatedAt: now,
      })
      .where(eq(branches.id, b.id))
      .returning();

    // Sync existing cashier session numbers when branch code changes (e.g., SES-CBG-01-20261228-7673 -> SES-KAB-01-20261228-7673)
    if (nextCode !== b.code) {
      const branchSessions = await tx
        .select({
          id: cashierSessions.id,
          sessionNumber: cashierSessions.sessionNumber,
        })
        .from(cashierSessions)
        .where(eq(cashierSessions.branchId, b.id));
      const oldPrefix = `SES-${b.code}-`;
      const newPrefix = `SES-${nextCode}-`;
      for (const s of branchSessions) {
        let nextSessionNumber: string | null = null;
        if (s.sessionNumber.startsWith(oldPrefix)) {
          nextSessionNumber =
            newPrefix + s.sessionNumber.slice(oldPrefix.length);
        } else {
          const match = s.sessionNumber.match(/^SES-.+-(\d{8}-.+)$/);
          if (match) {
            nextSessionNumber = `${newPrefix}${match[1]}`;
          }
        }
        if (nextSessionNumber && nextSessionNumber !== s.sessionNumber) {
          await tx
            .update(cashierSessions)
            .set({ sessionNumber: nextSessionNumber, updatedAt: now })
            .where(eq(cashierSessions.id, s.id));
        }
      }
    }

    // Sync assigned employees selected from Branch Management modal (handles both checked & unchecked)
    if (Array.isArray(input.assignedEmployeeIds)) {
      const checkedSet = new Set(input.assignedEmployeeIds);

      // 1. Deactivate PICs currently assigned to this branch who were UNCHECKED
      const currentBranchEmps = await tx
        .select({
          id: employeeProfiles.id,
          userId: employeeProfiles.userId,
          isActive: employeeProfiles.isActive,
          userRole: users.role,
        })
        .from(employeeProfiles)
        .innerJoin(users, eq(employeeProfiles.userId, users.id))
        .where(
          and(
            eq(employeeProfiles.branchId, b.id),
            isNull(employeeProfiles.archivedAt)
          )
        );

      for (const cur of currentBranchEmps) {
        if (cur.userRole === 'owner') continue;
        if (!checkedSet.has(cur.id)) {
          if (cur.isActive) {
            await tx
              .update(employeeProfiles)
              .set({ isActive: false, updatedAt: now })
              .where(eq(employeeProfiles.id, cur.id));
          }
          await tx
            .update(userBranchAssignments)
            .set({ isActive: false })
            .where(
              and(
                eq(userBranchAssignments.userId, cur.userId),
                eq(userBranchAssignments.branchId, b.id)
              )
            );
          if (cur.userRole !== 'owner') {
            await tx
              .update(users)
              .set({ isActive: false, updatedAt: now })
              .where(eq(users.id, cur.userId));
          }

          const openSess = await tx
            .select({ id: cashierSessions.id })
            .from(cashierSessions)
            .where(
              and(
                eq(cashierSessions.currentPicEmployeeId, cur.id),
                eq(cashierSessions.status, 'open')
              )
            );
          if (openSess.length > 0) {
            await tx
              .update(authSessions)
              .set({ revokedAt: now })
              .where(
                and(
                  inArray(
                    authSessions.cashierSessionId,
                    openSess.map((s) => s.id)
                  ),
                  isNull(authSessions.revokedAt)
                )
              );
          }
        }
      }

      // 2. Activate / assign CHECKED employees to this branch
      if (input.assignedEmployeeIds.length > 0) {
        const selectedEmps = await tx
          .select({
            id: employeeProfiles.id,
            userId: employeeProfiles.userId,
            branchId: employeeProfiles.branchId,
            isActive: employeeProfiles.isActive,
            userRole: users.role,
          })
          .from(employeeProfiles)
          .innerJoin(users, eq(employeeProfiles.userId, users.id))
          .where(
            and(
              inArray(employeeProfiles.id, input.assignedEmployeeIds),
              isNull(employeeProfiles.archivedAt)
            )
          );

        for (const emp of selectedEmps) {
          if (emp.userRole === 'owner') continue;
          if (emp.branchId !== b.id || !emp.isActive) {
            await tx
              .update(employeeProfiles)
              .set({ branchId: b.id, isActive: true, updatedAt: now })
              .where(eq(employeeProfiles.id, emp.id));
          }

          await tx
            .update(users)
            .set({ isActive: true, updatedAt: now })
            .where(eq(users.id, emp.userId));

          if (emp.branchId !== b.id) {
            await tx
              .update(userBranchAssignments)
              .set({ isPrimary: false, isActive: false })
              .where(eq(userBranchAssignments.userId, emp.userId));
          }

          await tx
            .insert(userBranchAssignments)
            .values({
              userId: emp.userId,
              branchId: b.id,
              isPrimary: true,
              isActive: true,
            })
            .onConflictDoUpdate({
              target: [
                userBranchAssignments.userId,
                userBranchAssignments.branchId,
              ],
              set: { isPrimary: true, isActive: true },
            });
        }
      }
    }

    await logAudit(
      {
        branchId: b.id,
        actorUserId: input.actorUserId,
        action: 'BRANCH_CONFIG_UPDATED',
        entityType: 'branch',
        entityId: b.id,
        afterJson: {
          code: row.code,
          name: row.name,
          latitude: row.latitude,
          longitude: row.longitude,
          radiusMeters: row.radiusMeters,
          maxGpsAccuracyMeters: row.maxGpsAccuracyMeters,
          allowNegativeStock: row.allowNegativeStock,
          assignedEmployeeCount: input.assignedEmployeeIds?.length,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return row;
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

  const [emp] = await db
    .select({ phone: employeeProfiles.phone })
    .from(employeeProfiles)
    .where(eq(employeeProfiles.userId, ownerUserId))
    .orderBy(asc(employeeProfiles.createdAt))
    .limit(1);

  return {
    ...owner,
    phone: emp?.phone ?? '',
  };
}

async function purgeLegacyOwnerUser(
  ownerIdToDelete: string,
  fallbackOwnerId: string
) {
  const db = getDb();
  await db.transaction(async (tx) => {
    await tx
      .update(accessPins)
      .set({ ownerUserId: fallbackOwnerId })
      .where(eq(accessPins.ownerUserId, ownerIdToDelete));
    await tx
      .update(authSessions)
      .set({ authenticatorUserId: fallbackOwnerId })
      .where(eq(authSessions.authenticatorUserId, ownerIdToDelete));
    await tx
      .update(cashierSessions)
      .set({ authenticatorUserId: fallbackOwnerId })
      .where(eq(cashierSessions.authenticatorUserId, ownerIdToDelete));

    const [targetEmp] = await tx
      .select({ id: employeeProfiles.id })
      .from(employeeProfiles)
      .where(eq(employeeProfiles.userId, ownerIdToDelete))
      .limit(1);

    if (targetEmp) {
      let [fallbackEmp] = await tx
        .select({ id: employeeProfiles.id })
        .from(employeeProfiles)
        .where(eq(employeeProfiles.userId, fallbackOwnerId))
        .limit(1);

      if (!fallbackEmp) {
        const [reassigned] = await tx
          .update(employeeProfiles)
          .set({ userId: fallbackOwnerId, updatedAt: new Date() })
          .where(eq(employeeProfiles.id, targetEmp.id))
          .returning({ id: employeeProfiles.id });
        fallbackEmp = reassigned;
      } else {
        await tx
          .update(orders)
          .set({ picEmployeeId: fallbackEmp.id })
          .where(eq(orders.picEmployeeId, targetEmp.id));
        await tx
          .update(cashierSessions)
          .set({ currentPicEmployeeId: fallbackEmp.id })
          .where(eq(cashierSessions.currentPicEmployeeId, targetEmp.id));
        await tx
          .update(cashierSessionMembers)
          .set({ employeeId: fallbackEmp.id })
          .where(eq(cashierSessionMembers.employeeId, targetEmp.id));
        await tx
          .delete(employeeProfiles)
          .where(eq(employeeProfiles.id, targetEmp.id));
      }
    }

    await tx
      .delete(userBranchAssignments)
      .where(eq(userBranchAssignments.userId, ownerIdToDelete));
    await tx.delete(users).where(eq(users.id, ownerIdToDelete));
  });
}

export async function listOwnerAccounts() {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  let rows = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
      isActive: users.isActive,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.role, 'owner'))
    .orderBy(asc(users.createdAt));

  // Automatically remove inactive legacy factory owner ("owner@tokoayamtelur.com")
  // once another active owner account is already present.
  const activeReplacement = rows.find(
    (r) => r.isActive && r.email !== 'owner@tokoayamtelur.com'
  );
  const legacyInactive = rows.find(
    (r) => !r.isActive && r.email === 'owner@tokoayamtelur.com'
  );
  if (activeReplacement && legacyInactive) {
    await purgeLegacyOwnerUser(legacyInactive.id, activeReplacement.id).catch(
      () => null
    );
    rows = await db
      .select({
        id: users.id,
        fullName: users.fullName,
        email: users.email,
        isActive: users.isActive,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.role, 'owner'))
      .orderBy(asc(users.createdAt));
  }

  return rows.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function deleteOwnerAccount(input: {
  ownerIdToDelete: string;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  if (input.actorUserId && input.ownerIdToDelete === input.actorUserId) {
    throw new ConflictError(
      'CANNOT_DELETE_CURRENT_OWNER',
      'Tidak dapat menghapus akun Owner yang sedang aktif digunakan login.'
    );
  }

  const allOwners = await db
    .select()
    .from(users)
    .where(eq(users.role, 'owner'));

  const target = allOwners.find((u) => u.id === input.ownerIdToDelete);
  if (!target) {
    throw new NotFoundError('Akun Owner tidak ditemukan.');
  }

  const remainingActive = allOwners.filter(
    (u) => u.id !== target.id && u.isActive
  );
  if (remainingActive.length === 0) {
    throw new ConflictError(
      'LAST_ACTIVE_OWNER',
      'Minimal harus tersisa 1 akun Owner yang aktif.'
    );
  }

  const fallbackOwner =
    remainingActive.find((u) => u.id === input.actorUserId) ??
    remainingActive[0];

  await purgeLegacyOwnerUser(target.id, fallbackOwner.id);

  await logAudit({
    actorUserId: input.actorUserId,
    action: 'OWNER_ACCOUNT_DELETED',
    entityType: 'user',
    entityId: target.id,
    beforeJson: { fullName: target.fullName, email: target.email },
    ipAddress: input.ipAddress,
  });

  return { id: target.id, email: target.email, deleted: true };
}

export async function createSecondaryOwnerAccount(input: {
  fullName: string;
  email: string;
  password: string;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const fullName = input.fullName.trim();
  const email = input.email.trim().toLowerCase();
  if (fullName.length < 2) {
    throw new ValidationError('Nama Owner minimal 2 karakter.');
  }
  if (!email) {
    throw new ValidationError('Email Owner wajib diisi.');
  }
  if (input.password.length < 8) {
    throw new ValidationError('Password Owner minimal 8 karakter.');
  }

  const [taken] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (taken) {
    throw new ConflictError('EMAIL_EXISTS', `Email "${email}" sudah terdaftar.`);
  }

  const [firstBranch] = await db
    .select()
    .from(branches)
    .where(eq(branches.isActive, true))
    .orderBy(asc(branches.createdAt))
    .limit(1);

  const passwordHash = await hashSecret(input.password);
  const created = await db.transaction(async (tx) => {
    const [newUser] = await tx
      .insert(users)
      .values({
        fullName,
        email,
        passwordHash,
        role: 'owner',
        isActive: true,
      })
      .returning();

    if (firstBranch) {
      await tx
        .insert(userBranchAssignments)
        .values({
          userId: newUser.id,
          branchId: firstBranch.id,
          isPrimary: true,
          isActive: true,
        })
        .onConflictDoNothing();

      await tx
        .insert(employeeProfiles)
        .values({
          userId: newUser.id,
          branchId: firstBranch.id,
          displayName: `${fullName} (Owner)`,
          phone: firstBranch.phone,
          notes: 'Akun Owner (PIN bersama Owner)',
          isActive: true,
        })
        .onConflictDoNothing();
    }

    await logAudit(
      {
        actorUserId: input.actorUserId,
        action: 'SECONDARY_OWNER_CREATED',
        entityType: 'user',
        entityId: newUser.id,
        afterJson: { fullName: newUser.fullName, email: newUser.email },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return newUser;
  });

  return {
    id: created.id,
    fullName: created.fullName,
    email: created.email,
    isActive: created.isActive,
    createdAt: created.createdAt.toISOString(),
  };
}

export async function setOwnerActiveBranch(input: {
  authSessionId: string;
  branchId: string;
  actorUserId: string | null;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const [branch] = await db
    .select({
      id: branches.id,
      code: branches.code,
      name: branches.name,
    })
    .from(branches)
    .where(and(eq(branches.id, input.branchId), eq(branches.isActive, true)))
    .limit(1);
  if (!branch) {
    throw new NotFoundError('Cabang tidak ditemukan atau sedang nonaktif.');
  }

  await db
    .update(authSessions)
    .set({ branchId: branch.id })
    .where(eq(authSessions.id, input.authSessionId));

  return branch;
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

interface PendingOwnerContactVerification {
  otpHash: string;
  newEmail: string | null;
  newPhone: string | null;
  channel: 'email' | 'phone';
  targetMasked: string;
  expiresAt: string;
  attempts: number;
}

const OWNER_CONTACT_OTP_TTL_MS = 10 * 60 * 1000; // 10 menit

function ownerContactVerifyKey(ownerUserId: string) {
  return `owner_contact_verify:${ownerUserId}`;
}

function maskEmailAddress(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return email;
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

function maskPhoneNumber(phone: string): string {
  const digits = phone.trim();
  if (digits.length <= 6) return digits;
  return `${digits.slice(0, 4)}****${digits.slice(-3)}`;
}

async function trySendVerificationEmail(params: {
  to: string;
  ownerName: string;
  otpCode: string;
}): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) return false;
  const from =
    process.env.EMAIL_FROM?.trim() ||
    'Kandang Ayam Babeh <onboarding@resend.dev>';
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: 'Kode Verifikasi Perubahan Email / Nomor HP Owner',
        text: `Halo ${params.ownerName},\n\nKode verifikasi 6 digit Anda untuk perubahan Email / Nomor HP Owner adalah: ${params.otpCode}\n\nKode berlaku selama 10 menit. Abaikan jika bukan Anda yang meminta perubahan ini.`,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function requestOwnerContactChangeVerification(input: {
  ownerUserId: string;
  currentPassword: string;
  newEmail?: string;
  newPhone?: string;
  channel: 'email' | 'phone';
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const [owner] = await db
    .select()
    .from(users)
    .where(eq(users.id, input.ownerUserId))
    .limit(1);
  if (!owner) throw new NotFoundError('Akun Owner tidak ditemukan.');
  if (!owner.passwordHash) {
    throw new ValidationError('Akun Owner belum memiliki password login.');
  }

  const passwordValid = await verifySecret(
    input.currentPassword,
    owner.passwordHash
  );
  if (!passwordValid) {
    throw new ValidationError('Password Owner saat ini tidak sesuai.');
  }

  const [emp] = await db
    .select({ id: employeeProfiles.id, phone: employeeProfiles.phone })
    .from(employeeProfiles)
    .where(eq(employeeProfiles.userId, owner.id))
    .orderBy(asc(employeeProfiles.createdAt))
    .limit(1);

  const currentEmail = (owner.email ?? '').trim().toLowerCase();
  const currentPhone = (emp?.phone ?? '').trim();

  const rawNewEmail = (input.newEmail ?? '').trim().toLowerCase();
  const rawNewPhone = (input.newPhone ?? '').trim();

  const emailChanged = Boolean(rawNewEmail) && rawNewEmail !== currentEmail;
  const phoneChanged = Boolean(rawNewPhone) && rawNewPhone !== currentPhone;

  if (!emailChanged && !phoneChanged) {
    throw new ValidationError(
      'Masukkan Email baru dan/atau Nomor HP baru yang berbeda dari data saat ini.'
    );
  }

  if (emailChanged) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawNewEmail)) {
      throw new ValidationError('Format email baru tidak valid.');
    }
    const [taken] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.email, rawNewEmail), ne(users.id, owner.id)))
      .limit(1);
    if (taken) {
      throw new ConflictError(
        'EMAIL_EXISTS',
        `Email "${rawNewEmail}" sudah digunakan akun lain.`
      );
    }
  }

  if (phoneChanged) {
    const digitsOnly = rawNewPhone.replace(/\D/g, '');
    if (digitsOnly.length < 8 || rawNewPhone.length > 30) {
      throw new ValidationError(
        'Nomor HP baru minimal 8 digit angka dan maksimal 30 karakter.'
      );
    }
  }

  const verificationTargetEmail = emailChanged ? rawNewEmail : currentEmail;
  const verificationTargetPhone = phoneChanged ? rawNewPhone : currentPhone;

  if (input.channel === 'email' && !verificationTargetEmail) {
    throw new ValidationError(
      'Alamat email tujuan verifikasi tidak tersedia. Isi Email baru terlebih dahulu.'
    );
  }
  if (input.channel === 'phone' && !verificationTargetPhone) {
    throw new ValidationError(
      'Nomor HP tujuan verifikasi tidak tersedia. Isi Nomor HP baru terlebih dahulu.'
    );
  }

  const otpCode = String(randomInt(100000, 1000000));
  const otpHash = await hashSecret(otpCode);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + OWNER_CONTACT_OTP_TTL_MS);
  const targetMasked =
    input.channel === 'email'
      ? maskEmailAddress(verificationTargetEmail)
      : maskPhoneNumber(verificationTargetPhone);

  const payload: PendingOwnerContactVerification = {
    otpHash,
    newEmail: emailChanged ? rawNewEmail : null,
    newPhone: phoneChanged ? rawNewPhone : null,
    channel: input.channel,
    targetMasked,
    expiresAt: expiresAt.toISOString(),
    attempts: 0,
  };

  const settingKey = ownerContactVerifyKey(owner.id);
  await db
    .insert(appSettings)
    .values({
      key: settingKey,
      valueJson: payload,
      updatedBy: owner.id,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: {
        valueJson: payload,
        updatedBy: owner.id,
        updatedAt: now,
      },
    });

  let deliveryMode: 'email_sent' | 'standalone' = 'standalone';
  if (input.channel === 'email') {
    const sent = await trySendVerificationEmail({
      to: verificationTargetEmail,
      ownerName: owner.fullName,
      otpCode,
    });
    if (sent) {
      deliveryMode = 'email_sent';
    }
  }

  await logAudit({
    actorUserId: owner.id,
    action: 'OWNER_CONTACT_VERIFICATION_REQUESTED',
    entityType: 'user',
    entityId: owner.id,
    afterJson: {
      channel: input.channel,
      targetMasked,
      deliveryMode,
      changingEmail: emailChanged,
      changingPhone: phoneChanged,
    },
    ipAddress: input.ipAddress,
  });

  return {
    channel: input.channel,
    targetMasked,
    expiresAt: expiresAt.toISOString(),
    deliveryMode,
    ...(deliveryMode === 'standalone' ? { verificationCode: otpCode } : {}),
  };
}

export async function confirmOwnerContactChange(input: {
  ownerUserId: string;
  otpCode: string;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const settingKey = ownerContactVerifyKey(input.ownerUserId);

  const [row] = await db
    .select({ valueJson: appSettings.valueJson })
    .from(appSettings)
    .where(eq(appSettings.key, settingKey))
    .limit(1);

  const pending = row?.valueJson as PendingOwnerContactVerification | undefined;
  if (!pending || !pending.otpHash) {
    throw new ValidationError(
      'Belum ada permintaan verifikasi aktif. Kirim kode verifikasi terlebih dahulu.'
    );
  }

  const now = new Date();
  if (new Date(pending.expiresAt).getTime() < now.getTime()) {
    await db.delete(appSettings).where(eq(appSettings.key, settingKey));
    throw new ValidationError(
      'Kode verifikasi sudah kedaluwarsa. Silakan kirim ulang kode baru.'
    );
  }

  if ((pending.attempts ?? 0) >= 5) {
    await db.delete(appSettings).where(eq(appSettings.key, settingKey));
    throw new ValidationError(
      'Terlalu banyak percobaan kode salah. Silakan minta kode verifikasi baru.'
    );
  }

  const codeValid = await verifySecret(input.otpCode.trim(), pending.otpHash);
  if (!codeValid) {
    const nextPayload: PendingOwnerContactVerification = {
      ...pending,
      attempts: (pending.attempts ?? 0) + 1,
    };
    await db
      .update(appSettings)
      .set({ valueJson: nextPayload, updatedAt: now })
      .where(eq(appSettings.key, settingKey));
    throw new ValidationError('Kode verifikasi 6 digit tidak sesuai.');
  }

  const result = await db.transaction(async (tx) => {
    const [owner] = await tx
      .select()
      .from(users)
      .where(eq(users.id, input.ownerUserId))
      .limit(1);
    if (!owner) throw new NotFoundError('Akun Owner tidak ditemukan.');

    const [emp] = await tx
      .select()
      .from(employeeProfiles)
      .where(eq(employeeProfiles.userId, owner.id))
      .orderBy(asc(employeeProfiles.createdAt))
      .limit(1);

    const prevEmail = owner.email ?? '';
    const prevPhone = emp?.phone ?? '';
    let finalEmail = prevEmail;
    let finalPhone = prevPhone;

    if (pending.newEmail && pending.newEmail !== prevEmail) {
      const [taken] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.email, pending.newEmail), ne(users.id, owner.id)))
        .limit(1);
      if (taken) {
        throw new ConflictError(
          'EMAIL_EXISTS',
          `Email "${pending.newEmail}" sudah digunakan akun lain.`
        );
      }
      await tx
        .update(users)
        .set({ email: pending.newEmail, updatedAt: now })
        .where(eq(users.id, owner.id));
      finalEmail = pending.newEmail;
    }

    if (pending.newPhone && pending.newPhone !== prevPhone) {
      if (emp) {
        await tx
          .update(employeeProfiles)
          .set({ phone: pending.newPhone, updatedAt: now })
          .where(eq(employeeProfiles.userId, owner.id));
      } else {
        const [firstBranch] = await tx
          .select({ id: branches.id })
          .from(branches)
          .where(eq(branches.isActive, true))
          .orderBy(asc(branches.createdAt))
          .limit(1);
        if (firstBranch) {
          await tx.insert(employeeProfiles).values({
            userId: owner.id,
            branchId: firstBranch.id,
            displayName: `${owner.fullName} (Owner)`,
            phone: pending.newPhone,
            notes: 'Akun Owner',
            isActive: true,
          });
        }
      }
      finalPhone = pending.newPhone;
    }

    await tx.delete(appSettings).where(eq(appSettings.key, settingKey));

    await logAudit(
      {
        actorUserId: owner.id,
        action: 'OWNER_CONTACT_VERIFIED_UPDATED',
        entityType: 'user',
        entityId: owner.id,
        beforeJson: { email: prevEmail, phone: prevPhone },
        afterJson: {
          email: finalEmail,
          phone: finalPhone,
          verifiedVia: pending.channel,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return { email: finalEmail, phone: finalPhone };
  });

  return {
    updated: true,
    email: result.email,
    phone: result.phone,
  };
}

// ============================================================================
// RECEIPT SETTINGS (PER BRANCH)
// ============================================================================

export async function getReceiptSettingsForOwner(
  requestedBranchId?: string | null
) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const branchRows = await db
    .select({
      id: branches.id,
      code: branches.code,
      name: branches.name,
      address: branches.address,
      phone: branches.phone,
    })
    .from(branches)
    .where(eq(branches.isActive, true))
    .orderBy(asc(branches.createdAt));

  const targetBranch =
    (requestedBranchId
      ? branchRows.find((b) => b.id === requestedBranchId)
      : undefined) ?? branchRows[0];

  if (!targetBranch) {
    return {
      branches: [],
      branchId: null,
      branchName: 'Cabang Utama',
      settings: {
        id: '',
        branchId: null,
        businessName: 'KANDANG AYAM BABEH',
        logoUrl: '',
        showLogo: false,
        address: '',
        phone: '',
        footerMessage:
          'Terima kasih telah berbelanja. Simpan struk ini sebagai bukti transaksi.',
        paperWidthMm: '58' as const,
      },
    };
  }

  const [branchSetting] = await db
    .select()
    .from(receiptSettings)
    .where(eq(receiptSettings.branchId, targetBranch.id))
    .limit(1);

  const [globalFallback] = !branchSetting
    ? await db.select().from(receiptSettings).limit(1)
    : [];

  const normalizedSettings = branchSetting
    ? {
        ...branchSetting,
        logoUrl:
          branchSetting.logoUrl ||
          (branchSetting.showLogo ? '/logo-kandang-babeh.png' : ''),
      }
    : {
        id: '',
        branchId: targetBranch.id,
        businessName: globalFallback?.businessName || 'KANDANG AYAM BABEH',
        logoUrl:
          globalFallback?.logoUrl ||
          (globalFallback?.showLogo ? '/logo-kandang-babeh.png' : ''),
        showLogo: globalFallback?.showLogo ?? false,
        address: targetBranch.address,
        phone: targetBranch.phone,
        footerMessage:
          globalFallback?.footerMessage ||
          'Terima kasih telah berbelanja. Simpan struk ini sebagai bukti transaksi.',
        paperWidthMm:
          globalFallback?.paperWidthMm === '80' ? ('80' as const) : ('58' as const),
      };

  return {
    branches: branchRows,
    branchId: targetBranch.id,
    branchName: targetBranch.name,
    settings: normalizedSettings,
  };
}

export async function updateReceiptSettingsForOwner(input: {
  branchId?: string | null;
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

  let targetBranchId = input.branchId || null;
  if (!targetBranchId) {
    const [firstBranch] = await db
      .select({ id: branches.id })
      .from(branches)
      .where(eq(branches.isActive, true))
      .orderBy(asc(branches.createdAt))
      .limit(1);
    targetBranchId = firstBranch?.id ?? null;
  }

  const [existing] = targetBranchId
    ? await db
        .select()
        .from(receiptSettings)
        .where(eq(receiptSettings.branchId, targetBranchId))
        .limit(1)
    : await db.select().from(receiptSettings).limit(1);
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
        branchId: targetBranchId,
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
    branchId: targetBranchId,
    actorUserId: input.actorUserId,
    action: 'RECEIPT_SETTINGS_UPDATED',
    entityType: 'receipt_settings',
    entityId: saved.id,
    afterJson: {
      branchId: targetBranchId,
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

// ============================================================================
// RETAIL ECERAN MARKUP (< 1 KG / DEFAULT UNIT)
// ============================================================================

const RETAIL_MARKUP_KEY = 'retail_markup_percent';

export async function getRetailMarkupPercent(): Promise<number> {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const [row] = await db
    .select({ valueJson: appSettings.valueJson })
    .from(appSettings)
    .where(eq(appSettings.key, RETAIL_MARKUP_KEY))
    .limit(1);

  const raw = (row?.valueJson as { percent?: unknown } | undefined)?.percent;
  const num = Number(raw);
  if (Number.isFinite(num) && num >= 0 && num <= 100) {
    return num;
  }
  return 10;
}

export async function updateRetailMarkupPercent(input: {
  percent: number;
  actorUserId: string | null;
  ipAddress: string;
}) {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const num = Number(input.percent);
  if (!Number.isFinite(num) || num < 0 || num > 100) {
    throw new ValidationError('Persentase kenaikan eceran harus antara 0% hingga 100%.');
  }
  const cleanPercent = Math.round(num * 100) / 100;
  const prevPercent = await getRetailMarkupPercent();
  const now = new Date();

  await db
    .insert(appSettings)
    .values({
      key: RETAIL_MARKUP_KEY,
      valueJson: { percent: cleanPercent },
      updatedBy: input.actorUserId,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: {
        valueJson: { percent: cleanPercent },
        updatedBy: input.actorUserId,
        updatedAt: now,
      },
    });

  await logAudit({
    actorUserId: input.actorUserId,
    action: 'RETAIL_MARKUP_UPDATED',
    entityType: 'app_settings',
    entityId: RETAIL_MARKUP_KEY,
    beforeJson: { percent: prevPercent },
    afterJson: { percent: cleanPercent },
    ipAddress: input.ipAddress,
  });

  return { percent: cleanPercent };
}
