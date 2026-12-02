import { describe, expect, it } from 'vitest';
import {
  haversineDistanceMeters,
  validateBranchLocation,
} from '@/lib/geo/haversine';

describe('Bagian 29 — Verifikasi Lokasi GPS Cabang (#12–#17)', () => {
  const branchLat = -6.2;
  const branchLng = 106.8166667;

  it('#12 Lokasi tepat di titik cabang (jarak 0 m) dan akurasi baik LOLOS', () => {
    const res = validateBranchLocation({
      deviceLatitude: branchLat,
      deviceLongitude: branchLng,
      accuracyMeters: 10,
      branchLatitude: branchLat,
      branchLongitude: branchLng,
      radiusLimitMeters: 3,
      maxGpsAccuracyMeters: 25,
    });
    expect(res.passed).toBe(true);
    expect(res.status).toBe('passed');
    expect(res.distanceMeters).toBeLessThanOrEqual(0.1);
  });

  it('#13 Lokasi dalam radius <= 3 meter LOLOS', () => {
    // ~2 meters north (~0.000018 deg latitude)
    const res = validateBranchLocation({
      deviceLatitude: branchLat + 0.000018,
      deviceLongitude: branchLng,
      accuracyMeters: 15,
      branchLatitude: branchLat,
      branchLongitude: branchLng,
      radiusLimitMeters: 3,
      maxGpsAccuracyMeters: 25,
    });
    expect(res.passed).toBe(true);
    expect(res.distanceMeters).toBeLessThanOrEqual(3);
  });

  it('#14 Lokasi di luar radius (> 3 meter, misal 25 meter) DITOLAK (outside_radius)', () => {
    const res = validateBranchLocation({
      deviceLatitude: branchLat + 0.00025,
      deviceLongitude: branchLng,
      accuracyMeters: 10,
      branchLatitude: branchLat,
      branchLongitude: branchLng,
      radiusLimitMeters: 3,
      maxGpsAccuracyMeters: 25,
    });
    expect(res.passed).toBe(false);
    expect(res.status).toBe('outside_radius');
    expect(res.distanceMeters).toBeGreaterThan(3);
  });

  it('#15 Akurasi GPS terlalu buruk (> 25 meter) DITOLAK (inaccurate_gps)', () => {
    const res = validateBranchLocation({
      deviceLatitude: branchLat,
      deviceLongitude: branchLng,
      accuracyMeters: 60,
      branchLatitude: branchLat,
      branchLongitude: branchLng,
      radiusLimitMeters: 3,
      maxGpsAccuracyMeters: 25,
    });
    expect(res.passed).toBe(false);
    expect(res.status).toBe('inaccurate_gps');
  });

  it('#16 Koordinat tidak valid (NaN / di luar rentang lat-lng) DITOLAK (invalid_coordinates)', () => {
    const res = validateBranchLocation({
      deviceLatitude: 999,
      deviceLongitude: branchLng,
      accuracyMeters: 5,
      branchLatitude: branchLat,
      branchLongitude: branchLng,
      radiusLimitMeters: 3,
      maxGpsAccuracyMeters: 25,
    });
    expect(res.passed).toBe(false);
    expect(res.status).toBe('invalid_coordinates');
  });

  it('#17 Kalibrasi radius cabang oleh Owner (misal 15 meter) dihormati secara dinamis', () => {
    const dist = haversineDistanceMeters(
      branchLat,
      branchLng,
      branchLat + 0.00009,
      branchLng
    );
    expect(dist).toBeGreaterThan(8);
    expect(dist).toBeLessThan(12);

    const res = validateBranchLocation({
      deviceLatitude: branchLat + 0.00009,
      deviceLongitude: branchLng,
      accuracyMeters: 12,
      branchLatitude: branchLat,
      branchLongitude: branchLng,
      radiusLimitMeters: 15,
      maxGpsAccuracyMeters: 25,
    });
    expect(res.passed).toBe(true);
  });
});
