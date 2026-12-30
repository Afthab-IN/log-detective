/** Great-circle distance and travel speed, used by the impossible-travel detector. */

export const EARTH_RADIUS_KM = 6371.0088; // IUGG mean radius

export interface LatLon {
  lat: number;
  lon: number;
}

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Haversine distance in kilometres. */
export function distanceKm(a: LatLon, b: LatLon): number {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Speed in km/h needed to cover `km` in `ms` milliseconds. Zero elapsed time with a real distance is
 * infinitely fast; zero distance is zero speed whatever the time.
 */
export function speedKmh(km: number, ms: number): number {
  if (km <= 0) return 0;
  if (ms <= 0) return Number.POSITIVE_INFINITY;
  return km / (ms / 3_600_000);
}

export interface TravelVerdict {
  km: number;
  kmh: number;
  impossible: boolean;
}

/**
 * Two sign-ins are "impossible travel" when they are at least `minDistanceKm` apart and getting from
 * one to the other would need more than `maxSpeedKmh` (a commercial jet cruises near 900 km/h).
 * The distance floor stops IP-geolocation jitter between nearby cities from firing.
 */
export function judgeTravel(
  from: LatLon & { ts: number },
  to: LatLon & { ts: number },
  maxSpeedKmh: number,
  minDistanceKm: number,
): TravelVerdict {
  const km = distanceKm(from, to);
  const kmh = speedKmh(km, Math.abs(to.ts - from.ts));
  return { km, kmh, impossible: km >= minDistanceKm && kmh > maxSpeedKmh };
}
