import { and, desc, eq, gt, inArray, isNull, ne, or } from 'drizzle-orm';
import {
  accessPins,
  authSessions,
  branches,
  cashClosings,
  cashierSessionMembers,
  cashierSessions,
  employeeProfiles,
  locationVerificationLogs,
  users,
} from '@drizzle/schema';
import {
  generateSessionToken,
  hashSessionToken,
  verifySecret,
} from '@/lib/auth/crypto';
import {
  assertWithinRateLimit,
  recordAuthAttempt,
} from '@/lib/auth/rate-limit';
import type { ActiveAuthContext } from '@/lib/auth/session';
import { getDb } from '@/lib/db';
import { ensureDatabaseBootstrapped } from '@/lib/db/bootstrap';
import { validateBranchLocation } from '@/lib/geo/haversine';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '@/lib/utils/errors';
import { logAudit } from './audit.service';

const CHALLENGE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const OWNER_SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const CASHIER_SESSION_TTL_MS = 14 * 60 * 60 * 1000; // 14 hours

export interface VerifyPinResult {
  pinType: 'owner' | 'branch_employee';
  challengeToken: string;
  ownerName?: string;
  branches: Array<{
    id: string;
    code: string;
    name: string;
    address: string;
    radiusMeters: number;
    maxGpsAccuracyMeters: number;
  }>;
  branch?: {
    id: string;
    code: string;
    name: string;
    address: string;
    radiusMeters: number;
    maxGpsAccuracyMeters: number;
  };
}

export async function verifyPinStep(
  rawPin: string,
  ipAddress: string,
  userAgent: string
): Promise<VerifyPinResult> {
  await ensureDatabaseBootstrapped();
  await assertWithinRateLimit(ipAddress, 'pin');

  const pin = rawPin.trim();
  if (!/^\d{4,12}$/.test(pin)) {
    throw new ValidationError('PIN harus berupa 4 hingga 12 digit angka.');
  }

  const db = getDb();
  const activePins = await db
    .select()
    .from(accessPins)
    .where(eq(accessPins.isActive, true));

  let matchedPin: (typeof activePins)[number] | null = null;
  for (const candidate of activePins) {
    const ok = await verifySecret(pin, candidate.pinHash);
    if (ok) {
      matchedPin = candidate;
      break;
    }
  }

  if (!matchedPin) {
    await recordAuthAttempt({ ipAddress, attemptType: 'pin', success: false });
    await logAudit({
      action: 'PIN_LOGIN_FAILED',
      entityType: 'access_pin',
      reason: 'PIN tidak dikenali atau nonaktif',
      ipAddress,
    });
    throw new UnauthorizedError('PIN tidak valid atau sudah dinonaktifkan.');
  }

  await recordAuthAttempt({
    ipAddress,
    branchId: matchedPin.branchId,
    attemptType: 'pin',
    success: true,
  });

  const challengeRaw = generateSessionToken();
  const challengeHash = hashSessionToken(challengeRaw);
  const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);

  if (matchedPin.pinType === 'owner') {
    if (!matchedPin.ownerUserId) {
      throw new UnauthorizedError('PIN Owner tidak terhubung ke akun Owner aktif.');
    }
    const [owner] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, matchedPin.ownerUserId), eq(users.isActive, true)))
      .limit(1);

    if (!owner || owner.role !== 'owner') {
      throw new UnauthorizedError('Akun Owner tidak aktif.');
    }

    const activeBranches = await db
      .select()
      .from(branches)
      .where(eq(branches.isActive, true));

    await db.insert(authSessions).values({
      tokenHash: challengeHash,
      sessionKind: 'owner_pin_challenge',
      authenticatorUserId: owner.id,
      branchId: activeBranches[0]?.id ?? null,
      pinId: matchedPin.id,
      ipAddress,
      userAgent,
      expiresAt,
    });

    await logAudit({
      actorUserId: owner.id,
      action: 'OWNER_PIN_VERIFIED',
      entityType: 'access_pin',
      entityId: matchedPin.id,
      ipAddress,
    });

    return {
      pinType: 'owner',
      challengeToken: challengeRaw,
      ownerName: owner.fullName,
      branches: activeBranches.map((b) => ({
        id: b.id,
        code: b.code,
        name: b.name,
        address: b.address,
        radiusMeters: b.radiusMeters,
        maxGpsAccuracyMeters: b.maxGpsAccuracyMeters,
      })),
    };
  }

  // Branch Shared Employee PIN
  if (!matchedPin.branchId) {
    throw new UnauthorizedError('PIN karyawan tidak terhubung ke cabang aktif.');
  }
  const [branch] = await db
    .select()
    .from(branches)
    .where(and(eq(branches.id, matchedPin.branchId), eq(branches.isActive, true)))
    .limit(1);

  if (!branch) {
    throw new ForbiddenError('Cabang yang terhubung dengan PIN ini sedang nonaktif.');
  }

  await db.insert(authSessions).values({
    tokenHash: challengeHash,
    sessionKind: 'employee_pin_challenge',
    authenticatorUserId: null,
    branchId: branch.id,
    pinId: matchedPin.id,
    ipAddress,
    userAgent,
    expiresAt,
  });

  await logAudit({
    branchId: branch.id,
    action: 'BRANCH_EMPLOYEE_PIN_VERIFIED',
    entityType: 'access_pin',
    entityId: matchedPin.id,
    afterJson: { branchCode: branch.code, branchName: branch.name },
    ipAddress,
  });

  return {
    pinType: 'branch_employee',
    challengeToken: challengeRaw,
    branches: [],
    branch: {
      id: branch.id,
      code: branch.code,
      name: branch.name,
      address: branch.address,
      radiusMeters: branch.radiusMeters,
      maxGpsAccuracyMeters: branch.maxGpsAccuracyMeters,
    },
  };
}

export async function loginOwnerWithCredentials(input: {
  challengeSessionId: string;
  challengeKind: string;
  challengeOwnerId: string | null;
  email: string;
  password: string;
  ipAddress: string;
  userAgent: string;
}): Promise<{
  sessionToken: string;
  owner: { id: string; fullName: string; email: string };
}> {
  await ensureDatabaseBootstrapped();
  await assertWithinRateLimit(input.ipAddress, 'owner_email');

  if (
    (input.challengeKind !== 'owner_pin_challenge' &&
      input.challengeKind !== 'owner_location_passed') ||
    !input.challengeOwnerId
  ) {
    throw new UnauthorizedError(
      'Verifikasi PIN Owner diperlukan sebelum login email dan password.'
    );
  }

  const db = getDb();
  const normalizedEmail = input.email.trim().toLowerCase();

  const [owner] = await db
    .select()
    .from(users)
    .where(
      and(
        eq(users.email, normalizedEmail),
        eq(users.role, 'owner'),
        eq(users.isActive, true)
      )
    )
    .limit(1);

  if (!owner || !owner.passwordHash) {
    await recordAuthAttempt({
      ipAddress: input.ipAddress,
      attemptType: 'owner_email',
      success: false,
    });
    await logAudit({
      actorUserId: input.challengeOwnerId,
      action: 'OWNER_EMAIL_LOGIN_FAILED',
      entityType: 'user',
      reason: 'Email atau password Owner tidak cocok',
      ipAddress: input.ipAddress,
    });
    throw new UnauthorizedError('Email atau password Owner salah.');
  }

  const passwordValid = await verifySecret(input.password, owner.passwordHash);
  if (!passwordValid) {
    await recordAuthAttempt({
      ipAddress: input.ipAddress,
      attemptType: 'owner_email',
      success: false,
    });
    await logAudit({
      actorUserId: owner.id,
      action: 'OWNER_EMAIL_LOGIN_FAILED',
      entityType: 'user',
      entityId: owner.id,
      reason: 'Password salah',
      ipAddress: input.ipAddress,
    });
    throw new UnauthorizedError('Email atau password Owner salah.');
  }

  await recordAuthAttempt({
    ipAddress: input.ipAddress,
    attemptType: 'owner_email',
    success: true,
  });

  const rawSessionToken = generateSessionToken();
  const sessionTokenHash = hashSessionToken(rawSessionToken);
  const expiresAt = new Date(Date.now() + OWNER_SESSION_TTL_MS);

  await db.transaction(async (tx) => {
    await tx
      .update(authSessions)
      .set({ revokedAt: new Date() })
      .where(eq(authSessions.id, input.challengeSessionId));

    await tx.insert(authSessions).values({
      tokenHash: sessionTokenHash,
      sessionKind: 'owner_full',
      authenticatorUserId: owner.id,
      branchId: null,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      expiresAt,
    });

    await logAudit(
      {
        actorUserId: owner.id,
        action: 'OWNER_FULL_LOGIN_SUCCESS',
        entityType: 'user',
        entityId: owner.id,
        ipAddress: input.ipAddress,
      },
      tx
    );
  });

  return {
    sessionToken: rawSessionToken,
    owner: {
      id: owner.id,
      fullName: owner.fullName,
      email: owner.email ?? normalizedEmail,
    },
  };
}

export async function verifyEmployeeBranchLocation(input: {
  challengeSessionId: string;
  challengeKind: string;
  branchId: string | null;
  requestedBranchId?: string | null;
  pinId: string | null;
  latitude?: number | null;
  longitude?: number | null;
  accuracyMeters?: number | null;
  clientStatus?: 'ok' | 'permission_denied' | 'unavailable';
  ipAddress: string;
  userAgent: string;
}): Promise<{
  passed: boolean;
  status: string;
  distanceMeters: number | null;
  radiusLimitMeters: number;
  message: string;
}> {
  const isOwnerChallenge =
    input.challengeKind === 'owner_pin_challenge' ||
    input.challengeKind === 'owner_location_passed';
  const isEmployeeChallenge =
    input.challengeKind === 'employee_pin_challenge' ||
    input.challengeKind === 'employee_location_passed';

  const targetBranchId = isOwnerChallenge
    ? input.requestedBranchId || input.branchId
    : input.branchId;

  if ((!isOwnerChallenge && !isEmployeeChallenge) || !targetBranchId) {
    throw new UnauthorizedError(
      'Sesi verifikasi PIN cabang tidak valid. Silakan masukkan PIN kembali.'
    );
  }

  const db = getDb();
  const [branch] = await db
    .select()
    .from(branches)
    .where(and(eq(branches.id, targetBranchId), eq(branches.isActive, true)))
    .limit(1);

  if (!branch) {
    throw new NotFoundError('Cabang tidak ditemukan atau nonaktif.');
  }

  if (
    input.clientStatus === 'permission_denied' ||
    input.clientStatus === 'unavailable'
  ) {
    const status = input.clientStatus;
    await db.insert(locationVerificationLogs).values({
      branchId: branch.id,
      pinId: input.pinId,
      latitude: null,
      longitude: null,
      accuracyMeters: null,
      distanceMeters: null,
      radiusLimitMeters: branch.radiusMeters,
      status,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
    });

    await logAudit({
      branchId: branch.id,
      action: 'LOCATION_VERIFICATION_FAILED',
      entityType: 'branch',
      entityId: branch.id,
      afterJson: { status },
      ipAddress: input.ipAddress,
    });

    return {
      passed: false,
      status,
      distanceMeters: null,
      radiusLimitMeters: branch.radiusMeters,
      message:
        status === 'permission_denied'
          ? 'Izin lokasi ditolak oleh browser. Aktifkan izin lokasi di pengaturan browser lalu tekan Coba Lagi.'
          : 'GPS perangkat belum tersedia. Pastikan GPS/Lokasi perangkat menyala lalu tekan Coba Lagi.',
    };
  }

  const evalResult = validateBranchLocation({
    deviceLatitude: Number(input.latitude),
    deviceLongitude: Number(input.longitude),
    accuracyMeters: Number(input.accuracyMeters),
    branchLatitude: Number(branch.latitude),
    branchLongitude: Number(branch.longitude),
    radiusLimitMeters: branch.radiusMeters,
    maxGpsAccuracyMeters: branch.maxGpsAccuracyMeters,
  });

  const [logRow] = await db
    .insert(locationVerificationLogs)
    .values({
      branchId: branch.id,
      pinId: input.pinId,
      latitude:
        typeof input.latitude === 'number' && Number.isFinite(input.latitude)
          ? input.latitude.toFixed(7)
          : null,
      longitude:
        typeof input.longitude === 'number' && Number.isFinite(input.longitude)
          ? input.longitude.toFixed(7)
          : null,
      accuracyMeters:
        typeof input.accuracyMeters === 'number' &&
        Number.isFinite(input.accuracyMeters)
          ? input.accuracyMeters.toFixed(2)
          : null,
      distanceMeters: evalResult.distanceMeters.toFixed(2),
      radiusLimitMeters: branch.radiusMeters,
      status: evalResult.status,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
    })
    .returning();

  if (evalResult.passed) {
    await db
      .update(authSessions)
      .set({
        sessionKind: isOwnerChallenge
          ? 'owner_location_passed'
          : 'employee_location_passed',
        branchId: branch.id,
        locationLogId: logRow.id,
      })
      .where(eq(authSessions.id, input.challengeSessionId));

    await logAudit({
      branchId: branch.id,
      action: 'LOCATION_VERIFICATION_PASSED',
      entityType: 'location_verification_log',
      entityId: logRow.id,
      afterJson: {
        distanceMeters: evalResult.distanceMeters,
        accuracyMeters: input.accuracyMeters,
      },
      ipAddress: input.ipAddress,
    });
  } else {
    await logAudit({
      branchId: branch.id,
      action: 'LOCATION_VERIFICATION_FAILED',
      entityType: 'location_verification_log',
      entityId: logRow.id,
      afterJson: {
        status: evalResult.status,
        distanceMeters: evalResult.distanceMeters,
        accuracyMeters: input.accuracyMeters,
      },
      ipAddress: input.ipAddress,
    });
  }

  return {
    passed: evalResult.passed,
    status: evalResult.status,
    distanceMeters: evalResult.distanceMeters,
    radiusLimitMeters: branch.radiusMeters,
    message: evalResult.message,
  };
}

export async function listActivePicsForBranch(
  branchId: string,
  options?: { includeOwners?: boolean }
) {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const includeOwners = options?.includeOwners === true;

  // Ensure every active Owner user automatically has an active PIC profile across all branches
  if (includeOwners) {
    const activeOwners = await db
      .select({ id: users.id, fullName: users.fullName })
      .from(users)
      .where(and(eq(users.role, 'owner'), eq(users.isActive, true)));

    if (activeOwners.length > 0) {
      const ownerIds = activeOwners.map((o) => o.id);
      const existingOwnerProfiles = await db
        .select({
          id: employeeProfiles.id,
          userId: employeeProfiles.userId,
          isActive: employeeProfiles.isActive,
          archivedAt: employeeProfiles.archivedAt,
        })
        .from(employeeProfiles)
        .where(inArray(employeeProfiles.userId, ownerIds));

      const mapByUser = new Map(
        existingOwnerProfiles.map((p) => [p.userId, p])
      );
      const now = new Date();
      for (const owner of activeOwners) {
        const existing = mapByUser.get(owner.id);
        if (!existing) {
          await db
            .insert(employeeProfiles)
            .values({
              userId: owner.id,
              branchId,
              displayName: `${owner.fullName} (Owner)`,
              phone: '',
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
  }

  const rows = await db
    .select({
      id: employeeProfiles.id,
      userId: employeeProfiles.userId,
      displayName: employeeProfiles.displayName,
      phone: employeeProfiles.phone,
      branchId: employeeProfiles.branchId,
    })
    .from(employeeProfiles)
    .innerJoin(users, eq(employeeProfiles.userId, users.id))
    .where(
      and(
        includeOwners
          ? or(eq(employeeProfiles.branchId, branchId), eq(users.role, 'owner'))
          : and(
              eq(employeeProfiles.branchId, branchId),
              ne(users.role, 'owner')
            ),
        eq(employeeProfiles.isActive, true),
        isNull(employeeProfiles.archivedAt),
        eq(users.isActive, true)
      )
    )
    .orderBy(employeeProfiles.displayName);

  return rows;
}

/**
 * Checks whether the target branch already has a running opening cash amount (> 0)
 * entered since the branch's last Penutupan Kas (cash_closings).
 * While Owner has not performed Penutupan Kas (or Reset Rp 0), that opening cash
 * stays locked and continues seamlessly across cashier restarts / shift changes.
 */
export async function getActiveLockedOpeningCashForBranch(
  branchId: string
): Promise<{ isLocked: boolean; openingCashIdr: string | null }> {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const [lastClosing] = await db
    .select({ closedAt: cashClosings.closedAt })
    .from(cashClosings)
    .where(eq(cashClosings.branchId, branchId))
    .orderBy(desc(cashClosings.closedAt))
    .limit(1);

  const sessionRows = await db
    .select({
      openingCashIdr: cashierSessions.openingCashIdr,
    })
    .from(cashierSessions)
    .where(
      lastClosing
        ? and(
            eq(cashierSessions.branchId, branchId),
            gt(cashierSessions.startedAt, lastClosing.closedAt)
          )
        : eq(cashierSessions.branchId, branchId)
    )
    .orderBy(desc(cashierSessions.startedAt))
    .limit(50);

  const running = sessionRows.find((s) => Number(s.openingCashIdr) > 0);
  if (!running) {
    return { isLocked: false, openingCashIdr: null };
  }
  return {
    isLocked: true,
    openingCashIdr: running.openingCashIdr,
  };
}

export async function startCashierSession(input: {
  challengeSessionId: string;
  challengeKind: string;
  authenticatorUserId: string | null;
  challengeBranchId: string | null;
  locationLogId: string | null;
  requestedBranchId: string;
  picEmployeeId: string;
  openingCashIdr: string;
  deviceInfo: string;
  ipAddress: string;
  userAgent: string;
}): Promise<{
  sessionToken: string;
  cashierSessionId: string;
  sessionNumber: string;
}> {
  await ensureDatabaseBootstrapped();
  const isOwnerMode = input.challengeKind === 'owner_location_passed';
  const isEmployeeMode = input.challengeKind === 'employee_location_passed';

  if (!isOwnerMode && !isEmployeeMode) {
    throw new ForbiddenError(
      'Verifikasi PIN atau verifikasi lokasi GPS cabang belum selesai.'
    );
  }

  // Verified GPS session must match the requested branch
  if (input.challengeBranchId !== input.requestedBranchId) {
    throw new ForbiddenError(
      'Verifikasi lokasi GPS harus dilakukan pada cabang yang dipilih.'
    );
  }

  const db = getDb();
  const [branch] = await db
    .select()
    .from(branches)
    .where(
      and(eq(branches.id, input.requestedBranchId), eq(branches.isActive, true))
    )
    .limit(1);

  if (!branch) {
    throw new NotFoundError('Cabang tidak ditemukan atau sedang nonaktif.');
  }

  // Validate active PIC strictly matches login mode (Employee PIN excludes Owner PIC)
  const [pic] = await db
    .select({
      id: employeeProfiles.id,
      userId: employeeProfiles.userId,
      displayName: employeeProfiles.displayName,
      branchId: employeeProfiles.branchId,
      isActive: employeeProfiles.isActive,
    })
    .from(employeeProfiles)
    .innerJoin(users, eq(employeeProfiles.userId, users.id))
    .where(
      and(
        eq(employeeProfiles.id, input.picEmployeeId),
        isOwnerMode
          ? or(eq(employeeProfiles.branchId, branch.id), eq(users.role, 'owner'))
          : and(
              eq(employeeProfiles.branchId, branch.id),
              ne(users.role, 'owner')
            ),
        eq(employeeProfiles.isActive, true),
        isNull(employeeProfiles.archivedAt),
        eq(users.isActive, true)
      )
    )
    .limit(1);

  if (!pic) {
    throw new ValidationError(
      'PIC kasir wajib dipilih dari daftar karyawan aktif pada cabang ini.'
    );
  }

  const rawSessionToken = generateSessionToken();
  const sessionTokenHash = hashSessionToken(rawSessionToken);
  const expiresAt = new Date(Date.now() + CASHIER_SESSION_TTL_MS);

  // Enforce locked running opening cash while Owner has not closed cash for this branch
  const lockedOpening = await getActiveLockedOpeningCashForBranch(branch.id);
  const effectiveOpeningCashIdr =
    lockedOpening.isLocked && lockedOpening.openingCashIdr
      ? lockedOpening.openingCashIdr
      : input.openingCashIdr || '0.00';

  const now = new Date();
  const dateCode = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(now)
    .replace(/-/g, '');
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  const sessionNumber = `SES-${branch.code}-${dateCode}-${randomSuffix}`;

  const created = await db.transaction(async (tx) => {
    await tx
      .update(authSessions)
      .set({ revokedAt: now })
      .where(eq(authSessions.id, input.challengeSessionId));

    // Enforce single-device session: revoke previous active cashier sessions and close their cashier_sessions
    const supersededCashierIds = new Set<string>();

    if (isEmployeeMode) {
      const prevEmpAuth = await tx
        .update(authSessions)
        .set({ revokedAt: now })
        .where(
          and(
            eq(authSessions.sessionKind, 'employee_cashier'),
            eq(authSessions.branchId, branch.id),
            isNull(authSessions.revokedAt)
          )
        )
        .returning({ cashierSessionId: authSessions.cashierSessionId });
      for (const row of prevEmpAuth) {
        if (row.cashierSessionId) supersededCashierIds.add(row.cashierSessionId);
      }
    } else if (isOwnerMode && input.authenticatorUserId) {
      const prevOwnerAuth = await tx
        .update(authSessions)
        .set({ revokedAt: now })
        .where(
          and(
            eq(authSessions.sessionKind, 'owner_cashier'),
            eq(authSessions.authenticatorUserId, input.authenticatorUserId),
            isNull(authSessions.revokedAt)
          )
        )
        .returning({ cashierSessionId: authSessions.cashierSessionId });
      for (const row of prevOwnerAuth) {
        if (row.cashierSessionId) supersededCashierIds.add(row.cashierSessionId);
      }
    }

    // Also revoke any active cashier auth session where the exact same PIC is currently logged in
    const samePicOpenSessions = await tx
      .select({ id: cashierSessions.id })
      .from(cashierSessions)
      .where(
        and(
          eq(cashierSessions.currentPicEmployeeId, pic.id),
          eq(cashierSessions.status, 'open')
        )
      );
    if (samePicOpenSessions.length > 0) {
      for (const s of samePicOpenSessions) {
        supersededCashierIds.add(s.id);
      }
      await tx
        .update(authSessions)
        .set({ revokedAt: now })
        .where(
          and(
            inArray(
              authSessions.cashierSessionId,
              samePicOpenSessions.map((s) => s.id)
            ),
            isNull(authSessions.revokedAt)
          )
        );
    }

    if (supersededCashierIds.size > 0) {
      const idsToClose = Array.from(supersededCashierIds);
      await tx
        .update(cashierSessionMembers)
        .set({ endedAt: now })
        .where(
          and(
            inArray(cashierSessionMembers.cashierSessionId, idsToClose),
            isNull(cashierSessionMembers.endedAt)
          )
        );
      await tx
        .update(cashierSessions)
        .set({ status: 'closed', endedAt: now, updatedAt: now })
        .where(
          and(
            inArray(cashierSessions.id, idsToClose),
            eq(cashierSessions.status, 'open')
          )
        );
    }

    const [cs] = await tx
      .insert(cashierSessions)
      .values({
        sessionNumber,
        branchId: branch.id,
        authenticatorUserId: isOwnerMode ? input.authenticatorUserId : null,
        authMethod: isOwnerMode ? 'owner_pin' : 'branch_employee_pin',
        currentPicEmployeeId: pic.id,
        locationLogId: isEmployeeMode ? input.locationLogId : null,
        openingCashIdr: effectiveOpeningCashIdr,
        deviceInfo: input.deviceInfo.slice(0, 200),
        status: 'open',
      })
      .returning();

    await tx.insert(cashierSessionMembers).values({
      cashierSessionId: cs.id,
      employeeId: pic.id,
      assignedByUserId: isOwnerMode ? input.authenticatorUserId : pic.userId,
      changeReason: 'Mulai sesi kasir',
    });

    await tx.insert(authSessions).values({
      tokenHash: sessionTokenHash,
      sessionKind: isOwnerMode ? 'owner_cashier' : 'employee_cashier',
      authenticatorUserId: isOwnerMode ? input.authenticatorUserId : null,
      branchId: branch.id,
      cashierSessionId: cs.id,
      locationLogId: isEmployeeMode ? input.locationLogId : null,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      expiresAt,
    });

    await logAudit(
      {
        branchId: branch.id,
        actorUserId: isOwnerMode ? input.authenticatorUserId : pic.userId,
        picEmployeeId: pic.id,
        action: 'CASHIER_SESSION_STARTED',
        entityType: 'cashier_session',
        entityId: cs.id,
        afterJson: {
          sessionNumber: cs.sessionNumber,
          authMethod: cs.authMethod,
          picName: pic.displayName,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return cs;
  });

  return {
    sessionToken: rawSessionToken,
    cashierSessionId: created.id,
    sessionNumber: created.sessionNumber,
  };
}

export async function switchCashierPic(
  session: ActiveAuthContext,
  newPicEmployeeId: string,
  reason: string,
  ipAddress: string
): Promise<{ picEmployeeId: string; picDisplayName: string }> {
  if (!session.cashierSessionId || !session.branchId) {
    throw new ForbiddenError('Sesi kasir aktif tidak ditemukan.');
  }
  if (session.picEmployeeId === newPicEmployeeId) {
    throw new ValidationError('PIC yang dipilih sudah menjadi PIC aktif saat ini.');
  }

  const db = getDb();
  const isOwnerSession =
    session.sessionKind === 'owner_cashier' ||
    session.sessionKind === 'owner_full';
  const [newPic] = await db
    .select({
      id: employeeProfiles.id,
      userId: employeeProfiles.userId,
      displayName: employeeProfiles.displayName,
    })
    .from(employeeProfiles)
    .innerJoin(users, eq(employeeProfiles.userId, users.id))
    .where(
      and(
        eq(employeeProfiles.id, newPicEmployeeId),
        isOwnerSession
          ? or(
              eq(employeeProfiles.branchId, session.branchId),
              eq(users.role, 'owner')
            )
          : and(
              eq(employeeProfiles.branchId, session.branchId),
              ne(users.role, 'owner')
            ),
        eq(employeeProfiles.isActive, true),
        isNull(employeeProfiles.archivedAt),
        eq(users.isActive, true)
      )
    )
    .limit(1);

  if (!newPic) {
    throw new ValidationError(
      'Karyawan tujuan tidak aktif atau bukan bagian dari cabang ini.'
    );
  }

  await db.transaction(async (tx) => {
    const [cs] = await tx
      .select()
      .from(cashierSessions)
      .where(eq(cashierSessions.id, session.cashierSessionId!))
      .limit(1);

    if (!cs || cs.status !== 'open') {
      throw new ConflictError(
        'SESSION_CLOSED',
        'Sesi kasir sudah ditutup dan tidak dapat diubah.'
      );
    }

    const now = new Date();
    const members = await tx
      .select()
      .from(cashierSessionMembers)
      .where(eq(cashierSessionMembers.cashierSessionId, cs.id))
      .orderBy(desc(cashierSessionMembers.startedAt))
      .limit(1);

    if (members[0] && !members[0].endedAt) {
      await tx
        .update(cashierSessionMembers)
        .set({ endedAt: now })
        .where(eq(cashierSessionMembers.id, members[0].id));
    }

    await tx.insert(cashierSessionMembers).values({
      cashierSessionId: cs.id,
      employeeId: newPic.id,
      assignedByUserId: session.authenticatorUserId ?? newPic.userId,
      startedAt: now,
      changeReason: reason.trim() || 'Pergantian shift PIC kasir',
    });

    await tx
      .update(cashierSessions)
      .set({ currentPicEmployeeId: newPic.id, updatedAt: now })
      .where(eq(cashierSessions.id, cs.id));

    await logAudit(
      {
        branchId: session.branchId,
        actorUserId: session.authenticatorUserId ?? newPic.userId,
        picEmployeeId: newPic.id,
        action: 'CASHIER_PIC_CHANGED',
        entityType: 'cashier_session',
        entityId: cs.id,
        beforeJson: {
          picEmployeeId: session.picEmployeeId,
          picDisplayName: session.picDisplayName,
        },
        afterJson: {
          picEmployeeId: newPic.id,
          picDisplayName: newPic.displayName,
        },
        reason: reason.trim() || 'Pergantian PIC kasir',
        ipAddress,
      },
      tx
    );
  });

  return {
    picEmployeeId: newPic.id,
    picDisplayName: newPic.displayName,
  };
}

export async function closeCashierSession(
  session: ActiveAuthContext,
  ipAddress: string
): Promise<void> {
  if (!session.cashierSessionId) {
    throw new ForbiddenError('Tidak ada sesi kasir aktif untuk ditutup.');
  }

  const db = getDb();
  const now = new Date();

  await db.transaction(async (tx) => {
    const members = await tx
      .select()
      .from(cashierSessionMembers)
      .where(eq(cashierSessionMembers.cashierSessionId, session.cashierSessionId!))
      .orderBy(desc(cashierSessionMembers.startedAt))
      .limit(1);

    if (members[0] && !members[0].endedAt) {
      await tx
        .update(cashierSessionMembers)
        .set({ endedAt: now })
        .where(eq(cashierSessionMembers.id, members[0].id));
    }

    await tx
      .update(cashierSessions)
      .set({ status: 'closed', endedAt: now, updatedAt: now })
      .where(eq(cashierSessions.id, session.cashierSessionId!));

    await tx
      .update(authSessions)
      .set({ revokedAt: now })
      .where(eq(authSessions.id, session.authSessionId));

    await logAudit(
      {
        branchId: session.branchId,
        actorUserId: session.authenticatorUserId,
        picEmployeeId: session.picEmployeeId,
        action: 'CASHIER_SESSION_CLOSED',
        entityType: 'cashier_session',
        entityId: session.cashierSessionId!,
        ipAddress,
      },
      tx
    );
  });
}

export async function closeCashierSessionsByOwner(input: {
  cashierSessionId?: string | null;
  closeAll?: boolean;
  ownerUserId: string | null;
  ipAddress: string;
}): Promise<{
  closedCount: number;
  closedSessionNumbers: string[];
}> {
  await ensureDatabaseBootstrapped();
  if (!input.closeAll && !input.cashierSessionId) {
    throw new ValidationError('Pilih sesi kasir aktif yang ingin ditutup.');
  }

  const db = getDb();
  const targets = await db
    .select({
      id: cashierSessions.id,
      sessionNumber: cashierSessions.sessionNumber,
      branchId: cashierSessions.branchId,
      currentPicEmployeeId: cashierSessions.currentPicEmployeeId,
    })
    .from(cashierSessions)
    .where(
      input.closeAll
        ? eq(cashierSessions.status, 'open')
        : and(
            eq(cashierSessions.id, input.cashierSessionId!),
            eq(cashierSessions.status, 'open')
          )
    );

  if (targets.length === 0) {
    if (input.closeAll) {
      return { closedCount: 0, closedSessionNumbers: [] };
    }
    throw new NotFoundError(
      'Sesi kasir aktif tidak ditemukan atau sudah ditutup.'
    );
  }

  const targetIds = targets.map((t) => t.id);
  const now = new Date();

  await db.transaction(async (tx) => {
    await tx
      .update(cashierSessionMembers)
      .set({ endedAt: now })
      .where(
        and(
          inArray(cashierSessionMembers.cashierSessionId, targetIds),
          isNull(cashierSessionMembers.endedAt)
        )
      );

    await tx
      .update(cashierSessions)
      .set({ status: 'closed', endedAt: now, updatedAt: now })
      .where(inArray(cashierSessions.id, targetIds));

    await tx
      .update(authSessions)
      .set({ revokedAt: now })
      .where(
        and(
          inArray(authSessions.cashierSessionId, targetIds),
          isNull(authSessions.revokedAt)
        )
      );

    for (const target of targets) {
      await logAudit(
        {
          branchId: target.branchId,
          actorUserId: input.ownerUserId,
          picEmployeeId: target.currentPicEmployeeId,
          action: 'CASHIER_SESSION_CLOSED_BY_OWNER',
          entityType: 'cashier_session',
          entityId: target.id,
          afterJson: {
            sessionNumber: target.sessionNumber,
            closedByOwner: true,
          },
          reason: 'Ditutup oleh Owner (kasir lupa menutup sesi)',
          ipAddress: input.ipAddress,
        },
        tx
      );
    }
  });

  return {
    closedCount: targets.length,
    closedSessionNumbers: targets.map((t) => t.sessionNumber),
  };
}

export async function logoutAuthSession(
  session: ActiveAuthContext | null,
  ipAddress: string
): Promise<void> {
  if (!session) return;
  const db = getDb();
  const now = new Date();

  await db.transaction(async (tx) => {
    await tx
      .update(authSessions)
      .set({ revokedAt: now })
      .where(eq(authSessions.id, session.authSessionId));

    if (session.cashierSessionId) {
      await tx
        .update(cashierSessionMembers)
        .set({ endedAt: now })
        .where(
          and(
            eq(cashierSessionMembers.cashierSessionId, session.cashierSessionId),
            isNull(cashierSessionMembers.endedAt)
          )
        );
      await tx
        .update(cashierSessions)
        .set({ status: 'closed', endedAt: now, updatedAt: now })
        .where(
          and(
            eq(cashierSessions.id, session.cashierSessionId),
            eq(cashierSessions.status, 'open')
          )
        );
    }

    if (
      session.sessionKind === 'owner_full' &&
      session.authenticatorUserId
    ) {
      const remainingOwnerFull = await tx
        .select({ id: authSessions.id })
        .from(authSessions)
        .where(
          and(
            eq(authSessions.sessionKind, 'owner_full'),
            eq(authSessions.authenticatorUserId, session.authenticatorUserId),
            isNull(authSessions.revokedAt),
            gt(authSessions.expiresAt, now)
          )
        )
        .limit(1);

      if (remainingOwnerFull.length === 0) {
        const directOpen = await tx
          .select({ id: cashierSessions.id })
          .from(cashierSessions)
          .where(
            and(
              eq(cashierSessions.authMethod, 'owner_direct'),
              eq(
                cashierSessions.authenticatorUserId,
                session.authenticatorUserId
              ),
              eq(cashierSessions.status, 'open')
            )
          );
        if (directOpen.length > 0) {
          const directIds = directOpen.map((s) => s.id);
          await tx
            .update(cashierSessionMembers)
            .set({ endedAt: now })
            .where(
              and(
                inArray(cashierSessionMembers.cashierSessionId, directIds),
                isNull(cashierSessionMembers.endedAt)
              )
            );
          await tx
            .update(cashierSessions)
            .set({ status: 'closed', endedAt: now, updatedAt: now })
            .where(inArray(cashierSessions.id, directIds));
        }
      }
    }

    await logAudit(
      {
        branchId: session.branchId,
        actorUserId: session.authenticatorUserId,
        picEmployeeId: session.picEmployeeId,
        action: 'USER_LOGOUT',
        entityType: 'auth_session',
        entityId: session.authSessionId,
        ipAddress,
      },
      tx
    );
  });
}

/**
 * Automatically closes any 'open' cashier_sessions whose backing auth_session
 * has been revoked/expired, or owner_direct sessions from prior WIB days /
 * logged-out Owner sessions, so only genuinely active cashiers appear.
 */
export async function syncAndCloseStaleCashierSessions(): Promise<number> {
  await ensureDatabaseBootstrapped();
  const db = getDb();
  const now = new Date();

  const openRows = await db
    .select({
      id: cashierSessions.id,
      authMethod: cashierSessions.authMethod,
      authenticatorUserId: cashierSessions.authenticatorUserId,
      startedAt: cashierSessions.startedAt,
    })
    .from(cashierSessions)
    .where(eq(cashierSessions.status, 'open'));

  if (openRows.length === 0) return 0;

  const activeAuthRows = await db
    .select({
      sessionKind: authSessions.sessionKind,
      authenticatorUserId: authSessions.authenticatorUserId,
      cashierSessionId: authSessions.cashierSessionId,
    })
    .from(authSessions)
    .where(
      and(
        isNull(authSessions.revokedAt),
        gt(authSessions.expiresAt, now)
      )
    );

  const activeCashierIds = new Set<string>();
  const activeOwnerFullUserIds = new Set<string>();
  for (const a of activeAuthRows) {
    if (a.cashierSessionId) activeCashierIds.add(a.cashierSessionId);
    if (a.sessionKind === 'owner_full' && a.authenticatorUserId) {
      activeOwnerFullUserIds.add(a.authenticatorUserId);
    }
  }

  const todayWibStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const startOfTodayWib = new Date(`${todayWibStr}T00:00:00+07:00`);

  const staleIds: string[] = [];
  for (const cs of openRows) {
    if (cs.authMethod === 'owner_direct') {
      const isBeforeToday = cs.startedAt < startOfTodayWib;
      const ownerStillActive =
        Boolean(cs.authenticatorUserId) &&
        activeOwnerFullUserIds.has(cs.authenticatorUserId!);
      if (isBeforeToday || !ownerStillActive) {
        staleIds.push(cs.id);
      }
    } else if (!activeCashierIds.has(cs.id)) {
      staleIds.push(cs.id);
    }
  }

  if (staleIds.length === 0) return 0;

  await db.transaction(async (tx) => {
    await tx
      .update(cashierSessionMembers)
      .set({ endedAt: now })
      .where(
        and(
          inArray(cashierSessionMembers.cashierSessionId, staleIds),
          isNull(cashierSessionMembers.endedAt)
        )
      );
    await tx
      .update(cashierSessions)
      .set({ status: 'closed', endedAt: now, updatedAt: now })
      .where(
        and(
          inArray(cashierSessions.id, staleIds),
          eq(cashierSessions.status, 'open')
        )
      );
  });

  return staleIds.length;
}
