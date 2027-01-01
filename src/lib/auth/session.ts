import { and, eq, gt, isNull } from 'drizzle-orm';
import { cookies } from 'next/headers';
import {
  authSessions,
  branches,
  cashierSessions,
  employeeProfiles,
  users,
} from '@drizzle/schema';
import { getDb } from '@/lib/db';
import { ensureDatabaseBootstrapped } from '@/lib/db/bootstrap';
import { hashSessionToken } from './crypto';

export const SESSION_COOKIE_NAME = 'ayamtelur_session';
export const CHALLENGE_COOKIE_NAME = 'ayamtelur_challenge';

export type ActiveSessionKind =
  | 'owner_full'
  | 'owner_cashier'
  | 'employee_cashier';

export interface ActiveAuthContext {
  authSessionId: string;
  sessionKind: ActiveSessionKind;
  authenticatorUserId: string | null;
  authenticatorName: string;
  authenticatorEmail: string | null;
  branchId: string | null;
  branchName: string | null;
  branchCode: string | null;
  cashierSessionId: string | null;
  cashierSessionNumber: string | null;
  cashierSessionStatus: string | null;
  cashierOpeningCashIdr: string | null;
  picEmployeeId: string | null;
  picDisplayName: string | null;
}

export function buildCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: maxAgeSeconds,
  };
}

export async function getActiveSessionFromCookies(): Promise<ActiveAuthContext | null> {
  const cookieStore = cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawToken) return null;

  await ensureDatabaseBootstrapped();
  const db = getDb();
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();

  const [session] = await db
    .select()
    .from(authSessions)
    .where(
      and(
        eq(authSessions.tokenHash, tokenHash),
        isNull(authSessions.revokedAt),
        gt(authSessions.expiresAt, now)
      )
    )
    .limit(1);

  if (!session) return null;

  if (
    session.sessionKind !== 'owner_full' &&
    session.sessionKind !== 'owner_cashier' &&
    session.sessionKind !== 'employee_cashier'
  ) {
    return null;
  }

  let authenticatorName = 'Karyawan Cabang';
  let authenticatorEmail: string | null = null;
  if (session.authenticatorUserId) {
    const [u] = await db
      .select()
      .from(users)
      .where(eq(users.id, session.authenticatorUserId))
      .limit(1);
    if (!u || !u.isActive) return null;
    authenticatorName = u.fullName;
    authenticatorEmail = u.email;
  }

  let branchName: string | null = null;
  let branchCode: string | null = null;
  if (session.branchId) {
    const [b] = await db
      .select()
      .from(branches)
      .where(eq(branches.id, session.branchId))
      .limit(1);
    if (b) {
      branchName = b.name;
      branchCode = b.code;
    }
  }

  let cashierSessionNumber: string | null = null;
  let cashierSessionStatus: string | null = null;
  let cashierOpeningCashIdr: string | null = null;
  let picEmployeeId: string | null = null;
  let picDisplayName: string | null = null;

  if (session.cashierSessionId) {
    const [cs] = await db
      .select()
      .from(cashierSessions)
      .where(eq(cashierSessions.id, session.cashierSessionId))
      .limit(1);

    // Closed cashier session cannot be reused
    if (!cs || cs.status !== 'open') {
      return null;
    }

    cashierSessionNumber = cs.sessionNumber;
    cashierSessionStatus = cs.status;
    cashierOpeningCashIdr = cs.openingCashIdr;
    picEmployeeId = cs.currentPicEmployeeId;

    const [pic] = await db
      .select()
      .from(employeeProfiles)
      .where(eq(employeeProfiles.id, cs.currentPicEmployeeId))
      .limit(1);
    picDisplayName = pic?.displayName ?? 'PIC Tidak Dikenal';
  }

  return {
    authSessionId: session.id,
    sessionKind: session.sessionKind,
    authenticatorUserId: session.authenticatorUserId,
    authenticatorName,
    authenticatorEmail,
    branchId: session.branchId,
    branchName,
    branchCode,
    cashierSessionId: session.cashierSessionId,
    cashierSessionNumber,
    cashierSessionStatus,
    cashierOpeningCashIdr,
    picEmployeeId,
    picDisplayName,
  };
}

export async function getChallengeSessionFromCookies() {
  const cookieStore = cookies();
  const rawToken = cookieStore.get(CHALLENGE_COOKIE_NAME)?.value;
  if (!rawToken) return null;

  await ensureDatabaseBootstrapped();
  const db = getDb();
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();

  const [challenge] = await db
    .select()
    .from(authSessions)
    .where(
      and(
        eq(authSessions.tokenHash, tokenHash),
        isNull(authSessions.revokedAt),
        gt(authSessions.expiresAt, now)
      )
    )
    .limit(1);

  return challenge ?? null;
}
