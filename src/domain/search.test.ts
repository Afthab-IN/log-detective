import { describe, expect, it } from 'vitest';
import { collect, lowerBound, pickBucket, search } from './search';
import { T0, U, events, min } from './testkit';
import { DAY, HOUR, MINUTE } from './time';

const evs = events(
  ...Array.from({ length: 30 }, (_, i) => ({
    ts: T0 + i * 10 * MINUTE,
    user: U(i % 3 === 0 ? 'a' : 'b'),
    result: i % 5 === 0 ? ('failure' as const) : ('success' as const),
    ip: i < 10 ? '192.0.2.11' : '198.51.100.4',
    country: 'US',
  })),
);
const all = { from: T0, to: T0 + 5 * HOUR, offset: 0, limit: 100 };

describe('search', () => {
  it('returns matching events newest first with a total', () => {
    const r = search(evs, { ...all, q: 'result:failure' });
    if (!r.ok) throw new Error(r.error.message);
    expect(r.total).toBe(6);
    expect(r.rows.map((e) => e.id)).toEqual([25, 20, 15, 10, 5, 0]);
  });

  it('pages with offset and limit while still counting everything', () => {
    const r = search(evs, { ...all, q: '', offset: 10, limit: 5 });
    if (!r.ok) throw new Error();
    expect(r.total).toBe(30);
    expect(r.rows.map((e) => e.id)).toEqual([19, 18, 17, 16, 15]);
  });

  it('applies the time range with an inclusive start and exclusive end', () => {
    const r = search(evs, { ...all, q: '', from: T0 + min(10), to: T0 + min(40) });
    if (!r.ok) throw new Error();
    expect(r.rows.map((e) => e.id)).toEqual([3, 2, 1]);
  });

  it('builds a histogram whose bars add up to the total', () => {
    const r = search(evs, { ...all, q: 'user:b@cedarlinehealth.example' });
    if (!r.ok) throw new Error();
    expect(r.histogram.bucketMs).toBe(5 * MINUTE);
    expect(r.histogram.counts).toHaveLength(60);
    expect(r.histogram.counts.reduce((a, b) => a + b, 0)).toBe(r.total);
    expect(r.histogram.counts[0]).toBe(0);
    expect(r.histogram.counts[2]).toBe(1);
  });

  it('counts the top values per facet field', () => {
    const r = search(evs, { ...all, q: '' });
    if (!r.ok) throw new Error();
    const ip = r.facets.find((f) => f.field === 'ip');
    expect(ip).toEqual({
      field: 'ip',
      distinct: 2,
      values: [
        { value: '198.51.100.4', count: 20 },
        { value: '192.0.2.11', count: 10 },
      ],
    });
    const result = r.facets.find((f) => f.field === 'result');
    expect(result?.values).toEqual([
      { value: 'success', count: 24 },
      { value: 'failure', count: 6 },
    ]);
  });

  it('returns the parse error instead of results for a bad query', () => {
    const r = search(evs, { ...all, q: 'usr:a' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message).toMatch(/Did you mean 'user'/);
  });

  it('rejects an empty or backwards time range', () => {
    expect(search(evs, { ...all, q: '', to: T0 }).ok).toBe(false);
  });

  it('collects matching events oldest first for export, up to a limit', () => {
    const out = collect(evs, 'result:failure', T0, T0 + DAY, 3);
    expect(Array.isArray(out) && out.map((e) => e.id)).toEqual([0, 5, 10]);
    expect(Array.isArray(collect(evs, '(', T0, T0 + DAY, 3))).toBe(false);
  });
});

describe('histogram buckets and binary search', () => {
  it('picks the smallest bucket that keeps the bar count down', () => {
    expect(pickBucket(5 * HOUR)).toBe(5 * MINUTE);
    expect(pickBucket(DAY)).toBe(15 * MINUTE);
    expect(pickBucket(14 * DAY)).toBe(3 * HOUR);
    expect(pickBucket(14 * DAY, 400)).toBe(HOUR);
    expect(pickBucket(1000 * DAY)).toBe(DAY);
  });

  it('finds the first event at or after a time', () => {
    expect(lowerBound(evs, T0 - 1)).toBe(0);
    expect(lowerBound(evs, T0)).toBe(0);
    expect(lowerBound(evs, T0 + 1)).toBe(1);
    expect(lowerBound(evs, T0 + 10 * MINUTE)).toBe(1);
    expect(lowerBound(evs, T0 + DAY)).toBe(30);
  });
});
