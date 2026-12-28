import { and, count, desc, eq, gte, sql } from 'drizzle-orm';
import {
  auditLogs,
  branches,
  cashierSessions,
  employeeProfiles,
  locationVerificationLogs,
  orders,
  productCategories,
  products,
} from '@drizzle/schema';
import { getDb } from '@/lib/db';
import { ensureDatabaseBootstrapped } from '@/lib/db/bootstrap';
import { syncAndCloseStaleCashierSessions } from './auth.service';

export interface OwnerOverviewData {
  counts: {
    branches: number;
    activeEmployees: number;
    openCashierSessions: number;
    products: number;
    categories: number;
    todayOrders: number;
    todayRevenueIdr: string;
    pendingTransfers: number;
  };
  branchesList: Array<{
    id: string;
    code: string;
    name: string;
    address: string;
    radiusMeters: number;
    maxGpsAccuracyMeters: number;
    isActive: boolean;
  }>;
  openSessions: Array<{
    id: string;
    sessionNumber: string;
    branchName: string;
    picName: string;
    authMethod: string;
    openingCashIdr: string;
    startedAt: string;
  }>;
  recentLocationLogs: Array<{
    id: string;
    branchName: string;
    status: string;
    distanceMeters: string | null;
    accuracyMeters: string | null;
    radiusLimitMeters: number;
    createdAt: string;
  }>;
  recentAuditLogs: Array<{
    id: string;
    action: string;
    entityType: string;
    reason: string;
    ipAddress: string;
    createdAt: string;
  }>;
}

export async function getOwnerOverviewData(): Promise<OwnerOverviewData> {
  await ensureDatabaseBootstrapped();
  await syncAndCloseStaleCashierSessions();
  const db = getDb();

  const todayStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const startOfToday = new Date(`${todayStr}T00:00:00+07:00`);

  const [
    [branchCnt],
    [empCnt],
    [openSessCnt],
    [prodCnt],
    [catCnt],
    [todaySalesAgg],
    [pendingTransferCnt],
    branchesRows,
    openSessionsRows,
    locRows,
    auditRows,
  ] = await Promise.all([
    db.select({ total: count() }).from(branches),
    db
      .select({ total: count() })
      .from(employeeProfiles)
      .where(eq(employeeProfiles.isActive, true)),
    db
      .select({ total: count() })
      .from(cashierSessions)
      .where(eq(cashierSessions.status, 'open')),
    db.select({ total: count() }).from(products),
    db.select({ total: count() }).from(productCategories),
    db
      .select({
        orderCount: count(),
        revenue: sql<string>`COALESCE(SUM(${orders.totalIdr}), 0)::text`,
      })
      .from(orders)
      .where(
        and(
          eq(orders.isFinalActive, true),
          eq(orders.orderStatus, 'completed'),
          gte(orders.createdAt, startOfToday)
        )
      ),
    db
      .select({ total: count() })
      .from(orders)
      .where(
        and(
          eq(orders.isFinalActive, true),
          eq(orders.paymentStatus, 'waiting_verification')
        )
      ),
    db.select().from(branches).orderBy(branches.createdAt),
    db
      .select({
        id: cashierSessions.id,
        sessionNumber: cashierSessions.sessionNumber,
        branchName: branches.name,
        picName: employeeProfiles.displayName,
        authMethod: cashierSessions.authMethod,
        openingCashIdr: cashierSessions.openingCashIdr,
        startedAt: cashierSessions.startedAt,
      })
      .from(cashierSessions)
      .innerJoin(branches, eq(cashierSessions.branchId, branches.id))
      .innerJoin(
        employeeProfiles,
        eq(cashierSessions.currentPicEmployeeId, employeeProfiles.id)
      )
      .where(eq(cashierSessions.status, 'open'))
      .orderBy(desc(cashierSessions.startedAt))
      .limit(20),
    db
      .select({
        id: locationVerificationLogs.id,
        branchName: branches.name,
        status: locationVerificationLogs.status,
        distanceMeters: locationVerificationLogs.distanceMeters,
        accuracyMeters: locationVerificationLogs.accuracyMeters,
        radiusLimitMeters: locationVerificationLogs.radiusLimitMeters,
        createdAt: locationVerificationLogs.createdAt,
      })
      .from(locationVerificationLogs)
      .innerJoin(branches, eq(locationVerificationLogs.branchId, branches.id))
      .orderBy(desc(locationVerificationLogs.createdAt))
      .limit(8),
    db
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        reason: auditLogs.reason,
        ipAddress: auditLogs.ipAddress,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(10),
  ]);

  return {
    counts: {
      branches: Number(branchCnt?.total ?? 0),
      activeEmployees: Number(empCnt?.total ?? 0),
      openCashierSessions: Number(openSessCnt?.total ?? 0),
      products: Number(prodCnt?.total ?? 0),
      categories: Number(catCnt?.total ?? 0),
      todayOrders: Number(todaySalesAgg?.orderCount ?? 0),
      todayRevenueIdr: todaySalesAgg?.revenue ?? '0.00',
      pendingTransfers: Number(pendingTransferCnt?.total ?? 0),
    },
    branchesList: branchesRows.map((b) => ({
      id: b.id,
      code: b.code,
      name: b.name,
      address: b.address,
      radiusMeters: b.radiusMeters,
      maxGpsAccuracyMeters: b.maxGpsAccuracyMeters,
      isActive: b.isActive,
    })),
    openSessions: openSessionsRows.map((s) => ({
      ...s,
      startedAt: s.startedAt.toISOString(),
    })),
    recentLocationLogs: locRows.map((l) => ({
      ...l,
      createdAt: l.createdAt.toISOString(),
    })),
    recentAuditLogs: auditRows.map((a) => ({
      ...a,
      createdAt: a.createdAt.toISOString(),
    })),
  };
}
