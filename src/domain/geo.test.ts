import { describe, expect, it } from 'vitest';
import { distanceKm, judgeTravel, speedKmh } from './geo';
import { PLACES } from './network';
import { HOUR, MINUTE } from './time';

describe('great-circle distance', () => {
  it('matches published city distances', () => {
    // London to Paris is about 344 km; New York to Los Angeles about 3,936 km.
    expect(distanceKm({ lat: 51.5074, lon: -0.1278 }, { lat: 48.8566, lon: 2.3522 })).toBeCloseTo(343.6, 0);
    expect(distanceKm({ lat: 40.7128, lon: -74.006 }, { lat: 34.0522, lon: -118.2437 })).toBeGreaterThan(
      3930,
    );
    expect(distanceKm({ lat: 40.7128, lon: -74.006 }, { lat: 34.0522, lon: -118.2437 })).toBeLessThan(3945);
  });

  it('is zero for the same point and symmetric', () => {
    expect(distanceKm(PLACES.asheville, PLACES.asheville)).toBe(0);
    expect(distanceKm(PLACES.charlotte, PLACES.bucharest)).toBeCloseTo(
      distanceKm(PLACES.bucharest, PLACES.charlotte),
      9,
    );
  });

  it('handles the antimeridian and antipodes', () => {
    // Half a degree either side of 180 at the equator is one degree apart (about 111 km), not 39,900 km.
    expect(distanceKm({ lat: 0, lon: 179.5 }, { lat: 0, lon: -179.5 })).toBeCloseTo(111.2, 0);
    expect(distanceKm({ lat: 0, lon: 0 }, { lat: 0, lon: 180 })).toBeCloseTo(Math.PI * 6371.0088, 3);
  });

  it('puts Cedarline clinics close together and the attackers far away', () => {
    expect(distanceKm(PLACES.asheville, PLACES.charlotte)).toBeLessThan(200);
    expect(distanceKm(PLACES.charlotte, PLACES.bucharest)).toBeGreaterThan(8000);
  });
});

describe('travel speed', () => {
  it('divides distance by hours', () => {
    expect(speedKmh(900, HOUR)).toBe(900);
    expect(speedKmh(450, 30 * MINUTE)).toBe(900);
  });

  it('is infinite for a real distance in zero time, and zero for no distance', () => {
    expect(speedKmh(10, 0)).toBe(Number.POSITIVE_INFINITY);
    expect(speedKmh(0, 0)).toBe(0);
    expect(speedKmh(0, HOUR)).toBe(0);
  });
});

describe('impossible travel verdict', () => {
  const t = 1_000_000;
  it('fires for Charlotte to Bucharest in 39 minutes', () => {
    const v = judgeTravel(
      { ...PLACES.charlotte, ts: t },
      { ...PLACES.bucharest, ts: t + 39 * MINUTE },
      900,
      500,
    );
    expect(v.impossible).toBe(true);
    expect(v.kmh).toBeGreaterThan(12000);
  });

  it('does not fire for a real flight from Charlotte to Denver', () => {
    const v = judgeTravel({ ...PLACES.charlotte, ts: t }, { ...PLACES.denver, ts: t + 6 * HOUR }, 900, 500);
    expect(v.km).toBeGreaterThan(2000);
    expect(v.impossible).toBe(false);
  });

  it('ignores short hops however fast, because IP geolocation jitters', () => {
    const v = judgeTravel({ ...PLACES.asheville, ts: t }, { ...PLACES.greenville, ts: t + MINUTE }, 900, 500);
    expect(v.kmh).toBeGreaterThan(900);
    expect(v.impossible).toBe(false);
  });

  it('uses the speed limit as a strict bound and the distance floor as inclusive', () => {
    const a = { lat: 0, lon: 0, ts: 0 };
    const b = { lat: 0, lon: 9, ts: 0 };
    const km = distanceKm(a, b);
    const exactly = judgeTravel(a, { ...b, ts: (km / 900) * HOUR }, 900, km);
    expect(exactly.kmh).toBeCloseTo(900, 6);
    expect(exactly.impossible).toBe(false);
    const faster = judgeTravel(a, { ...b, ts: (km / 901) * HOUR }, 900, km);
    expect(faster.impossible).toBe(true);
  });

  it('works whichever order the two sign-ins are passed in', () => {
    const v = judgeTravel(
      { ...PLACES.bucharest, ts: t + 39 * MINUTE },
      { ...PLACES.charlotte, ts: t },
      900,
      500,
    );
    expect(v.impossible).toBe(true);
  });
});
