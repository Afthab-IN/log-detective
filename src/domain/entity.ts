/** Entity profiles: everything the logs say about one account or one IP address. */
import type { IpClass, LogEvent } from './types';
import { DAY } from './time';
import { isOffHours } from './time';

export interface IpUse {
  ip: string;
  city?: string;
  country?: string;
  isp?: string;
  ip_class?: IpClass;
  count: number;
  failures: number;
  first: number;
  last: number;
}

export interface AccountUse {
  user: string;
  count: number;
  failures: number;
  successes: number;
  first: number;
  last: number;
}

export interface Profile {
  total: number;
  first?: number;
  last?: number;
  bySource: Record<string, number>;
  failures: number;
  offHours: number;
  /** Events per day across the case window. */
  daily: number[];
  ips: IpUse[];
  accounts: AccountUse[];
  countries: { country: string; count: number }[];
  devices: { device: string; count: number }[];
  apps: { app: string; count: number }[];
}

const top = <K extends string>(m: Map<string, number>, key: K) =>
  [...m.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([v, count]) => ({ [key]: v, count }) as { [P in K]: string } & { count: number });

export function profile(events: readonly LogEvent[], start: number, days: number): Profile {
  const bySource: Record<string, number> = {};
  const daily = new Array<number>(days).fill(0);
  const ips = new Map<string, IpUse>();
  const accounts = new Map<string, AccountUse>();
  const countries = new Map<string, number>();
  const devices = new Map<string, number>();
  const apps = new Map<string, number>();
  let failures = 0;
  let offHours = 0;
  let first: number | undefined;
  let last: number | undefined;
  for (const e of events) {
    bySource[e.source] = (bySource[e.source] ?? 0) + 1;
    const d = Math.floor((e.ts - start) / DAY);
    if (d >= 0 && d < days) daily[d] = (daily[d] ?? 0) + 1;
    const failed = e.result === 'failure';
    if (failed) failures++;
    if (isOffHours(e.ts)) offHours++;
    first = first === undefined ? e.ts : Math.min(first, e.ts);
    last = last === undefined ? e.ts : Math.max(last, e.ts);
    if (e.ip) {
      const u = ips.get(e.ip) ?? {
        ip: e.ip,
        city: e.city,
        country: e.country,
        isp: e.isp,
        ip_class: e.ip_class,
        count: 0,
        failures: 0,
        first: e.ts,
        last: e.ts,
      };
      u.count++;
      if (failed) u.failures++;
      u.first = Math.min(u.first, e.ts);
      u.last = Math.max(u.last, e.ts);
      ips.set(e.ip, u);
    }
    const a = accounts.get(e.user) ?? {
      user: e.user,
      count: 0,
      failures: 0,
      successes: 0,
      first: e.ts,
      last: e.ts,
    };
    a.count++;
    if (failed) a.failures++;
    if (e.source === 'signin' && e.result === 'success') a.successes++;
    a.first = Math.min(a.first, e.ts);
    a.last = Math.max(a.last, e.ts);
    accounts.set(e.user, a);
    if (e.country) countries.set(e.country, (countries.get(e.country) ?? 0) + 1);
    if (e.device) devices.set(e.device, (devices.get(e.device) ?? 0) + 1);
    if (e.app) apps.set(e.app, (apps.get(e.app) ?? 0) + 1);
  }
  return {
    total: events.length,
    first,
    last,
    bySource,
    failures,
    offHours,
    daily,
    ips: [...ips.values()].sort((a, b) => b.count - a.count || a.ip.localeCompare(b.ip)),
    accounts: [...accounts.values()].sort((a, b) => b.count - a.count || a.user.localeCompare(b.user)),
    countries: top(countries, 'country'),
    devices: top(devices, 'device'),
    apps: top(apps, 'app'),
  };
}

/** Events where the account acts, or is acted on (admin changes, inbox rules on its mailbox). */
export function eventsForUser(events: readonly LogEvent[], upn: string): LogEvent[] {
  const u = upn.toLowerCase();
  return events.filter((e) => e.user === u || e.target === u);
}

export function eventsForIp(events: readonly LogEvent[], ip: string): LogEvent[] {
  return events.filter((e) => e.ip === ip);
}
