import { describe, expect, it } from 'vitest';
import {
  DAY,
  HOUR,
  MINUTE,
  durationLabel,
  easternOffsetHours,
  formatDateTime,
  formatDuration,
  fromLocal,
  isOffHours,
  isWeekend,
  isoDate,
  localParts,
  parseDuration,
} from './time';

describe('US Eastern offset', () => {
  it('is UTC-5 in winter and UTC-4 in summer', () => {
    expect(easternOffsetHours(Date.UTC(2026, 11, 16, 12))).toBe(-5);
    expect(easternOffsetHours(Date.UTC(2026, 6, 4, 12))).toBe(-4);
  });

  it('switches at 2:00 local on the second Sunday of March (8 Mar 2026)', () => {
    // 2:00 EST = 07:00 UTC.
    expect(easternOffsetHours(Date.UTC(2026, 2, 8, 6, 59))).toBe(-5);
    expect(easternOffsetHours(Date.UTC(2026, 2, 8, 7, 0))).toBe(-4);
    // The first Sunday (1 Mar) is not the switch.
    expect(easternOffsetHours(Date.UTC(2026, 2, 1, 12))).toBe(-5);
  });

  it('switches back at 2:00 local on the first Sunday of November (1 Nov 2026)', () => {
    // 2:00 EDT = 06:00 UTC.
    expect(easternOffsetHours(Date.UTC(2026, 10, 1, 5, 59))).toBe(-4);
    expect(easternOffsetHours(Date.UTC(2026, 10, 1, 6, 0))).toBe(-5);
  });

  it('handles a year where March starts on a Sunday (2026) and one where it does not (2027)', () => {
    // 2027: second Sunday of March is 14 Mar.
    expect(easternOffsetHours(Date.UTC(2027, 2, 14, 6, 59))).toBe(-5);
    expect(easternOffsetHours(Date.UTC(2027, 2, 14, 7, 0))).toBe(-4);
  });
});

describe('local wall-clock conversion', () => {
  it('round-trips winter and summer times', () => {
    const winter = fromLocal(2026, 12, 20, 2, 17);
    expect(winter).toBe(Date.UTC(2026, 11, 20, 7, 17));
    expect(localParts(winter)).toMatchObject({
      year: 2026,
      month: 12,
      day: 20,
      hour: 2,
      minute: 17,
      weekday: 'sun',
    });
    const summer = fromLocal(2026, 7, 4, 9, 30);
    expect(summer).toBe(Date.UTC(2026, 6, 4, 13, 30));
    expect(localParts(summer).hour).toBe(9);
  });

  it('knows the case window starts on a Monday', () => {
    expect(localParts(fromLocal(2026, 12, 14)).weekday).toBe('mon');
    expect(isoDate(fromLocal(2026, 12, 27, 23, 59))).toBe('2026-12-27');
  });

  it('formats days and times', () => {
    expect(formatDateTime(fromLocal(2026, 12, 16, 2, 6, 10))).toBe('Wed 16 Dec 02:06');
    expect(formatDateTime(fromLocal(2026, 12, 16, 2, 6, 10), true)).toBe('Wed 16 Dec 02:06:10');
  });
});

describe('off-hours', () => {
  it('treats 07:00 to 19:59 on weekdays as business hours', () => {
    expect(isOffHours(fromLocal(2026, 12, 16, 6, 59))).toBe(true);
    expect(isOffHours(fromLocal(2026, 12, 16, 7, 0))).toBe(false);
    expect(isOffHours(fromLocal(2026, 12, 16, 19, 59))).toBe(false);
    expect(isOffHours(fromLocal(2026, 12, 16, 20, 0))).toBe(true);
  });

  it('treats the whole weekend as off-hours', () => {
    expect(isWeekend(fromLocal(2026, 12, 19, 12))).toBe(true);
    expect(isOffHours(fromLocal(2026, 12, 20, 12))).toBe(true);
    expect(isWeekend(fromLocal(2026, 12, 21, 0, 0))).toBe(false);
  });

  it('uses Eastern time, not UTC (01:00 UTC Thursday is Wednesday evening)', () => {
    const ts = Date.UTC(2026, 11, 17, 1, 0);
    expect(localParts(ts)).toMatchObject({ weekday: 'wed', hour: 20 });
    expect(isOffHours(ts)).toBe(true);
  });
});

describe('durations', () => {
  it('parses s, m, h and d', () => {
    expect(parseDuration('45s')).toBe(45_000);
    expect(parseDuration('30m')).toBe(30 * MINUTE);
    expect(parseDuration(' 2h ')).toBe(2 * HOUR);
    expect(parseDuration('7d')).toBe(7 * DAY);
  });

  it('rejects zero, negatives, decimals, missing units and unknown units', () => {
    for (const bad of ['0m', '-5m', '1.5h', '30', 'h', '2w', '', '10 minutes'])
      expect(parseDuration(bad)).toBeNull();
  });

  it('formats for people and for rules', () => {
    expect(formatDuration(39 * MINUTE + 36_000)).toBe('40m');
    expect(formatDuration(3 * HOUR + 20 * MINUTE)).toBe('3h 20m');
    expect(formatDuration(2 * DAY)).toBe('2d');
    expect(formatDuration(12_000)).toBe('12s');
    expect(durationLabel(90 * MINUTE)).toBe('90m');
    expect(durationLabel(2 * HOUR)).toBe('2h');
    expect(durationLabel(3 * DAY)).toBe('3d');
  });
});
