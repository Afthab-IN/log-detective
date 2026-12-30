/** Query execution for the search page: time range, filter, newest-first paging, histogram and facets. */
import { field as lookupField } from './fields';
import { compile, parseQuery, type QueryError } from './query';
import { DAY, HOUR, MINUTE } from './time';
import type { LogEvent } from './types';

export interface SearchRequest {
  q: string;
  from: number;
  /** Exclusive. */
  to: number;
  offset: number;
  limit: number;
}

export interface Histogram {
  start: number;
  bucketMs: number;
  counts: number[];
}

export interface Facet {
  field: string;
  values: { value: string; count: number }[];
  /** Number of distinct values among the matching events. */
  distinct: number;
}

export type SearchResponse =
  | { ok: true; total: number; rows: LogEvent[]; histogram: Histogram; facets: Facet[] }
  | { ok: false; error: QueryError };

export const FACET_FIELDS = [
  'source',
  'action',
  'result',
  'user',
  'ip',
  'country',
  'ip_class',
  'app',
] as const;

const BUCKETS = [5 * MINUTE, 15 * MINUTE, 30 * MINUTE, HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY];

/** Smallest bucket that keeps the histogram at or under `maxBars` bars. */
export function pickBucket(rangeMs: number, maxBars = 120): number {
  for (const b of BUCKETS) if (rangeMs / b <= maxBars) return b;
  return BUCKETS[BUCKETS.length - 1] as number;
}

/** Index of the first event at or after `ts` in a time-sorted array. */
export function lowerBound(events: readonly LogEvent[], ts: number): number {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((events[mid] as LogEvent).ts < ts) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function search(events: readonly LogEvent[], req: SearchRequest, facetLimit = 6): SearchResponse {
  const parsed = parseQuery(req.q);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  if (req.to <= req.from) {
    return {
      ok: false,
      error: { message: 'The end of the time range must be after the start', start: 0, end: 0 },
    };
  }
  const pred = compile(parsed.ast);
  const bucketMs = pickBucket(req.to - req.from);
  const counts = new Array<number>(Math.ceil((req.to - req.from) / bucketMs)).fill(0);
  const facetCounts = new Map<string, Map<string, number>>(FACET_FIELDS.map((f) => [f, new Map()]));
  const facetDefs = FACET_FIELDS.map((f) => [f, lookupField(f)] as const);
  const rows: LogEvent[] = [];
  let total = 0;
  const lo = lowerBound(events, req.from);
  const hi = lowerBound(events, req.to);
  // Newest first.
  for (let i = hi - 1; i >= lo; i--) {
    const e = events[i] as LogEvent;
    if (!pred(e)) continue;
    if (total >= req.offset && rows.length < req.limit) rows.push(e);
    total++;
    const b = Math.floor((e.ts - req.from) / bucketMs);
    counts[b] = (counts[b] ?? 0) + 1;
    for (const [name, def] of facetDefs) {
      const v = def?.get(e);
      if (v === undefined || v === '') continue;
      const m = facetCounts.get(name) as Map<string, number>;
      const k = String(v);
      m.set(k, (m.get(k) ?? 0) + 1);
    }
  }
  const facets: Facet[] = FACET_FIELDS.map((f) => {
    const m = facetCounts.get(f) as Map<string, number>;
    const values = [...m.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, facetLimit)
      .map(([value, count]) => ({ value, count }));
    return { field: f, values, distinct: m.size };
  });
  return { ok: true, total, rows, histogram: { start: req.from, bucketMs, counts }, facets };
}

/** All matching events (oldest first) up to `max`, for exports. */
export function collect(
  events: readonly LogEvent[],
  q: string,
  from: number,
  to: number,
  max: number,
): LogEvent[] | QueryError {
  const parsed = parseQuery(q);
  if (!parsed.ok) return parsed.error;
  const pred = compile(parsed.ast);
  const out: LogEvent[] = [];
  for (let i = lowerBound(events, from); i < events.length; i++) {
    const e = events[i] as LogEvent;
    if (e.ts >= to) break;
    if (pred(e)) {
      out.push(e);
      if (out.length >= max) break;
    }
  }
  return out;
}
