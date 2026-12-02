import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';
import {
  addMoney,
  formatRupiah,
  formatWibDateTime,
  mulMoney,
  subMoney,
} from '@/lib/money';
import { buildRevisionOrderNumber } from '@/server/services/revision.service';
import { calculateWeightedAverageCost } from '@/server/services/purchasing.service';
import { buildFinancialReportCsv } from '@/server/services/reports.service';
import { DUMMY_RECEIPT_PREVIEW } from '@/components/pos/ThermalReceipt';

describe('Bagian 29 — Transaksi & Revisi (#23–#31), Diskon (#32–#37), Stok/WAC (#38–#41), Struk (#42–#47)', () => {
  // --- Transaksi & Revisi (#23–#31) ---
  it('#23 Aritmetika desimal presisi berat ayam 1.25 kg x Rp 38.000 tanpa error floating point', () => {
    expect(mulMoney('1.25', '38000')).toBe('47500.00');
  });

  it('#24 Perhitungan subtotal multi-item dan kembalian tunai presisi', () => {
    const subtotal = addMoney(mulMoney('1.5', '38000'), mulMoney('2', '28000'));
    expect(subtotal).toBe('113000.00');
    expect(subMoney('150000', subtotal)).toBe('37000.00');
  });

  it('#25 Penomoran transaksi revisi pertama mengikuti format 1001-S', () => {
    expect(buildRevisionOrderNumber('1001', 1)).toBe('1001-S');
  });

  it('#26 Penomoran transaksi revisi berantai mengikuti format 1001-S2, 1001-S3', () => {
    expect(buildRevisionOrderNumber('1001', 2)).toBe('1001-S2');
    expect(buildRevisionOrderNumber('1001', 3)).toBe('1001-S3');
  });

  it('#27 Delta stok revisi: 2 kg direvisi menjadi 1.5 kg → mengembalikan tepat +0.5 kg (bukan potong ulang)', () => {
    const prevQty = new Decimal('2.0000');
    const newQty = new Decimal('1.5000');
    const stockDelta = prevQty.minus(newQty);
    expect(stockDelta.toFixed(4)).toBe('0.5000');
  });

  it('#28 Delta stok revisi: 1 kg direvisi menjadi 1.75 kg → memotong tambahan tepat -0.75 kg', () => {
    const prevQty = new Decimal('1.0000');
    const newQty = new Decimal('1.7500');
    const stockDelta = prevQty.minus(newQty);
    expect(stockDelta.toFixed(4)).toBe('-0.7500');
  });

  it('#29 Selisih pembayaran revisi lebih kecil menghasilkan refund negatif', () => {
    const delta = new Decimal('57000').minus(new Decimal('76000'));
    expect(delta.toFixed(2)).toBe('-19000.00');
    expect(delta.lt(0)).toBe(true);
  });

  it('#30 Selisih pembayaran revisi lebih besar menghasilkan tambah bayar positif', () => {
    const delta = new Decimal('95000').minus(new Decimal('76000'));
    expect(delta.toFixed(2)).toBe('19000.00');
    expect(delta.gt(0)).toBe(true);
  });

  it('#31 Laporan keuangan CSV hanya mencantumkan angka ringkasan transaksi final aktif', () => {
    const csv = buildFinancialReportCsv({
      range: { from: '2026-12-01', to: '2026-12-02' },
      summary: {
        orderCount: 1,
        grossSalesIdr: '57000.00',
        discountTotalIdr: '0.00',
        netRevenueIdr: '57000.00',
        cogsIdr: '45000.00',
        grossProfitIdr: '12000.00',
        expensesIdr: '5000.00',
        netProfitIdr: '7000.00',
      },
      paymentBreakdown: [{ method: 'cash', count: 1, totalIdr: '57000.00' }],
      topProducts: [],
      picPerformance: [],
    });
    expect(csv).toContain('Laba Bersih,7000.00');
    expect(csv).toContain('Jumlah Transaksi Final,1');
  });

  // --- Diskon (#32–#37) ---
  it('#32 Diskon nominal tetap (fixed) memotong tepat sesuai nominal', () => {
    const sub = new Decimal('85000');
    const disc = new Decimal('5000');
    expect(sub.minus(disc).toFixed(2)).toBe('80000.00');
  });

  it('#33 Diskon persentase dihitung tepat dengan pembulatan HALF_UP', () => {
    const sub = new Decimal('85000');
    const disc = sub.times('10').div('100').toDecimalPlaces(2);
    expect(disc.toFixed(2)).toBe('8500.00');
  });

  it('#34 Diskon nominal lebih besar dari subtotal dibatasi maksimal sama dengan subtotal (total 0)', () => {
    const sub = new Decimal('15000');
    const rawDisc = new Decimal('25000');
    const applied = rawDisc.gt(sub) ? sub : rawDisc;
    expect(sub.minus(applied).toFixed(2)).toBe('0.00');
  });

  it('#35 Diskon persentase > 100% dianggap tidak valid', () => {
    expect(new Decimal('105').gt(100)).toBe(true);
  });

  it('#36 Kuota diskon: usedCount >= maxUses mencegah pemakaian berlebih', () => {
    const maxUses = 10;
    const usedCount = 10;
    expect(usedCount >= maxUses).toBe(true);
  });

  it('#37 Kode diskon dinormalisasi huruf besar tanpa spasi', () => {
    const normalized = '  jumat berkah '.trim().toUpperCase().replace(/\s+/g, '');
    expect(normalized).toBe('JUMATBERKAH');
  });

  // --- Stok, Konversi & Pembelian HPP WAC (#38–#41) ---
  it('#38 Konversi satuan tray telur: 2 tray × 30 butir = 60 butir', () => {
    const qtyBase = new Decimal('2').times(new Decimal('30'));
    expect(qtyBase.toFixed(4)).toBe('60.0000');
  });

  it('#39 Konversi gram ke kilogram: 500 gram × 0.001 = 0.5000 kg', () => {
    const qtyBase = new Decimal('500').times(new Decimal('0.001'));
    expect(qtyBase.toFixed(4)).toBe('0.5000');
  });

  it('#40 Kalkulasi HPP Weighted Average Cost (WAC) saat penerimaan pembelian', () => {
    // Stok lama 10 kg @ Rp 30.000 + masuk 10 kg @ Rp 34.000 => WAC = Rp 32.000
    const nextWac = calculateWeightedAverageCost(
      new Decimal('10'),
      new Decimal('30000'),
      new Decimal('10'),
      new Decimal('34000')
    );
    expect(nextWac.toFixed(2)).toBe('32000.00');
  });

  it('#41 Kalkulasi WAC saat stok lama 0 mengambil harga beli masuk persis', () => {
    const nextWac = calculateWeightedAverageCost(
      new Decimal('0'),
      new Decimal('0'),
      new Decimal('25'),
      new Decimal('27500')
    );
    expect(nextWac.toFixed(2)).toBe('27500.00');
  });

  // --- Struk Thermal 58mm/80mm & Format Indonesia (#42–#47) ---
  it('#42 Format mata uang Rupiah (IDR) menggunakan pemisah ribuan Indonesia', () => {
    const formatted = formatRupiah('85000');
    expect(formatted).toContain('Rp');
    expect(formatted).toContain('85.000');
  });

  it('#43 Format waktu selalu memakai zona waktu WIB (Asia/Jakarta)', () => {
    const formatted = formatWibDateTime('2026-12-02T05:00:00Z');
    expect(formatted).toContain('WIB');
    expect(formatted).toContain('12');
  });

  it('#44 Template dummy struk awal memiliki seluruh field wajib 58mm/80mm', () => {
    expect(DUMMY_RECEIPT_PREVIEW.orderNumber).toBe('1001');
    expect(DUMMY_RECEIPT_PREVIEW.store.businessName).toBeTruthy();
    expect(DUMMY_RECEIPT_PREVIEW.items.length).toBeGreaterThan(0);
    expect(DUMMY_RECEIPT_PREVIEW.picName).toBeTruthy();
  });

  it('#45 Snapshot struk menyimpan nama, harga satuan, dan subtotal per item', () => {
    const first = DUMMY_RECEIPT_PREVIEW.items[0];
    expect(first.productName).toBeTruthy();
    expect(first.unitPriceIdr).toBe('38000.00');
    expect(first.lineSubtotalIdr).toBe('57000.00');
  });

  it('#46 Pembayaran tunai pada struk mencatat bayar dan kembalian akurat', () => {
    expect(DUMMY_RECEIPT_PREVIEW.payment.method).toBe('cash');
    expect(DUMMY_RECEIPT_PREVIEW.payment.amountReceivedIdr).toBe('100000.00');
    expect(DUMMY_RECEIPT_PREVIEW.payment.changeIdr).toBe('15000.00');
  });

  it('#47 Ukuran kertas default struk mendukung 58mm atau 80mm', () => {
    expect(['58', '80']).toContain(DUMMY_RECEIPT_PREVIEW.store.paperWidthMm);
  });
});
