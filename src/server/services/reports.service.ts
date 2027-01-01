import { and, asc, desc, eq, gt, gte, inArray, lte, or } from 'drizzle-orm';
import Decimal from 'decimal.js';
import {
  branches,
  cashClosingDetails,
  cashClosings,
  cashierSessions,
  employeeProfiles,
  expenses,
  orderItems,
  orders,
  paymentAdjustments,
  payments,
} from '@drizzle/schema';
import { getDb } from '@/lib/db';
import { ensureDatabaseBootstrapped } from '@/lib/db/bootstrap';
import { buildXlsxWorkbook, type XlsxSheet } from '@/lib/export/xlsx-builder';
import { NotFoundError, ValidationError } from '@/lib/utils/errors';
import { logAudit } from './audit.service';

export interface FinancialReportData {
  range: { from: string; to: string };
  summary: {
    orderCount: number;
    grossSalesIdr: string;
    discountTotalIdr: string;
    netRevenueIdr: string;
    cogsIdr: string;
    grossProfitIdr: string;
    expensesIdr: string;
    netProfitIdr: string;
  };
  paymentBreakdown: Array<{
    method: string;
    count: number;
    totalIdr: string;
  }>;
  topProducts: Array<{
    productName: string;
    unitCode: string;
    qtySold: string;
    revenueIdr: string;
    profitIdr: string;
  }>;
  picPerformance: Array<{
    picName: string;
    orderCount: number;
    revenueIdr: string;
  }>;
}

function getJakartaDateString(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export async function getFinancialReport(input?: {
  fromDate?: string | null;
  toDate?: string | null;
  branchId?: string | null;
}): Promise<FinancialReportData> {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const todayStr = getJakartaDateString();
  const fromStr = input?.fromDate?.trim() || `${todayStr.slice(0, 7)}-01`;
  const toStr = input?.toDate?.trim() || todayStr;

  const fromUtc = new Date(`${fromStr}T00:00:00+07:00`);
  const toUtc = new Date(`${toStr}T23:59:59.999+07:00`);

  const orderConditions = [
    eq(orders.isFinalActive, true),
    eq(orders.orderStatus, 'completed'),
    gte(orders.createdAt, fromUtc),
    lte(orders.createdAt, toUtc),
  ];
  if (input?.branchId) {
    orderConditions.push(eq(orders.branchId, input.branchId));
  }

  const expenseConditions = [
    gte(expenses.expenseDate, fromUtc),
    lte(expenses.expenseDate, toUtc),
  ];
  if (input?.branchId) {
    expenseConditions.push(eq(expenses.branchId, input.branchId));
  }

  const [finalOrders, expenseRows] = await Promise.all([
    db
      .select({
        id: orders.id,
        subtotalIdr: orders.subtotalIdr,
        discountAmountIdr: orders.discountAmountIdr,
        totalIdr: orders.totalIdr,
        totalCogsIdr: orders.totalCogsIdr,
        picName: employeeProfiles.displayName,
      })
      .from(orders)
      .innerJoin(employeeProfiles, eq(orders.picEmployeeId, employeeProfiles.id))
      .where(and(...orderConditions)),
    db
      .select({ amountIdr: expenses.amountIdr })
      .from(expenses)
      .where(and(...expenseConditions)),
  ]);

  const orderIds = finalOrders.map((o) => o.id);
  const [itemRows, payRows] =
    orderIds.length > 0
      ? await Promise.all([
          db
            .select({
              productName: orderItems.productNameSnapshot,
              unitCode: orderItems.unitCodeSnapshot,
              qtyInput: orderItems.qtyInput,
              lineSubtotalIdr: orderItems.lineSubtotalIdr,
              lineCogsIdr: orderItems.lineCogsIdr,
            })
            .from(orderItems)
            .where(inArray(orderItems.orderId, orderIds)),
          db
            .select({
              orderId: payments.orderId,
              paymentMethod: payments.paymentMethod,
              amountDueIdr: payments.amountDueIdr,
            })
            .from(payments)
            .where(inArray(payments.orderId, orderIds)),
        ])
      : [
          [] as Array<{
            productName: string;
            unitCode: string;
            qtyInput: string;
            lineSubtotalIdr: string;
            lineCogsIdr: string;
          }>,
          [] as Array<{
            orderId: string;
            paymentMethod: string;
            amountDueIdr: string;
          }>,
        ];

  let grossSales = new Decimal(0);
  let discountTotal = new Decimal(0);
  let netRevenue = new Decimal(0);
  let cogs = new Decimal(0);

  const picMap = new Map<string, { count: number; rev: Decimal }>();
  for (const o of finalOrders) {
    grossSales = grossSales.plus(o.subtotalIdr);
    discountTotal = discountTotal.plus(o.discountAmountIdr);
    netRevenue = netRevenue.plus(o.totalIdr);
    cogs = cogs.plus(o.totalCogsIdr);

    const cur = picMap.get(o.picName) ?? { count: 0, rev: new Decimal(0) };
    cur.count += 1;
    cur.rev = cur.rev.plus(o.totalIdr);
    picMap.set(o.picName, cur);
  }

  const totalExpenses = expenseRows.reduce(
    (acc, e) => acc.plus(e.amountIdr),
    new Decimal(0)
  );
  const grossProfit = netRevenue.minus(cogs);
  const netProfit = grossProfit.minus(totalExpenses);

  // Payment breakdown
  const payMap = new Map<string, { count: number; total: Decimal }>();
  for (const p of payRows) {
    const cur = payMap.get(p.paymentMethod) ?? {
      count: 0,
      total: new Decimal(0),
    };
    cur.count += 1;
    cur.total = cur.total.plus(p.amountDueIdr);
    payMap.set(p.paymentMethod, cur);
  }

  // Top products
  const prodAgg = new Map<
    string,
    { productName: string; unitCode: string; qty: Decimal; rev: Decimal; cogs: Decimal }
  >();
  for (const it of itemRows) {
    const key = `${it.productName}::${it.unitCode}`;
    const cur = prodAgg.get(key) ?? {
      productName: it.productName,
      unitCode: it.unitCode,
      qty: new Decimal(0),
      rev: new Decimal(0),
      cogs: new Decimal(0),
    };
    cur.qty = cur.qty.plus(it.qtyInput);
    cur.rev = cur.rev.plus(it.lineSubtotalIdr);
    cur.cogs = cur.cogs.plus(it.lineCogsIdr);
    prodAgg.set(key, cur);
  }

  const topProducts = Array.from(prodAgg.values())
    .sort((a, b) => b.rev.comparedTo(a.rev))
    .slice(0, 15)
    .map((p) => ({
      productName: p.productName,
      unitCode: p.unitCode,
      qtySold: p.qty.toDecimalPlaces(2).toString(),
      revenueIdr: p.rev.toFixed(2),
      profitIdr: p.rev.minus(p.cogs).toFixed(2),
    }));

  return {
    range: { from: fromStr, to: toStr },
    summary: {
      orderCount: finalOrders.length,
      grossSalesIdr: grossSales.toFixed(2),
      discountTotalIdr: discountTotal.toFixed(2),
      netRevenueIdr: netRevenue.toFixed(2),
      cogsIdr: cogs.toFixed(2),
      grossProfitIdr: grossProfit.toFixed(2),
      expensesIdr: totalExpenses.toFixed(2),
      netProfitIdr: netProfit.toFixed(2),
    },
    paymentBreakdown: Array.from(payMap.entries()).map(([method, v]) => ({
      method,
      count: v.count,
      totalIdr: v.total.toFixed(2),
    })),
    topProducts,
    picPerformance: Array.from(picMap.entries())
      .sort((a, b) => b[1].rev.comparedTo(a[1].rev))
      .map(([picName, v]) => ({
        picName,
        orderCount: v.count,
        revenueIdr: v.rev.toFixed(2),
      })),
  };
}

export function buildFinancialReportCsv(report: FinancialReportData): string {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const lines: string[] = [
    'LAPORAN KEUANGAN KANDANG AYAM BABEH',
    `Periode,${esc(report.range.from)},sampai,${esc(report.range.to)}`,
    '',
    'RINGKASAN,NOMINAL (IDR)',
    `Jumlah Transaksi Final,${report.summary.orderCount}`,
    `Penjualan Kotor,${report.summary.grossSalesIdr}`,
    `Total Diskon,${report.summary.discountTotalIdr}`,
    `Omzet Bersih,${report.summary.netRevenueIdr}`,
    `Total HPP (COGS),${report.summary.cogsIdr}`,
    `Laba Kotor,${report.summary.grossProfitIdr}`,
    `Pengeluaran Operasional,${report.summary.expensesIdr}`,
    `Laba Bersih,${report.summary.netProfitIdr}`,
    '',
    'PRODUK TERLARIS,SATUAN,QTY TERJUAL,OMZET (IDR),LABA KOTOR (IDR)',
    ...report.topProducts.map((p) =>
      [
        esc(p.productName),
        esc(p.unitCode),
        p.qtySold,
        p.revenueIdr,
        p.profitIdr,
      ].join(',')
    ),
  ];
  return lines.join('\r\n');
}

function paymentMethodDisplay(method: string): string {
  if (method === 'bank_transfer') return 'Transfer Bank';
  if (method === 'qris') return 'QRIS';
  return 'Tunai';
}

export function buildFinancialReportXlsx(report: FinancialReportData): Buffer {
  const periodLabel = `${report.range.from} s/d ${report.range.to}`;
  const toNum = (v: string | number) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };

  // Sheet 1: Ringkasan Keuangan
  const summarySheet: XlsxSheet = {
    name: 'Ringkasan Keuangan',
    colWidths: [24, 18, 20, 18, 20, 20, 20, 24, 20],
    rows: [
      [
        {
          value: 'LAPORAN KEUANGAN — KANDANG AYAM BABEH',
          style: 'title',
        },
      ],
      [
        {
          value: `Periode: ${periodLabel} (WIB) • Hanya Transaksi Final Aktif`,
          style: 'subtitle',
        },
      ],
      [],
      [
        { value: 'Periode', style: 'header' },
        { value: 'Jumlah Transaksi', style: 'header' },
        { value: 'Penjualan Kotor', style: 'header' },
        { value: 'Total Diskon', style: 'header' },
        { value: 'Omzet Bersih', style: 'header' },
        { value: 'Total HPP (COGS)', style: 'header' },
        { value: 'Laba Kotor', style: 'header' },
        { value: 'Pengeluaran Operasional', style: 'header' },
        { value: 'Laba Bersih', style: 'header' },
      ],
      [
        { value: periodLabel, style: 'text' },
        { value: report.summary.orderCount, type: 'number', style: 'int' },
        {
          value: toNum(report.summary.grossSalesIdr),
          type: 'number',
          style: 'currency',
        },
        {
          value: toNum(report.summary.discountTotalIdr),
          type: 'number',
          style: 'currency',
        },
        {
          value: toNum(report.summary.netRevenueIdr),
          type: 'number',
          style: 'currency',
        },
        {
          value: toNum(report.summary.cogsIdr),
          type: 'number',
          style: 'currency',
        },
        {
          value: toNum(report.summary.grossProfitIdr),
          type: 'number',
          style: 'currency',
        },
        {
          value: toNum(report.summary.expensesIdr),
          type: 'number',
          style: 'currency',
        },
        {
          value: toNum(report.summary.netProfitIdr),
          type: 'number',
          style: 'total_currency',
        },
      ],
      [],
      [
        { value: 'Komponen Laporan Laba Rugi', style: 'header' },
        { value: 'Nominal / Jumlah', style: 'header' },
      ],
      [
        { value: 'Jumlah Transaksi Final', style: 'text' },
        { value: report.summary.orderCount, type: 'number', style: 'int' },
      ],
      [
        { value: 'Penjualan Kotor', style: 'text' },
        {
          value: toNum(report.summary.grossSalesIdr),
          type: 'number',
          style: 'currency',
        },
      ],
      [
        { value: 'Total Diskon', style: 'text' },
        {
          value: toNum(report.summary.discountTotalIdr),
          type: 'number',
          style: 'currency',
        },
      ],
      [
        { value: 'Omzet Bersih', style: 'text' },
        {
          value: toNum(report.summary.netRevenueIdr),
          type: 'number',
          style: 'currency',
        },
      ],
      [
        { value: 'Total HPP (COGS)', style: 'text' },
        {
          value: toNum(report.summary.cogsIdr),
          type: 'number',
          style: 'currency',
        },
      ],
      [
        { value: 'Laba Kotor', style: 'text' },
        {
          value: toNum(report.summary.grossProfitIdr),
          type: 'number',
          style: 'currency',
        },
      ],
      [
        { value: 'Pengeluaran Operasional', style: 'text' },
        {
          value: toNum(report.summary.expensesIdr),
          type: 'number',
          style: 'currency',
        },
      ],
      [
        { value: 'Laba Bersih', style: 'total_text' },
        {
          value: toNum(report.summary.netProfitIdr),
          type: 'number',
          style: 'total_currency',
        },
      ],
    ],
  };

  // Sheet 2: Metode Pembayaran
  const payTotalCount = report.paymentBreakdown.reduce(
    (s, p) => s + p.count,
    0
  );
  const payTotalAmount = report.paymentBreakdown.reduce(
    (s, p) => s + toNum(p.totalIdr),
    0
  );
  const paymentSheet: XlsxSheet = {
    name: 'Metode Pembayaran',
    colWidths: [8, 26, 20, 24],
    rows: [
      [
        {
          value: 'RINGKASAN PER METODE PEMBAYARAN',
          style: 'title',
        },
      ],
      [{ value: `Periode: ${periodLabel} (WIB)`, style: 'subtitle' }],
      [],
      [
        { value: 'No', style: 'header' },
        { value: 'Metode Pembayaran', style: 'header' },
        { value: 'Jumlah Transaksi', style: 'header' },
        { value: 'Total Nominal (Rp)', style: 'header' },
      ],
      ...(report.paymentBreakdown.length === 0
        ? [
            [
              { value: '-', style: 'text' as const },
              {
                value: 'Belum ada penjualan pada periode ini',
                style: 'text' as const,
              },
              { value: 0, type: 'number' as const, style: 'int' as const },
              { value: 0, type: 'number' as const, style: 'currency' as const },
            ],
          ]
        : report.paymentBreakdown.map((p, idx) => [
            { value: idx + 1, type: 'number' as const, style: 'int' as const },
            { value: paymentMethodDisplay(p.method), style: 'text' as const },
            { value: p.count, type: 'number' as const, style: 'int' as const },
            {
              value: toNum(p.totalIdr),
              type: 'number' as const,
              style: 'currency' as const,
            },
          ])),
      [
        { value: '', style: 'total_text' },
        { value: 'TOTAL', style: 'total_text' },
        { value: payTotalCount, type: 'number', style: 'total_int' },
        { value: payTotalAmount, type: 'number', style: 'total_currency' },
      ],
    ],
  };

  // Sheet 3: Performa Kasir / PIC
  const picTotalOrders = report.picPerformance.reduce(
    (s, p) => s + p.orderCount,
    0
  );
  const picTotalRevenue = report.picPerformance.reduce(
    (s, p) => s + toNum(p.revenueIdr),
    0
  );
  const picSheet: XlsxSheet = {
    name: 'Performa Kasir PIC',
    colWidths: [8, 30, 20, 24],
    rows: [
      [{ value: 'PERFORMA KASIR / PIC', style: 'title' }],
      [{ value: `Periode: ${periodLabel} (WIB)`, style: 'subtitle' }],
      [],
      [
        { value: 'No', style: 'header' },
        { value: 'Nama Kasir / PIC', style: 'header' },
        { value: 'Jumlah Transaksi', style: 'header' },
        { value: 'Total Omzet (Rp)', style: 'header' },
      ],
      ...(report.picPerformance.length === 0
        ? [
            [
              { value: '-', style: 'text' as const },
              { value: 'Belum ada data PIC pada periode ini', style: 'text' as const },
              { value: 0, type: 'number' as const, style: 'int' as const },
              { value: 0, type: 'number' as const, style: 'currency' as const },
            ],
          ]
        : report.picPerformance.map((p, idx) => [
            { value: idx + 1, type: 'number' as const, style: 'int' as const },
            { value: p.picName, style: 'text' as const },
            {
              value: p.orderCount,
              type: 'number' as const,
              style: 'int' as const,
            },
            {
              value: toNum(p.revenueIdr),
              type: 'number' as const,
              style: 'currency' as const,
            },
          ])),
      [
        { value: '', style: 'total_text' },
        { value: 'TOTAL', style: 'total_text' },
        { value: picTotalOrders, type: 'number', style: 'total_int' },
        { value: picTotalRevenue, type: 'number', style: 'total_currency' },
      ],
    ],
  };

  // Sheet 4: Produk Terlaris
  const prodTotalRev = report.topProducts.reduce(
    (s, p) => s + toNum(p.revenueIdr),
    0
  );
  const prodTotalProfit = report.topProducts.reduce(
    (s, p) => s + toNum(p.profitIdr),
    0
  );
  const productsSheet: XlsxSheet = {
    name: 'Produk Terlaris',
    colWidths: [8, 32, 12, 16, 22, 22],
    rows: [
      [{ value: 'PRODUK TERLARIS', style: 'title' }],
      [{ value: `Periode: ${periodLabel} (WIB)`, style: 'subtitle' }],
      [],
      [
        { value: 'No', style: 'header' },
        { value: 'Nama Produk', style: 'header' },
        { value: 'Satuan', style: 'header' },
        { value: 'Qty Terjual', style: 'header' },
        { value: 'Omzet (Rp)', style: 'header' },
        { value: 'Laba Kotor (Rp)', style: 'header' },
      ],
      ...(report.topProducts.length === 0
        ? [
            [
              { value: '-', style: 'text' as const },
              {
                value: 'Belum ada produk terjual pada periode ini',
                style: 'text' as const,
              },
              { value: '-', style: 'text' as const },
              { value: 0, type: 'number' as const, style: 'decimal' as const },
              { value: 0, type: 'number' as const, style: 'currency' as const },
              { value: 0, type: 'number' as const, style: 'currency' as const },
            ],
          ]
        : report.topProducts.map((p, idx) => [
            { value: idx + 1, type: 'number' as const, style: 'int' as const },
            { value: p.productName, style: 'text' as const },
            { value: p.unitCode, style: 'text' as const },
            {
              value: toNum(p.qtySold),
              type: 'number' as const,
              style: 'decimal' as const,
            },
            {
              value: toNum(p.revenueIdr),
              type: 'number' as const,
              style: 'currency' as const,
            },
            {
              value: toNum(p.profitIdr),
              type: 'number' as const,
              style: 'currency' as const,
            },
          ])),
      [
        { value: '', style: 'total_text' },
        { value: 'TOTAL', style: 'total_text' },
        { value: '', style: 'total_text' },
        { value: '', style: 'total_text' },
        { value: prodTotalRev, type: 'number', style: 'total_currency' },
        { value: prodTotalProfit, type: 'number', style: 'total_currency' },
      ],
    ],
  };

  return buildXlsxWorkbook([
    summarySheet,
    paymentSheet,
    picSheet,
    productsSheet,
  ]);
}

// ============================================================================
// CASH CLOSING (PENUTUPAN KAS)
// ============================================================================

export async function getCashClosingPreviewAndHistory(
  requestedBranchId?: string | null
) {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  let branchId = requestedBranchId;
  if (!branchId) {
    const [b] = await db
      .select({ id: branches.id })
      .from(branches)
      .where(eq(branches.isActive, true))
      .orderBy(asc(branches.createdAt))
      .limit(1);
    if (!b) throw new NotFoundError('Cabang aktif tidak ditemukan.');
    branchId = b.id;
  }

  const todayStr = getJakartaDateString();
  const startOfToday = new Date(`${todayStr}T00:00:00+07:00`);

  // Check the latest Penutupan Kas for this branch (across dates).
  // Opening cash continues seamlessly until Owner performs Penutupan Kas (or Reset Rp 0).
  const [lastClosingAny] = await db
    .select({ closedAt: cashClosings.closedAt })
    .from(cashClosings)
    .where(eq(cashClosings.branchId, branchId))
    .orderBy(desc(cashClosings.closedAt))
    .limit(1);

  const openingCashCutoff = lastClosingAny?.closedAt ?? null;
  const cutoff =
    lastClosingAny && lastClosingAny.closedAt >= startOfToday
      ? lastClosingAny.closedAt
      : null;

  const [
    todayOrders,
    todayExpenses,
    todayRefunds,
    periodSessions,
    openSessions,
    historyRows,
  ] = await Promise.all([
    db
      .select({ id: orders.id, totalIdr: orders.totalIdr })
      .from(orders)
      .where(
        and(
          eq(orders.branchId, branchId),
          eq(orders.isFinalActive, true),
          eq(orders.orderStatus, 'completed'),
          cutoff
            ? gt(orders.createdAt, cutoff)
            : gte(orders.createdAt, startOfToday)
        )
      ),
    db
      .select({
        amountIdr: expenses.amountIdr,
        paymentMethod: expenses.paymentMethod,
      })
      .from(expenses)
      .where(
        and(
          eq(expenses.branchId, branchId),
          cutoff
            ? gt(expenses.expenseDate, cutoff)
            : gte(expenses.expenseDate, startOfToday)
        )
      ),
    db
      .select({
        deltaAmountIdr: paymentAdjustments.deltaAmountIdr,
        paymentMethod: paymentAdjustments.paymentMethod,
      })
      .from(paymentAdjustments)
      .innerJoin(orders, eq(paymentAdjustments.rootOrderId, orders.id))
      .where(
        and(
          eq(orders.branchId, branchId),
          eq(paymentAdjustments.adjustmentType, 'refund'),
          cutoff
            ? gt(paymentAdjustments.createdAt, cutoff)
            : gte(paymentAdjustments.createdAt, startOfToday)
        )
      ),
    db
      .select({
        id: cashierSessions.id,
        openingCashIdr: cashierSessions.openingCashIdr,
        startedAt: cashierSessions.startedAt,
      })
      .from(cashierSessions)
      .where(
        openingCashCutoff
          ? and(
              eq(cashierSessions.branchId, branchId),
              gt(cashierSessions.startedAt, openingCashCutoff)
            )
          : eq(cashierSessions.branchId, branchId)
      )
      .orderBy(desc(cashierSessions.startedAt))
      .limit(50),
    db
      .select({
        id: cashierSessions.id,
        sessionNumber: cashierSessions.sessionNumber,
        openingCashIdr: cashierSessions.openingCashIdr,
        picEmployeeId: cashierSessions.currentPicEmployeeId,
        picName: employeeProfiles.displayName,
      })
      .from(cashierSessions)
      .innerJoin(
        employeeProfiles,
        eq(cashierSessions.currentPicEmployeeId, employeeProfiles.id)
      )
      .where(
        and(
          eq(cashierSessions.branchId, branchId),
          eq(cashierSessions.status, 'open')
        )
      )
      .orderBy(desc(cashierSessions.startedAt)),
    db
      .select({
        id: cashClosings.id,
        branchName: branches.name,
        openingCashIdr: cashClosings.openingCashIdr,
        cashSalesIdr: cashClosings.cashSalesIdr,
        nonCashSalesIdr: cashClosings.nonCashSalesIdr,
        cashExpensesIdr: cashClosings.cashExpensesIdr,
        cashRefundsIdr: cashClosings.cashRefundsIdr,
        expectedCashIdr: cashClosings.expectedCashIdr,
        actualCashIdr: cashClosings.actualCashIdr,
        varianceIdr: cashClosings.varianceIdr,
        notes: cashClosings.notes,
        closedAt: cashClosings.closedAt,
      })
      .from(cashClosings)
      .innerJoin(branches, eq(cashClosings.branchId, branches.id))
      .where(eq(cashClosings.branchId, branchId))
      .orderBy(desc(cashClosings.closedAt))
      .limit(30),
  ]);

  const orderIds = todayOrders.map((o) => o.id);
  const payRows =
    orderIds.length > 0
      ? await db
          .select({
            paymentMethod: payments.paymentMethod,
            amountDueIdr: payments.amountDueIdr,
          })
          .from(payments)
          .where(inArray(payments.orderId, orderIds))
      : [];

  let cashSales = new Decimal(0);
  let nonCashSales = new Decimal(0);
  for (const p of payRows) {
    if (p.paymentMethod === 'cash') {
      cashSales = cashSales.plus(p.amountDueIdr);
    } else {
      nonCashSales = nonCashSales.plus(p.amountDueIdr);
    }
  }

  // Use the latest session's opening cash (> 0) in the active period rather than summing multiple
  // sessions on the same drawer, and cleanly reset to 0 after a cash closing is recorded.
  const latestSessionWithOpeningCash = periodSessions.find((s) =>
    new Decimal(s.openingCashIdr).gt(0)
  );
  const openingCash = latestSessionWithOpeningCash
    ? new Decimal(latestSessionWithOpeningCash.openingCashIdr)
    : new Decimal(0);
  const cashExpenses = todayExpenses
    .filter((e) => e.paymentMethod === 'cash')
    .reduce((acc, e) => acc.plus(e.amountIdr), new Decimal(0));
  const cashRefunds = todayRefunds
    .filter((r) => r.paymentMethod === 'cash')
    .reduce((acc, r) => acc.plus(new Decimal(r.deltaAmountIdr).abs()), new Decimal(0));

  const expectedCash = openingCash
    .plus(cashSales)
    .minus(cashExpenses)
    .minus(cashRefunds);

  return {
    branchId,
    preview: {
      openingCashIdr: openingCash.toFixed(2),
      cashSalesIdr: cashSales.toFixed(2),
      nonCashSalesIdr: nonCashSales.toFixed(2),
      cashExpensesIdr: cashExpenses.toFixed(2),
      cashRefundsIdr: cashRefunds.toFixed(2),
      expectedCashIdr: expectedCash.toFixed(2),
    },
    openSessions,
    history: historyRows.map((h) => ({
      ...h,
      closedAt: h.closedAt.toISOString(),
    })),
  };
}

export async function recordCashClosing(input: {
  branchId?: string | null;
  cashierSessionId?: string | null;
  actualCashIdr: string;
  notes?: string;
  actorUserId: string | null;
  ipAddress: string;
}) {
  const actual = new Decimal(input.actualCashIdr || 0);
  if (actual.isNegative()) {
    throw new ValidationError('Nominal kas fisik tidak boleh negatif.');
  }

  const snapshot = await getCashClosingPreviewAndHistory(input.branchId);
  const expected = new Decimal(snapshot.preview.expectedCashIdr);
  const variance = actual.minus(expected).toDecimalPlaces(2);

  const db = getDb();
  const created = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(cashClosings)
      .values({
        branchId: snapshot.branchId,
        cashierSessionId: input.cashierSessionId || null,
        closedByUserId: input.actorUserId,
        openingCashIdr: snapshot.preview.openingCashIdr,
        cashSalesIdr: snapshot.preview.cashSalesIdr,
        nonCashSalesIdr: snapshot.preview.nonCashSalesIdr,
        cashExpensesIdr: snapshot.preview.cashExpensesIdr,
        cashRefundsIdr: snapshot.preview.cashRefundsIdr,
        expectedCashIdr: expected.toFixed(2),
        actualCashIdr: actual.toFixed(2),
        varianceIdr: variance.toFixed(2),
        notes: (input.notes || '').trim(),
      })
      .returning();

    await tx.insert(cashClosingDetails).values([
      {
        cashClosingId: row.id,
        lineType: 'opening_cash',
        label: 'Saldo Kas Awal',
        amountIdr: snapshot.preview.openingCashIdr,
      },
      {
        cashClosingId: row.id,
        lineType: 'cash_sales',
        label: 'Penjualan Tunai',
        amountIdr: snapshot.preview.cashSalesIdr,
      },
      {
        cashClosingId: row.id,
        lineType: 'non_cash_sales',
        label: 'Penjualan Non-Tunai (QRIS & Transfer)',
        amountIdr: snapshot.preview.nonCashSalesIdr,
      },
      {
        cashClosingId: row.id,
        lineType: 'cash_expenses',
        label: 'Pengeluaran Tunai',
        amountIdr: snapshot.preview.cashExpensesIdr,
      },
    ]);

    if (input.cashierSessionId) {
      await tx
        .update(cashierSessions)
        .set({ status: 'closed', endedAt: new Date(), updatedAt: new Date() })
        .where(eq(cashierSessions.id, input.cashierSessionId));
    }

    // Clear openingCashIdr on sessions already accounted for in this cash closing
    // so deleting a cash closing history record later cannot resurrect stale opening cash.
    await tx
      .update(cashierSessions)
      .set({ openingCashIdr: '0.00', updatedAt: new Date() })
      .where(
        and(
          eq(cashierSessions.branchId, snapshot.branchId),
          or(
            eq(cashierSessions.status, 'open'),
            lte(cashierSessions.startedAt, row.closedAt)
          )
        )
      );

    await logAudit(
      {
        branchId: snapshot.branchId,
        actorUserId: input.actorUserId,
        action: 'CASH_CLOSING_RECORDED',
        entityType: 'cash_closing',
        entityId: row.id,
        afterJson: {
          expectedCashIdr: expected.toFixed(2),
          actualCashIdr: actual.toFixed(2),
          varianceIdr: variance.toFixed(2),
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return row;
  });

  return created;
}

export async function deleteCashClosings(input: {
  closingIds: string[];
  actorUserId: string | null;
  ipAddress: string;
}): Promise<{ deletedCount: number }> {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  const uniqueIds = Array.from(new Set(input.closingIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    throw new ValidationError(
      'Pilih minimal 1 riwayat penutupan kas untuk dihapus.'
    );
  }

  const deletedRows = await db.transaction(async (tx) => {
    const rows = await tx
      .delete(cashClosings)
      .where(inArray(cashClosings.id, uniqueIds))
      .returning({
        id: cashClosings.id,
        branchId: cashClosings.branchId,
      });

    if (rows.length === 0) {
      throw new NotFoundError('Riwayat penutupan kas tidak ditemukan.');
    }

    await logAudit(
      {
        branchId: rows[0].branchId,
        actorUserId: input.actorUserId,
        action: 'CASH_CLOSINGS_DELETED',
        entityType: 'cash_closing',
        entityId: rows[0].id,
        afterJson: {
          deletedCount: rows.length,
          deletedIds: rows.map((r) => r.id),
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return rows;
  });

  return { deletedCount: deletedRows.length };
}

export async function resetOpeningCashForBranchToday(input: {
  branchId?: string | null;
  actorUserId: string | null;
  ipAddress: string;
}): Promise<{ branchId: string; resetCount: number }> {
  await ensureDatabaseBootstrapped();
  const db = getDb();

  let targetBranchId = input.branchId || null;
  if (!targetBranchId) {
    const [b] = await db
      .select({ id: branches.id })
      .from(branches)
      .where(eq(branches.isActive, true))
      .orderBy(asc(branches.createdAt))
      .limit(1);
    if (!b) throw new NotFoundError('Cabang aktif tidak ditemukan.');
    targetBranchId = b.id;
  }

  const now = new Date();

  const updatedRows = await db.transaction(async (tx) => {
    const rows = await tx
      .update(cashierSessions)
      .set({ openingCashIdr: '0.00', updatedAt: now })
      .where(eq(cashierSessions.branchId, targetBranchId!))
      .returning({ id: cashierSessions.id });

    await logAudit(
      {
        branchId: targetBranchId,
        actorUserId: input.actorUserId,
        action: 'CASH_OPENING_RESET',
        entityType: 'cashier_session',
        entityId: rows[0]?.id ?? targetBranchId!,
        afterJson: {
          resetCount: rows.length,
          openingCashIdr: '0.00',
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return rows;
  });

  return {
    branchId: targetBranchId,
    resetCount: updatedRows.length,
  };
}
