/**
 * Time helpers. Cedarline runs on US Eastern time, and "out of hours" means Eastern hours, so the
 * engine needs local time without depending on the browser's time zone. US daylight saving starts at
 * 2:00 local on the second Sunday of March and ends at 2:00 local on the first Sunday of November.
 */

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Day of month of the nth Sunday (1-based) of a month, in UTC calendar terms. */
function nthSunday(year: number, monthIndex: number, n: number): number {
  const firstDow = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
  const firstSunday = 1 + ((7 - firstDow) % 7);
  return firstSunday + (n - 1) * 7;
}

/** UTC offset of US Eastern time at an instant, in hours (-4 in summer, -5 in winter). */
export function easternOffsetHours(ts: number): number {
  const year = new Date(ts).getUTCFullYear();
  // 2:00 EST = 07:00 UTC when DST starts; 2:00 EDT = 06:00 UTC when it ends.
  const dstStart = Date.UTC(year, 2, nthSunday(year, 2, 2), 7);
  const dstEnd = Date.UTC(year, 10, nthSunday(year, 10, 1), 6);
  return ts >= dstStart && ts < dstEnd ? -4 : -5;
}

export interface LocalParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: Weekday;
}

export function localParts(ts: number): LocalParts {
  const d = new Date(ts + easternOffsetHours(ts) * HOUR);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
    weekday: WEEKDAYS[d.getUTCDay()] as Weekday,
  };
}

/** Instant for a wall-clock time in US Eastern. */
export function fromLocal(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
): number {
  const wall = Date.UTC(year, month - 1, day, hour, minute, second);
  // Try winter time first, then check the guess lands on the same offset.
  const guess = wall + 5 * HOUR;
  const offset = easternOffsetHours(guess);
  return wall - offset * HOUR;
}

export function isWeekend(ts: number): boolean {
  const w = localParts(ts).weekday;
  return w === 'sat' || w === 'sun';
}

/** Business hours are 07:00 to 19:59 Eastern, Monday to Friday. */
export const BUSINESS_START_HOUR = 7;
export const BUSINESS_END_HOUR = 20;

export function isOffHours(ts: number): boolean {
  const { hour } = localParts(ts);
  return isWeekend(ts) || hour < BUSINESS_START_HOUR || hour >= BUSINESS_END_HOUR;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function isoDate(ts: number): string {
  const p = localParts(ts);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

export function formatTime(ts: number, withSeconds = false): string {
  const p = localParts(ts);
  return withSeconds ? `${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}` : `${pad(p.hour)}:${pad(p.minute)}`;
}

export function formatDay(ts: number): string {
  const p = localParts(ts);
  const wd = p.weekday.charAt(0).toUpperCase() + p.weekday.slice(1);
  return `${wd} ${p.day} ${MONTHS[p.month - 1]}`;
}

export function formatDateTime(ts: number, withSeconds = false): string {
  return `${formatDay(ts)} ${formatTime(ts, withSeconds)}`;
}

const UNIT_MS = { s: 1000, m: MINUTE, h: HOUR, d: DAY } as const;

/** Parses durations such as `30m`, `2h`, `1d` or `45s`. Returns null for anything else. */
export function parseDuration(text: string): number | null {
  const m = /^(\d+)\s*([smhd])$/.exec(text.trim());
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isSafeInteger(n) || n <= 0) return null;
  return n * UNIT_MS[m[2] as keyof typeof UNIT_MS];
}

/** Short human duration: 45s, 12m, 3h 20m, 2d 4h. */
export function formatDuration(ms: number): string {
  const abs = Math.abs(ms);
  if (abs < MINUTE) return `${Math.round(abs / 1000)}s`;
  if (abs < HOUR) return `${Math.round(abs / MINUTE)}m`;
  if (abs < DAY) {
    const h = Math.floor(abs / HOUR);
    const m = Math.round((abs - h * HOUR) / MINUTE);
    return m ? `${h}h ${m}m` : `${h}h`;
  }
  const d = Math.floor(abs / DAY);
  const h = Math.round((abs - d * DAY) / HOUR);
  return h ? `${d}d ${h}h` : `${d}d`;
}

/** Canonical form of a duration for display in rules: the largest whole unit. */
export function durationLabel(ms: number): string {
  if (ms % DAY === 0) return `${ms / DAY}d`;
  if (ms % HOUR === 0) return `${ms / HOUR}h`;
  if (ms % MINUTE === 0) return `${ms / MINUTE}m`;
  return `${Math.round(ms / 1000)}s`;
}
