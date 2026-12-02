import { auditLogs } from '@drizzle/schema';
import { getDb, type AppDatabase } from '@/lib/db';

export interface AuditLogInput {
  branchId?: string | null;
  actorUserId?: string | null;
  picEmployeeId?: string | null;
  action: string;
  entityType: string;
  entityId?: string;
  beforeJson?: unknown;
  afterJson?: unknown;
  reason?: string;
  ipAddress?: string;
}

export async function logAudit(
  input: AuditLogInput,
  dbOrTx?: Pick<AppDatabase, 'insert'>
): Promise<void> {
  const target = dbOrTx ?? getDb();
  await target.insert(auditLogs).values({
    branchId: input.branchId ?? null,
    actorUserId: input.actorUserId ?? null,
    picEmployeeId: input.picEmployeeId ?? null,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId ?? '',
    beforeJson: input.beforeJson ?? null,
    afterJson: input.afterJson ?? null,
    reason: input.reason ?? '',
    ipAddress: input.ipAddress ?? '',
  });
}
