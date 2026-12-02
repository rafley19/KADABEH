import { and, count, eq, gte } from 'drizzle-orm';
import { pinAttemptLogs } from '@drizzle/schema';
import { getDb } from '@/lib/db';
import { RateLimitError } from '@/lib/utils/errors';

const MAX_FAILED_ATTEMPTS = 5;
const WINDOW_MINUTES = 15;

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  const realIp = request.headers.get('x-real-ip');
  if (realIp) return realIp.trim();
  return '127.0.0.1';
}

export function getUserAgent(request: Request): string {
  return (request.headers.get('user-agent') || 'Unknown Device').slice(0, 240);
}

/**
 * Persistent DB-backed rate limiter (100% effective in Vercel Serverless).
 */
export async function assertWithinRateLimit(
  ipAddress: string,
  attemptType: 'pin' | 'owner_email'
): Promise<void> {
  const db = getDb();
  const cutoff = new Date(Date.now() - WINDOW_MINUTES * 60_000);

  const [row] = await db
    .select({ total: count() })
    .from(pinAttemptLogs)
    .where(
      and(
        eq(pinAttemptLogs.ipAddress, ipAddress),
        eq(pinAttemptLogs.attemptType, attemptType),
        eq(pinAttemptLogs.success, false),
        gte(pinAttemptLogs.createdAt, cutoff)
      )
    );

  if (Number(row?.total ?? 0) >= MAX_FAILED_ATTEMPTS) {
    throw new RateLimitError(
      `Terlalu banyak percobaan gagal. Demi keamanan, coba lagi dalam ${WINDOW_MINUTES} menit.`
    );
  }
}

export async function recordAuthAttempt(input: {
  ipAddress: string;
  branchId?: string | null;
  attemptType: 'pin' | 'owner_email';
  success: boolean;
}): Promise<void> {
  const db = getDb();
  await db.insert(pinAttemptLogs).values({
    ipAddress: input.ipAddress,
    branchId: input.branchId ?? null,
    attemptType: input.attemptType,
    success: input.success,
  });
}
