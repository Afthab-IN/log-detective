import { describe, expect, it } from 'vitest';
import {
  alertId,
  buildAlerts,
  indexEvents,
  runDetections,
  runRule,
  sortAlerts,
  thresholdHits,
  type Alert,
  type Hit,
} from './detect';
import { PLACES } from './network';
import { T0, U, events, min, rule } from './testkit';
import { HOUR } from './time';

const HEAD = `id: LD-900\ntitle: Test\nseverity: high\nattack: T1078\n`;

describe('threshold windows', () => {
  const count5 = { fn: 'count', op: '>=', value: 5 } as const;

  it('fires when the count is reached inside the window, including at exactly the window length', () => {
    const evs = events(...[0, 1, 2, 3, 10].map((m) => ({ ts: T0 + min(m) })));
    const hits = thresholdHits(evs, count5, min(10));
    expect(hits).toHaveLength(1);
    expect(hits[0]?.count).toBe(5);
  });

  it('does not fire when the same events are spread one millisecond too wide', () => {
    const evs = events(...[0, 1, 2, 3].map((m) => ({ ts: T0 + min(m) })), { ts: T0 + min(10) + 1 });
    expect(thresholdHits(evs, count5, min(10))).toHaveLength(0);
  });

  it('slides: old events fall out as new ones arrive', () => {
    // Four early, then five late: only the late burst qualifies.
    const evs = events(...[0, 1, 2, 3, 30, 31, 32, 33, 34].map((m) => ({ ts: T0 + min(m) })));
    const hits = thresholdHits(evs, count5, min(10));
    expect(hits).toHaveLength(1);
    expect(hits[0]?.start).toBe(T0 + min(30));
  });

  it('keeps the rest of the burst in the hit, then restarts after it', () => {
    const evs = events(...[0, 1, 2, 3, 4, 5, 6, 7, 30, 31, 32, 33, 34].map((m) => ({ ts: T0 + min(m) })));
    const hits = thresholdHits(evs, count5, min(10));
    expect(hits.map((h) => h.count)).toEqual([8, 5]);
    expect(hits.map((h) => h.events[0]?.id)).toEqual([0, 8]);
  });

  it('counts distinct values, not events', () => {
    const t = { fn: 'distinct', field: 'user', op: '>=', value: 3 } as const;
    const same = events(...[0, 1, 2, 3, 4].map((m) => ({ ts: T0 + min(m), user: U('a') })));
    expect(thresholdHits(same, t, min(30))).toHaveLength(0);
    const many = events(...['a', 'a', 'b', 'c'].map((u, i) => ({ ts: T0 + min(i), user: U(u) })));
    const hits = thresholdHits(many, t, min(30));
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ count: 4, distinct: 3 });
  });

  it('forgets distinct values that slid out of the window', () => {
    const t = { fn: 'distinct', field: 'user', op: '>=', value: 3 } as const;
    const evs = events(
      { ts: T0, user: U('a') },
      { ts: T0 + min(20), user: U('b') },
      { ts: T0 + min(31), user: U('c') },
    );
    expect(thresholdHits(evs, t, min(30))).toHaveLength(0);
  });

  it('honours > and =', () => {
    const evs = events(...[0, 1, 2, 3, 4].map((m) => ({ ts: T0 + min(m) })));
    expect(thresholdHits(evs, { fn: 'count', op: '>', value: 5 }, min(10))).toHaveLength(0);
    expect(thresholdHits(evs, { fn: 'count', op: '>', value: 4 }, min(10))).toHaveLength(1);
    const exact = thresholdHits(evs, { fn: 'count', op: '=', value: 2 }, min(10));
    expect(exact.map((h) => h.count)).toEqual([2, 2]);
  });
});

describe('rule kinds', () => {
  it('single: every matching event is a hit, grouped by the group_by field', () => {
    const r = rule(`${HEAD}match: source:admin action:role.assign\ngroup_by: target`);
    const evs = events(
      { ts: T0, source: 'admin', action: 'role.assign', target: U('x') },
      { ts: T0 + 1, source: 'admin', action: 'role.remove', target: U('x') },
      { ts: T0 + 2, source: 'admin', action: 'role.assign' }, // no target: cannot be grouped
    );
    const hits = runRule(r, evs);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ key: U('x'), eventIds: [0], detail: { kind: 'single' } });
  });

  it('threshold: groups are counted separately', () => {
    const r = rule(`${HEAD}match: result:failure\ngroup_by: user\nwindow: 10m\nthreshold: count >= 3`);
    const evs = events(
      ...[0, 1, 2].map((m) => ({ ts: T0 + min(m), user: U('a'), result: 'failure' as const })),
      ...[0, 1].map((m) => ({ ts: T0 + min(m), user: U('b'), result: 'failure' as const })),
      { ts: T0 + min(2), user: U('b'), result: 'success' },
    );
    const hits = runRule(r, evs);
    expect(hits.map((h) => h.key)).toEqual([U('a')]);
  });

  describe('sequence', () => {
    const r = rule(
      `${HEAD}match: action:mail.click verdict:phish\nthen: action:inbox_rule.create\nwithin: 1h`,
    );
    it('fires when the follow-up comes within the time', () => {
      const evs = events(
        { ts: T0, source: 'mail', action: 'mail.click', verdict: 'phish', user: U('t') },
        { ts: T0 + min(59), source: 'mail', action: 'inbox_rule.create', user: U('t') },
      );
      const hits = runRule(r, evs);
      expect(hits).toHaveLength(1);
      expect(hits[0]?.detail).toMatchObject({ kind: 'sequence', thenId: 1, gapMs: min(59) });
      expect(hits[0]?.eventIds).toEqual([0, 1]);
    });

    it('does not fire when the follow-up is too late, before the first step, or for someone else', () => {
      const late = events(
        { ts: T0, source: 'mail', action: 'mail.click', verdict: 'phish', user: U('t') },
        { ts: T0 + min(61), source: 'mail', action: 'inbox_rule.create', user: U('t') },
      );
      expect(runRule(r, late)).toHaveLength(0);
      const before = events(
        { ts: T0, source: 'mail', action: 'inbox_rule.create', user: U('t') },
        { ts: T0 + min(5), source: 'mail', action: 'mail.click', verdict: 'phish', user: U('t') },
      );
      expect(runRule(r, before)).toHaveLength(0);
      const other = events(
        { ts: T0, source: 'mail', action: 'mail.click', verdict: 'phish', user: U('t') },
        { ts: T0 + min(5), source: 'mail', action: 'inbox_rule.create', user: U('someone-else') },
      );
      expect(runRule(r, other)).toHaveLength(0);
    });

    it('merges several first steps that lead to the same follow-up', () => {
      const evs = events(
        { ts: T0, source: 'mail', action: 'mail.click', verdict: 'phish', user: U('t') },
        { ts: T0 + min(2), source: 'mail', action: 'mail.click', verdict: 'phish', user: U('t') },
        { ts: T0 + min(10), source: 'mail', action: 'inbox_rule.create', user: U('t') },
      );
      const hits = runRule(r, evs);
      expect(hits).toHaveLength(1);
      expect(hits[0]?.eventIds).toEqual([0, 1, 2]);
      expect(hits[0]?.start).toBe(T0);
    });

    it('never uses an event of the first step as its own follow-up', () => {
      const overlap = rule(`${HEAD}match: source:signin\nthen: source:signin\nwithin: 1h`);
      const evs = events({ ts: T0, user: U('a') });
      expect(runRule(overlap, evs)).toHaveLength(0);
    });

    it('requires the threshold step to complete first', () => {
      const t = rule(
        `${HEAD}match: mfa:push_denied\nwindow: 30m\nthreshold: count >= 3\nthen: mfa:push_approved\nwithin: 30m`,
      );
      const two = events(
        { ts: T0, mfa: 'push_denied', result: 'failure' },
        { ts: T0 + min(1), mfa: 'push_denied', result: 'failure' },
        { ts: T0 + min(2), mfa: 'push_approved' },
      );
      expect(runRule(t, two)).toHaveLength(0);
      const three = events(
        ...[0, 1, 2].map((m) => ({
          ts: T0 + min(m),
          mfa: 'push_denied' as const,
          result: 'failure' as const,
        })),
        { ts: T0 + min(3), mfa: 'push_approved' },
      );
      expect(runRule(t, three)[0]?.detail).toMatchObject({ kind: 'sequence', count: 3 });
    });
  });

  describe('impossible travel', () => {
    const r = rule(`${HEAD}match: result:success\ndetect: impossible_travel`);
    const at = (
      m: number,
      p: { lat: number; lon: number; city: string; country: string },
      user = U('m'),
    ) => ({
      ts: T0 + min(m),
      user,
      lat: p.lat,
      lon: p.lon,
      city: p.city,
      country: p.country,
    });

    it('fires for consecutive sign-ins that are too far apart for the time, with places in the detail', () => {
      const hits = runRule(r, events(at(0, PLACES.charlotte), at(39, PLACES.bucharest)));
      expect(hits).toHaveLength(1);
      expect(hits[0]?.detail).toMatchObject({
        kind: 'travel',
        fromPlace: 'Charlotte, US',
        toPlace: 'Bucharest, RO',
      });
    });

    it('compares only the same account and only consecutive events', () => {
      expect(
        runRule(r, events(at(0, PLACES.charlotte, U('a')), at(39, PLACES.bucharest, U('b')))),
      ).toHaveLength(0);
      // Charlotte, then Denver six hours later, then Denver again: a real trip.
      expect(
        runRule(r, events(at(0, PLACES.charlotte), at(360, PLACES.denver), at(400, PLACES.denver))),
      ).toHaveLength(0);
    });

    it('fires on the way back as well, so both legs are evidence', () => {
      const hits = runRule(
        r,
        events(at(0, PLACES.charlotte), at(39, PLACES.bucharest), at(70, PLACES.charlotte)),
      );
      expect(hits).toHaveLength(2);
    });

    it('skips events with no location', () => {
      const evs = events(
        at(0, PLACES.charlotte),
        { ts: T0 + min(5), user: U('m') },
        at(10, PLACES.charlotte),
      );
      expect(runRule(r, evs)).toHaveLength(0);
    });
  });
});

describe('alerts and deduplication', () => {
  const r = rule(`${HEAD}match: source:vpn country!=US\nsuppress: 24h`);
  const hit = (key: string, start: number, ids: number[]): Hit => ({
    ruleId: 'LD-900',
    key,
    start,
    end: start,
    eventIds: ids,
    detail: { kind: 'single' },
  });
  const byId = indexEvents(
    events(...Array.from({ length: 10 }, (_, i) => ({ ts: T0 + i, user: U('a'), ip: `203.0.113.${i}` }))),
  );

  it('merges hits for the same key within the suppression time', () => {
    const alerts = buildAlerts(
      r,
      [hit('a', T0, [1]), hit('a', T0 + 24 * HOUR, [2]), hit('a', T0 + 47 * HOUR, [3])],
      byId,
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ hits: 3, eventIds: [1, 2, 3], first: T0, last: T0 + 47 * HOUR });
    expect(alerts[0]?.summary).toMatch(/3 hits merged/);
  });

  it('starts a new alert after a gap longer than the suppression time', () => {
    const alerts = buildAlerts(r, [hit('a', T0, [1]), hit('a', T0 + 24 * HOUR + 1, [2])], byId);
    expect(alerts).toHaveLength(2);
  });

  it('keeps different keys apart even at the same moment', () => {
    const alerts = buildAlerts(r, [hit('a', T0, [1]), hit('b', T0, [2])], byId);
    expect(alerts.map((a) => a.key).sort()).toEqual(['a', 'b']);
  });

  it('de-duplicates event ids shared by merged hits and collects users and addresses', () => {
    const alerts = buildAlerts(r, [hit('a', T0, [1, 2]), hit('a', T0 + 1, [2, 3])], byId);
    expect(alerts[0]?.eventIds).toEqual([1, 2, 3]);
    expect(alerts[0]?.users).toEqual([U('a')]);
    expect(alerts[0]?.ips).toEqual(['203.0.113.1', '203.0.113.2', '203.0.113.3']);
  });

  it('gives stable ids that depend on rule, key and first event', () => {
    expect(alertId('LD-001', '203.0.113.77', 5)).toBe(alertId('LD-001', '203.0.113.77', 5));
    expect(alertId('LD-001', '203.0.113.77', 5)).toMatch(/^AL-[0-9A-HJKMNP-TV-Z]{6}$/);
    expect(alertId('LD-001', '203.0.113.77', 5)).not.toBe(alertId('LD-002', '203.0.113.77', 5));
    expect(alertId('LD-001', '203.0.113.77', 5)).not.toBe(alertId('LD-001', '203.0.113.77', 6));
  });

  it('adds targets inside the company to the alert users', () => {
    const evs = events(
      { ts: T0, source: 'admin', user: U('vendor'), target: U('new') },
      { ts: T0 + 1, source: 'admin', user: U('vendor'), target: 'group: HR' },
    );
    const alerts = buildAlerts(r, [hit('k', T0, [0, 1])], indexEvents(evs));
    expect(alerts[0]?.users.sort()).toEqual([U('new'), U('vendor')]);
  });

  it('sorts most severe first, then most recent', () => {
    const mk = (id: string, severity: Alert['severity'], last: number) => ({ id, severity, last }) as Alert;
    const sorted = sortAlerts([
      mk('a', 'low', 9),
      mk('b', 'critical', 1),
      mk('c', 'high', 5),
      mk('d', 'critical', 3),
    ]);
    expect(sorted.map((a) => a.id)).toEqual(['d', 'b', 'c', 'a']);
  });

  it('runs several rules and reports hits and alerts per rule', () => {
    const vpn = events(
      { ts: T0, source: 'vpn', country: 'CA', user: U('a') },
      { ts: T0 + HOUR, source: 'vpn', country: 'CA', user: U('a') },
      { ts: T0 + 2 * HOUR, source: 'vpn', country: 'US', user: U('a') },
    );
    const { alerts, runs } = runDetections([r], vpn, () => 0);
    expect(runs).toEqual([{ ruleId: 'LD-900', hits: 2, alerts: 1, ms: 0 }]);
    expect(alerts).toHaveLength(1);
  });

  it('looks events up by id whether or not ids are dense', () => {
    const sparse = [{ ...events({ ts: T0 })[0]!, id: 42 }];
    expect(indexEvents(sparse)(42)?.ts).toBe(T0);
    expect(indexEvents(sparse)(0)).toBeUndefined();
  });
});
