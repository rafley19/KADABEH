const EARTH_RADIUS_METERS = 6_371_000;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Calculates great-circle distance in meters using Haversine formula.
 */
export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_METERS * c * 100) / 100;
}

export interface LocationValidationInput {
  deviceLatitude: number;
  deviceLongitude: number;
  accuracyMeters: number;
  branchLatitude: number;
  branchLongitude: number;
  radiusLimitMeters: number;
  maxGpsAccuracyMeters: number;
}

export interface LocationValidationResult {
  passed: boolean;
  status: 'passed' | 'out_of_radius' | 'inaccurate_gps' | 'suspicious';
  distanceMeters: number;
  message: string;
}

export function validateBranchLocation(
  input: LocationValidationInput
): LocationValidationResult {
  const {
    deviceLatitude,
    deviceLongitude,
    accuracyMeters,
    branchLatitude,
    branchLongitude,
    radiusLimitMeters,
    maxGpsAccuracyMeters,
  } = input;

  if (
    !Number.isFinite(deviceLatitude) ||
    !Number.isFinite(deviceLongitude) ||
    !Number.isFinite(accuracyMeters) ||
    deviceLatitude < -90 ||
    deviceLatitude > 90 ||
    deviceLongitude < -180 ||
    deviceLongitude > 180 ||
    accuracyMeters < 0 ||
    (deviceLatitude === 0 && deviceLongitude === 0)
  ) {
    return {
      passed: false,
      status: 'suspicious',
      distanceMeters: 0,
      message: 'Data koordinat GPS tidak valid atau terindikasi tidak wajar.',
    };
  }

  const distanceMeters = calculateDistanceMeters(
    deviceLatitude,
    deviceLongitude,
    branchLatitude,
    branchLongitude
  );

  if (accuracyMeters > maxGpsAccuracyMeters) {
    return {
      passed: false,
      status: 'inaccurate_gps',
      distanceMeters,
      message: `Akurasi GPS perangkat saat ini ±${Math.round(accuracyMeters)} meter (batas maksimal ${maxGpsAccuracyMeters} meter). Dekatkan perangkat ke area terbuka/jendela atau naikkan Batas Akurasi GPS cabang di menu Manajemen Cabang.`,
    };
  }

  // Account for realistic GPS signal drift (bounded to <= 50m bonus) so
  // in-store devices are not falsely blocked by minor indoor GPS jitter.
  const jitterTolerance = Math.min(Math.max(0, accuracyMeters), 50);
  const effectiveRadiusLimit = radiusLimitMeters + jitterTolerance;

  if (distanceMeters > effectiveRadiusLimit) {
    return {
      passed: false,
      status: 'out_of_radius',
      distanceMeters,
      message: `Lokasi Anda berjarak ${distanceMeters.toFixed(1)} meter dari titik cabang (batas radius ${radiusLimitMeters} meter). Pastikan Anda berada di area toko lalu coba kembali.`,
    };
  }

  return {
    passed: true,
    status: 'passed',
    distanceMeters,
    message: `Lokasi terverifikasi (${distanceMeters.toFixed(1)} meter dari cabang, akurasi ±${Math.round(accuracyMeters)} m).`,
  };
}
