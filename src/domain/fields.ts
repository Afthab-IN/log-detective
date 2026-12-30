import type { LogEvent } from './types';
import { isOffHours, isWeekend, isoDate, localParts } from './time';

export type FieldType = 'string' | 'number' | 'boolean';

export type FieldValue = string | number | boolean | undefined;

export interface FieldDef {
  name: string;
  type: FieldType;
  description: string;
  get: (e: LogEvent) => FieldValue;
  /** Included in free-text search. */
  text?: boolean;
  /** Derived at query time rather than stored on the event. */
  derived?: boolean;
}

const stored = (name: keyof LogEvent, type: FieldType, description: string, text = false): FieldDef => ({
  name,
  type,
  description,
  text,
  get: (e) => e[name] as FieldValue,
});

export const FIELDS: readonly FieldDef[] = [
  stored('id', 'number', 'Event number'),
  stored('source', 'string', 'signin, admin, file, vpn or mail', true),
  stored('action', 'string', 'What happened, e.g. signin, role.assign, file.download', true),
  stored('user', 'string', 'Acting account', true),
  stored('result', 'string', 'success, failure or info', true),
  stored('ip', 'string', 'Client IP address', true),
  stored('country', 'string', 'Two-letter country code from IP geolocation', true),
  stored('city', 'string', 'City from IP geolocation', true),
  stored('isp', 'string', 'Network owner of the IP', true),
  stored('ip_class', 'string', 'office, residential, mobile, vpn, hosting or hotel', true),
  stored('device', 'string', 'Device or client', true),
  stored('app', 'string', 'Application signed in to', true),
  stored('mfa', 'string', 'MFA outcome, e.g. push_approved, push_denied, remembered', true),
  stored('reason', 'string', 'Failure reason', true),
  stored('target', 'string', 'Account or object acted on', true),
  stored('role', 'string', 'Role granted or removed', true),
  stored('object', 'string', 'File path', true),
  stored('site', 'string', 'File library', true),
  stored('bytes', 'number', 'Bytes transferred'),
  stored('forward_to', 'string', 'Forwarding address of an inbox rule', true),
  stored('external', 'boolean', 'Forwarding address is outside cedarlinehealth.example'),
  stored('verdict', 'string', 'Mail verdict: clean, phish or spam', true),
  stored('sender', 'string', 'Mail sender', true),
  stored('subject', 'string', 'Mail subject', true),
  stored('ticket', 'string', 'Change ticket on admin events', true),
  stored('duration_s', 'number', 'VPN session length in seconds'),
  stored('dept', 'string', 'Department of the acting user', true),
  stored('location', 'string', 'Home clinic of the acting user', true),
  stored('user_status', 'string', 'active or leaver', true),
  {
    name: 'hour',
    type: 'number',
    description: 'Hour of day, US Eastern (0 to 23)',
    derived: true,
    get: (e) => localParts(e.ts).hour,
  },
  {
    name: 'weekday',
    type: 'string',
    description: 'Day of week, US Eastern (mon to sun)',
    derived: true,
    get: (e) => localParts(e.ts).weekday,
  },
  {
    name: 'weekend',
    type: 'boolean',
    description: 'Saturday or Sunday, US Eastern',
    derived: true,
    get: (e) => isWeekend(e.ts),
  },
  {
    name: 'offhours',
    type: 'boolean',
    description: 'Before 07:00, from 20:00, or at the weekend (US Eastern)',
    derived: true,
    get: (e) => isOffHours(e.ts),
  },
  {
    name: 'date',
    type: 'string',
    description: 'Calendar date, US Eastern (YYYY-MM-DD)',
    derived: true,
    get: (e) => isoDate(e.ts),
  },
];

const BY_NAME = new Map(FIELDS.map((f) => [f.name, f]));

export function field(name: string): FieldDef | undefined {
  return BY_NAME.get(name.toLowerCase());
}

export const TEXT_FIELDS = FIELDS.filter((f) => f.text);

/** Levenshtein distance, capped for speed (returns cap + 1 once exceeded). */
export function editDistance(a: string, b: string, cap = 3): number {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const v = Math.min((prev[j] ?? 0) + 1, (cur[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
      cur.push(v);
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > cap) return cap + 1;
    prev = cur;
  }
  return prev[b.length] ?? cap + 1;
}

/** Closest known field name to a typo, if one is close enough to be a useful hint. */
export function suggestField(name: string): string | undefined {
  const lower = name.toLowerCase();
  let best: { name: string; d: number } | undefined;
  for (const f of FIELDS) {
    const d = f.name.startsWith(lower) && lower.length >= 2 ? 0.5 : editDistance(lower, f.name, 2);
    if (d <= 2 && (!best || d < best.d)) best = { name: f.name, d };
  }
  return best?.name;
}
