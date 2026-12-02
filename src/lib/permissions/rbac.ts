import {
  getActiveSessionFromCookies,
  type ActiveAuthContext,
} from '@/lib/auth/session';
import { ForbiddenError, UnauthorizedError } from '@/lib/utils/errors';

export async function requireAuthSession(): Promise<ActiveAuthContext> {
  const session = await getActiveSessionFromCookies();
  if (!session) {
    throw new UnauthorizedError();
  }
  return session;
}

/**
 * Enforces FULL OWNER access in backend.
 * Owner in Cashier Mode (`owner_cashier`) and Employees (`employee_cashier`)
 * are strictly rejected with 403 Forbidden.
 */
export async function requireOwnerFull(): Promise<ActiveAuthContext> {
  const session = await requireAuthSession();
  if (session.sessionKind !== 'owner_full') {
    throw new ForbiddenError(
      'Akses ditolak. Fitur ini khusus Owner dengan login akses penuh.'
    );
  }
  return session;
}

/**
 * Enforces active Cashier operational context (Employee Cashier or Owner Cashier Mode).
 */
export async function requireActiveCashierSession(): Promise<ActiveAuthContext> {
  const session = await requireAuthSession();
  if (
    (session.sessionKind !== 'owner_cashier' &&
      session.sessionKind !== 'employee_cashier') ||
    !session.cashierSessionId ||
    !session.branchId ||
    !session.picEmployeeId ||
    session.cashierSessionStatus !== 'open'
  ) {
    throw new ForbiddenError(
      'Sesi kasir aktif tidak ditemukan. Silakan masuk melalui PIN dan pilih PIC terlebih dahulu.'
    );
  }
  return session;
}

export function canAccessOwnerPanel(session: ActiveAuthContext): boolean {
  return session.sessionKind === 'owner_full';
}

export function canViewCostAndProfit(session: ActiveAuthContext): boolean {
  return session.sessionKind === 'owner_full';
}

export function isWithin24Hours(createdAt: Date | string, now = new Date()): boolean {
  const createdMs =
    typeof createdAt === 'string' ? new Date(createdAt).getTime() : createdAt.getTime();
  if (Number.isNaN(createdMs)) return false;
  return now.getTime() - createdMs <= 24 * 60 * 60 * 1000;
}
