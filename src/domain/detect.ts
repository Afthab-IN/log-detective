/**
 * The detection engine: runs parsed rules over time-ordered events and produces hits, then merges hits
 * into alerts (deduplication). Pure functions, so the same code runs in the worker and in the tests.
 */
import { field as lookupField } from './fields';
import { judgeTravel } from './geo';
import { hashString } from './prng';
import { compile, type Predicate } from './query';
import { meetsThreshold, type Rule, type Threshold } from './rules';
import { formatDuration } from './time';
import type { LogEvent, Severity } from './types';

export type HitDetail =
  | { kind: 'single' }
  | { kind: 'threshold'; count: number; distinct?: number }
  | { kind: 'sequence'; count: number; distinct?: number; thenId: number; gapMs: number }
  | {
      kind: 'travel';
      fromId: number;
      toId: number;
      km: number;
      kmh: number;
      fromPlace: string;
      toPlace: string;
    };

export interface Hit {
  ruleId: string;
  /** Value of the rule's group_by field. */
  key: string;
  start: number;
  end: number;
  eventIds: number[];
  detail: HitDetail;
}

const keyOf = (groupBy: string) => {
  const def = lookupField(groupBy);
  if (!def) throw new Error(`Unknown group_by field ${groupBy}`);
  return (e: LogEvent): string | undefined => {
    const v = def.get(e);
    return v === undefined || v === '' ? undefined : String(v);
  };
};

function groupEvents(events: readonly LogEvent[], pred: Predicate, key: (e: LogEvent) => string | undefined) {
  const groups = new Map<string, LogEvent[]>();
  for (const e of events) {
    if (!pred(e)) continue;
    const k = key(e);
    if (k === undefined) continue;
    let g = groups.get(k);
    if (!g) groups.set(k, (g = []));
    g.push(e);
  }
  return groups;
}

function measure(
  t: Threshold,
  slice: readonly LogEvent[],
): { count: number; distinct?: number; value: number } {
  if (t.fn === 'count') return { count: slice.length, value: slice.length };
  const def = lookupField(t.field as string);
  const seen = new Set<string>();
  for (const e of slice) {
    const v = def?.get(e);
    if (v !== undefined && v !== '') seen.add(String(v));
  }
  return { count: slice.length, distinct: seen.size, value: seen.size };
}

/**
 * Sliding-window threshold over one group's events (already in time order). When the threshold is
 * crossed, the hit keeps every event up to `window` after the window's first event, then the scan
 * restarts after the hit so hits never overlap.
 */
export function thresholdHits(
  group: readonly LogEvent[],
  t: Threshold,
  window: number,
): { start: number; end: number; events: LogEvent[]; count: number; distinct?: number }[] {
  const out: { start: number; end: number; events: LogEvent[]; count: number; distinct?: number }[] = [];
  const def = t.fn === 'distinct' ? lookupField(t.field as string) : undefined;
  const counts = new Map<string, number>();
  const add = (e: LogEvent, delta: number) => {
    if (!def) return;
    const v = def.get(e);
    if (v === undefined || v === '') return;
    const k = String(v);
    const n = (counts.get(k) ?? 0) + delta;
    if (n <= 0) counts.delete(k);
    else counts.set(k, n);
  };
  let i = 0;
  let j = 0;
  while (j < group.length) {
    const ej = group[j] as LogEvent;
    add(ej, 1);
    while (ej.ts - (group[i] as LogEvent).ts > window) {
      add(group[i] as LogEvent, -1);
      i++;
    }
    const value = def ? counts.size : j - i + 1;
    if (meetsThreshold(t, value)) {
      const first = group[i] as LogEvent;
      let k = j + 1;
      if (t.op !== '=') {
        while (k < group.length && (group[k] as LogEvent).ts - first.ts <= window) k++;
      }
      const events = group.slice(i, k);
      const m = measure(t, events);
      out.push({
        start: first.ts,
        end: (events[events.length - 1] as LogEvent).ts,
        events,
        count: m.count,
        distinct: m.distinct,
      });
      counts.clear();
      i = k;
      j = k;
      continue;
    }
    j++;
  }
  return out;
}

const place = (e: LogEvent) => [e.city, e.country].filter(Boolean).join(', ') || (e.ip ?? 'unknown');

export function runRule(rule: Rule, events: readonly LogEvent[]): Hit[] {
  const key = keyOf(rule.groupBy);
  const groups = groupEvents(events, compile(rule.matchAst), key);
  const hits: Hit[] = [];

  if (rule.kind === 'single') {
    for (const [k, group] of groups) {
      for (const e of group) {
        hits.push({
          ruleId: rule.id,
          key: k,
          start: e.ts,
          end: e.ts,
          eventIds: [e.id],
          detail: { kind: 'single' },
        });
      }
    }
  } else if (rule.kind === 'threshold') {
    for (const [k, group] of groups) {
      for (const h of thresholdHits(group, rule.threshold as Threshold, rule.window)) {
        hits.push({
          ruleId: rule.id,
          key: k,
          start: h.start,
          end: h.end,
          eventIds: h.events.map((e) => e.id),
          detail: { kind: 'threshold', count: h.count, distinct: h.distinct },
        });
      }
    }
  } else if (rule.kind === 'sequence') {
    const thenGroups = groupEvents(events, compile(rule.thenAst as NonNullable<Rule['thenAst']>), key);
    const within = rule.within ?? 0;
    for (const [k, group] of groups) {
      const followers = thenGroups.get(k);
      if (!followers) continue;
      const steps = rule.threshold
        ? thresholdHits(group, rule.threshold, rule.window)
        : group.map((e) => ({ start: e.ts, end: e.ts, events: [e], count: 1, distinct: undefined }));
      const byThen = new Map<number, Hit>();
      for (const step of steps) {
        const ids = new Set(step.events.map((e) => e.id));
        const next = followers.find((f) => f.ts >= step.end && f.ts - step.end <= within && !ids.has(f.id));
        if (!next) continue;
        const existing = byThen.get(next.id);
        if (existing && existing.detail.kind === 'sequence') {
          const merged = new Set([...existing.eventIds, ...ids]);
          existing.eventIds = [...merged].sort((a, b) => a - b);
          existing.start = Math.min(existing.start, step.start);
          existing.detail = { ...existing.detail, count: existing.detail.count + step.count };
          continue;
        }
        const hit: Hit = {
          ruleId: rule.id,
          key: k,
          start: step.start,
          end: next.ts,
          eventIds: [...step.events.map((e) => e.id), next.id],
          detail: {
            kind: 'sequence',
            count: step.count,
            distinct: step.distinct,
            thenId: next.id,
            gapMs: next.ts - step.end,
          },
        };
        byThen.set(next.id, hit);
        hits.push(hit);
      }
    }
  } else {
    const maxSpeed = rule.maxSpeedKmh ?? 900;
    const minKm = rule.minDistanceKm ?? 500;
    for (const [k, group] of groups) {
      let prev: LogEvent | undefined;
      for (const e of group) {
        if (e.lat === undefined || e.lon === undefined) continue;
        if (prev && prev.lat !== undefined && prev.lon !== undefined) {
          const v = judgeTravel(
            { lat: prev.lat, lon: prev.lon, ts: prev.ts },
            { lat: e.lat, lon: e.lon, ts: e.ts },
            maxSpeed,
            minKm,
          );
          if (v.impossible) {
            hits.push({
              ruleId: rule.id,
              key: k,
              start: prev.ts,
              end: e.ts,
              eventIds: [prev.id, e.id],
              detail: {
                kind: 'travel',
                fromId: prev.id,
                toId: e.id,
                km: v.km,
                kmh: v.kmh,
                fromPlace: place(prev),
                toPlace: place(e),
              },
            });
          }
        }
        prev = e;
      }
    }
  }
  return hits.sort((a, b) => a.start - b.start || a.key.localeCompare(b.key));
}

export interface Alert {
  id: string;
  ruleId: string;
  title: string;
  severity: Severity;
  attack: string[];
  groupBy: string;
  key: string;
  first: number;
  last: number;
  /** Number of hits merged into this alert. */
  hits: number;
  eventIds: number[];
  summary: string;
  users: string[];
  ips: string[];
}

/** Crockford base 32: no I, L, O or U, so an ID read aloud over the phone cannot be misheard. */
const ID_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function alertId(ruleId: string, key: string, firstEventId: number): string {
  let h = hashString(`${ruleId}|${key}|${firstEventId}`);
  let out = '';
  for (let i = 0; i < 6; i++) {
    out = (ID_ALPHABET[h % 32] as string) + out;
    h = Math.floor(h / 32);
  }
  return `AL-${out}`;
}

function summarize(rule: Rule, hit: Hit): string {
  const d = hit.detail;
  const subject = `${rule.groupBy} ${hit.key}`;
  switch (d.kind) {
    case 'single':
      return `Matched for ${subject}`;
    case 'threshold':
      return `${d.count} matching events${d.distinct !== undefined ? ` across ${d.distinct} distinct ${rule.threshold?.field}` : ''} for ${subject} in ${formatDuration(hit.end - hit.start)}`;
    case 'sequence':
      return `${d.count} matching event${d.count === 1 ? '' : 's'}${d.distinct !== undefined ? ` (${d.distinct} distinct ${rule.threshold?.field})` : ''}, then the follow-up ${formatDuration(d.gapMs)} later, for ${subject}`;
    case 'travel':
      return `${d.fromPlace} to ${d.toPlace}: ${Math.round(d.km).toLocaleString('en-US')} km in ${formatDuration(hit.end - hit.start)}, about ${Number.isFinite(d.kmh) ? Math.round(d.kmh).toLocaleString('en-US') : 'infinite'} km/h`;
  }
}

const ORG_DOMAIN = '@cedarlinehealth.example';

/**
 * Merges hits into alerts. Hits for the same rule and group key whose start is within `suppress` of
 * the previous hit's end become one alert, so a three-day conference trip is one VPN alert, not three.
 */
export function buildAlerts(
  rule: Rule,
  hits: readonly Hit[],
  byId: (id: number) => LogEvent | undefined,
): Alert[] {
  const sorted = [...hits].sort((a, b) => a.key.localeCompare(b.key) || a.start - b.start);
  const alerts: Alert[] = [];
  let cur: { hits: Hit[]; key: string; last: number } | undefined;
  const flush = () => {
    if (!cur) return;
    const ids = [...new Set(cur.hits.flatMap((h) => h.eventIds))].sort((a, b) => a - b);
    const first = cur.hits[0] as Hit;
    const users = new Set<string>();
    const ips = new Set<string>();
    for (const id of ids) {
      const e = byId(id);
      if (!e) continue;
      users.add(e.user);
      if (e.target?.endsWith(ORG_DOMAIN)) users.add(e.target);
      if (e.ip) ips.add(e.ip);
    }
    const n = cur.hits.length;
    alerts.push({
      id: alertId(rule.id, cur.key, ids[0] ?? 0),
      ruleId: rule.id,
      title: rule.title,
      severity: rule.severity,
      attack: rule.attack,
      groupBy: rule.groupBy,
      key: cur.key,
      first: Math.min(...cur.hits.map((h) => h.start)),
      last: Math.max(...cur.hits.map((h) => h.end)),
      hits: n,
      eventIds: ids,
      summary: summarize(rule, first) + (n > 1 ? `. ${n} hits merged.` : '.'),
      users: [...users],
      ips: [...ips],
    });
    cur = undefined;
  };
  for (const h of sorted) {
    if (cur && cur.key === h.key && h.start - cur.last <= rule.suppress) {
      cur.hits.push(h);
      cur.last = Math.max(cur.last, h.end);
    } else {
      flush();
      cur = { hits: [h], key: h.key, last: h.end };
    }
  }
  flush();
  return alerts;
}

export interface RuleRun {
  ruleId: string;
  hits: number;
  alerts: number;
  ms: number;
}

export function runDetections(
  rules: readonly Rule[],
  events: readonly LogEvent[],
  now: () => number = () => Date.now(),
): { alerts: Alert[]; runs: RuleRun[] } {
  const byId = indexEvents(events);
  const alerts: Alert[] = [];
  const runs: RuleRun[] = [];
  for (const rule of rules) {
    const t0 = now();
    const hits = runRule(rule, events);
    const ruleAlerts = buildAlerts(rule, hits, byId);
    alerts.push(...ruleAlerts);
    runs.push({ ruleId: rule.id, hits: hits.length, alerts: ruleAlerts.length, ms: now() - t0 });
  }
  return { alerts: sortAlerts(alerts), runs };
}

export function indexEvents(events: readonly LogEvent[]): (id: number) => LogEvent | undefined {
  // Event ids are dense (0..n-1) when they come from the generator, so try the direct slot first.
  const map = new Map<number, LogEvent>();
  return (id) => {
    const direct = events[id];
    if (direct && direct.id === id) return direct;
    if (map.size === 0) for (const e of events) map.set(e.id, e);
    return map.get(id);
  };
}

const SEV_ORDER: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };

/** Most severe first, then most recent first. */
export function sortAlerts(alerts: Alert[]): Alert[] {
  return alerts.sort(
    (a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity] || b.last - a.last || a.id.localeCompare(b.id),
  );
}
