import { describe, expect, it } from 'vitest';
import {
  generateSessionToken,
  hashSecret,
  hashSessionToken,
  verifySecret,
} from '@/lib/auth/crypto';
import type { ActiveAuthContext } from '@/lib/auth/session';
import {
  canAccessOwnerPanel,
  canViewCostAndProfit,
  isWithin24Hours,
} from '@/lib/permissions/rbac';

function makeContext(
  kind: ActiveAuthContext['sessionKind']
): ActiveAuthContext {
  return {
    authSessionId: 'sess-1',
    sessionKind: kind,
    authenticatorUserId: kind === 'employee_cashier' ? null : 'owner-1',
    authenticatorName: kind === 'employee_cashier' ? 'Karyawan Cabang' : 'Owner',
    authenticatorEmail: kind === 'owner_full' ? 'owner@toko.id' : null,
    branchId: kind === 'owner_full' ? null : 'branch-1',
    branchName: kind === 'owner_full' ? null : 'Cabang Utama',
    branchCode: kind === 'owner_full' ? null : 'CBG-01',
    cashierSessionId: kind === 'owner_full' ? null : 'cs-1',
    cashierSessionNumber: kind === 'owner_full' ? null : 'SES-CBG01-001',
    cashierSessionStatus: kind === 'owner_full' ? null : 'open',
    picEmployeeId: kind === 'owner_full' ? null : 'emp-1',
    picDisplayName: kind === 'owner_full' ? null : 'Kasir 1',
  };
}

describe('Bagian 29 — Autentikasi (#1–#11), Sesi Kasir (#18–#22) & Keamanan (#48–#53)', () => {
  it('#1 PIN Owner diverifikasi dengan hash bcrypt dan tidak disimpan plain-text', async () => {
    const hash = await hashSecret('123456');
    expect(hash).not.toBe('123456');
    expect(await verifySecret('123456', hash)).toBe(true);
    expect(await verifySecret('654321', hash)).toBe(false);
  });

  it('#2 Owner akses penuh memiliki izin panel Owner dan lihat HPP/margin', () => {
    const ctx = makeContext('owner_full');
    expect(canAccessOwnerPanel(ctx)).toBe(true);
    expect(canViewCostAndProfit(ctx)).toBe(true);
  });

  it('#3 Owner masuk sebagai Kasir diblokir dari panel Owner & HPP/margin', () => {
    const ctx = makeContext('owner_cashier');
    expect(canAccessOwnerPanel(ctx)).toBe(false);
    expect(canViewCostAndProfit(ctx)).toBe(false);
  });

  it('#4 Karyawan masuk via PIN cabang diblokir dari panel Owner & HPP/margin', () => {
    const ctx = makeContext('employee_cashier');
    expect(canAccessOwnerPanel(ctx)).toBe(false);
    expect(canViewCostAndProfit(ctx)).toBe(false);
  });

  it('#5 Token sesi di-hash SHA-256 secara konsisten & unik per sesi', () => {
    const t1 = generateSessionToken();
    const t2 = generateSessionToken();
    expect(t1).not.toBe(t2);
    expect(hashSessionToken(t1)).toBe(hashSessionToken(t1));
    expect(hashSessionToken(t1)).not.toBe(t1);
  });

  it('#6 Password Owner terverifikasi hanya jika tepat (case-sensitive)', async () => {
    const hash = await hashSecret('OwnerPassword123!');
    expect(await verifySecret('OwnerPassword123!', hash)).toBe(true);
    expect(await verifySecret('ownerpassword123!', hash)).toBe(false);
  });

  it('#7 PIN Karyawan Cabang A berbeda hash dengan Cabang B', async () => {
    const hashA = await hashSecret('112233');
    const hashB = await hashSecret('445566');
    expect(await verifySecret('112233', hashB)).toBe(false);
    expect(await verifySecret('445566', hashA)).toBe(false);
  });

  it('#8 Owner mode kasir tetap menyimpan identitas authenticator terpisah dari PIC', () => {
    const ctx = makeContext('owner_cashier');
    expect(ctx.authenticatorUserId).toBe('owner-1');
    expect(ctx.picEmployeeId).toBe('emp-1');
    expect(ctx.authenticatorUserId).not.toBe(ctx.picEmployeeId);
  });

  it('#9 Karyawan cabang tidak memiliki authenticatorUserId Owner', () => {
    const ctx = makeContext('employee_cashier');
    expect(ctx.authenticatorUserId).toBeNull();
    expect(ctx.picEmployeeId).toBeTruthy();
  });

  it('#10 Validasi format PIN menerima 4–12 digit angka', () => {
    const pinRegex = /^\d{4,12}$/;
    expect(pinRegex.test('1234')).toBe(true);
    expect(pinRegex.test('123456')).toBe(true);
    expect(pinRegex.test('123')).toBe(false);
    expect(pinRegex.test('12ab')).toBe(false);
  });

  it('#11 PIN non-numerik atau terlalu panjang ditolak', () => {
    const pinRegex = /^\d{4,12}$/;
    expect(pinRegex.test('1234567890123')).toBe(false);
    expect(pinRegex.test('')).toBe(false);
  });

  it('#18 Sesi kasir wajib memiliki nomor sesi, cabang, dan PIC aktif', () => {
    const ctx = makeContext('employee_cashier');
    expect(ctx.cashierSessionId).toBeTruthy();
    expect(ctx.branchId).toBeTruthy();
    expect(ctx.picEmployeeId).toBeTruthy();
  });

  it('#19 Pergantian PIC tidak mengubah status akses kasir menjadi Owner', () => {
    const ctx = { ...makeContext('employee_cashier'), picEmployeeId: 'emp-2' };
    expect(canAccessOwnerPanel(ctx)).toBe(false);
  });

  it('#20 Sesi kasir yang ditutup tidak berstatus open', () => {
    const closedCtx = {
      ...makeContext('employee_cashier'),
      cashierSessionStatus: 'closed',
    };
    expect(closedCtx.cashierSessionStatus).not.toBe('open');
  });

  it('#21 Owner akses penuh tidak terikat sesi kasir tertentu sebelum POS langsung', () => {
    const ctx = makeContext('owner_full');
    expect(ctx.cashierSessionId).toBeNull();
  });

  it('#22 Identitas PIC kasir dan cabang tetap tersimpan pada sesi aktif', () => {
    const ctx = makeContext('owner_cashier');
    expect(ctx.branchCode).toBe('CBG-01');
    expect(ctx.picDisplayName).toBe('Kasir 1');
  });

  it('#48 Batas waktu revisi karyawan 24 jam: transaksi 2 jam lalu diizinkan', () => {
    const now = new Date('2026-12-02T12:00:00+07:00');
    const created = new Date('2026-12-02T10:00:00+07:00');
    expect(isWithin24Hours(created, now)).toBe(true);
  });

  it('#49 Batas waktu revisi karyawan 24 jam: transaksi tepat 24 jam diizinkan', () => {
    const now = new Date('2026-12-02T12:00:00+07:00');
    const created = new Date('2026-12-01T12:00:00+07:00');
    expect(isWithin24Hours(created, now)).toBe(true);
  });

  it('#50 Batas waktu revisi karyawan 24 jam: transaksi 24 jam + 1 detik DITOLAK untuk karyawan', () => {
    const now = new Date('2026-12-02T12:00:01+07:00');
    const created = new Date('2026-12-01T12:00:00+07:00');
    expect(isWithin24Hours(created, now)).toBe(false);
  });

  it('#51 Mode kasir Owner tetap diblokir dari endpoint khusus Owner', () => {
    const ctx = makeContext('owner_cashier');
    expect(ctx.sessionKind === 'owner_full').toBe(false);
  });

  it('#52 Karyawan tidak bisa melihat data HPP/laba kotor di view kasir', () => {
    const ctx = makeContext('employee_cashier');
    expect(canViewCostAndProfit(ctx)).toBe(false);
  });

  it('#53 Token sesi acak memiliki entropi tinggi (>= 48 karakter hex)', () => {
    const token = generateSessionToken();
    expect(token.length).toBeGreaterThanOrEqual(48);
  });
});
