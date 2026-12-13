export interface BrowserGpsReading {
  latitude: number;
  longitude: number;
  accuracy: number;
}

/**
 * Samples browser geolocation briefly via watchPosition to pick the most accurate
 * reading (lowest accuracy radius in meters) instead of trusting a single rough first fix.
 */
export function readBestBrowserGpsPosition(
  options?: { sampleWindowMs?: number; targetAccuracyMeters?: number }
): Promise<BrowserGpsReading> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('GEOLOCATION_UNAVAILABLE'));
      return;
    }

    const sampleWindowMs = options?.sampleWindowMs ?? 2200;
    const targetAccuracy = options?.targetAccuracyMeters ?? 12;

    let settled = false;
    let best: BrowserGpsReading | null = null;
    let watchId: number | null = null;
    let windowTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
      if (windowTimer !== null) {
        clearTimeout(windowTimer);
        windowTimer = null;
      }
    };

    const finishSuccess = (reading: BrowserGpsReading) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(reading);
    };

    const finishError = (err: GeolocationPositionError | Error) => {
      if (settled) return;
      if (best) {
        finishSuccess(best);
        return;
      }
      settled = true;
      cleanup();
      reject(err);
    };

    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const current: BrowserGpsReading = {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        };
        if (!best || current.accuracy < best.accuracy) {
          best = current;
        }
        if (current.accuracy <= targetAccuracy) {
          finishSuccess(current);
          return;
        }
        if (!windowTimer) {
          windowTimer = setTimeout(() => {
            if (best) finishSuccess(best);
          }, sampleWindowMs);
        }
      },
      (geoErr) => {
        if (best) {
          finishSuccess(best);
          return;
        }
        // Fallback single shot in case watchPosition fails immediately
        navigator.geolocation.getCurrentPosition(
          (pos) =>
            finishSuccess({
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              accuracy: pos.coords.accuracy,
            }),
          () => finishError(geoErr),
          { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
        );
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      }
    );

    // Safety fallback if browser neither fires watch callback nor error quickly
    setTimeout(() => {
      if (!settled && best) {
        finishSuccess(best);
      }
    }, sampleWindowMs + 10000);
  });
}
