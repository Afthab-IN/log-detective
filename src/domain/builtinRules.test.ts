/**
 * Every shipped rule against a positive fixture (it must fire) and negative fixtures (near misses
 * that must stay quiet). Fixtures are small hand-built event lists, independent of the seed.
 */
import { describe, expect, it } from 'vitest';
import { runRule } from './detect';
import { PLACES } from './network';
import { T0, U, builtin, events, min, type EventSpec } from './testkit';
import { HOUR, fromLocal } from './time';
import type { LogEvent } from './types';

const fires = (id: string, evs: LogEvent[]) => runRule(builtin(id), evs);

const fail = (ts: number, user: string, ip = '203.0.113.77'): EventSpec => ({
  ts,
  user: U(user),
  ip,
  result: 'failure',
  reason: 'Invalid password',
});
const spray = (n: number, spacing = 30_000) =>
  Array.from({ length: n }, (_, i) => fail(T0 + i * spacing, `user${i}`));

describe('LD-001 password spray', () => {
  it('fires for one address failing against ten accounts in 30 minutes', () => {
    const hits = fires('LD-001', events(...spray(10)));
    expect(hits).toHaveLength(1);
    expect(hits[0]?.key).toBe('203.0.113.77');
  });

  it('stays quiet for nine accounts, for ten accounts over more than 30 minutes, and across addresses', () => {
    expect(fires('LD-001', events(...spray(9)))).toHaveLength(0);
    expect(fires('LD-001', events(...spray(10, 3.4 * 60_000)))).toHaveLength(0);
    expect(
      fires('LD-001', events(...spray(10).map((e, i) => ({ ...e, ip: `198.51.100.${i}` })))),
    ).toHaveLength(0);
  });

  it('ignores MFA denials, which are not password guesses', () => {
    expect(
      fires('LD-001', events(...spray(12).map((e) => ({ ...e, reason: 'MFA denied by user' })))),
    ).toHaveLength(0);
  });
});

describe('LD-002 success after a spray', () => {
  it('fires when the spraying address signs in successfully within two hours', () => {
    const hits = fires(
      'LD-002',
      events(...spray(10), { ts: T0 + HOUR, user: U('user3'), ip: '203.0.113.77', result: 'success' }),
    );
    expect(hits).toHaveLength(1);
  });

  it('stays quiet when the success is from another address or after two hours', () => {
    expect(
      fires('LD-002', events(...spray(10), { ts: T0 + HOUR, ip: '192.0.2.11', result: 'success' })),
    ).toHaveLength(0);
    expect(
      fires(
        'LD-002',
        events(...spray(10), { ts: T0 + 270_000 + 2 * HOUR + 1, ip: '203.0.113.77', result: 'success' }),
      ),
    ).toHaveLength(0);
  });
});

describe('LD-003 impossible travel', () => {
  const signIn = (
    m: number,
    place: (typeof PLACES)[keyof typeof PLACES],
    extra: Partial<LogEvent> = {},
  ): EventSpec => ({
    ts: T0 + min(m),
    user: U('mbell'),
    result: 'success',
    lat: place.lat,
    lon: place.lon,
    city: place.city,
    country: place.country,
    ip_class: 'office',
    ...extra,
  });

  it('fires for Charlotte then Bucharest 39 minutes later', () => {
    expect(
      fires(
        'LD-003',
        events(signIn(0, PLACES.charlotte), signIn(39, PLACES.bucharest, { ip_class: 'hosting' })),
      ),
    ).toHaveLength(1);
  });

  it('stays quiet for the corporate VPN egress, for a real flight and for failed sign-ins', () => {
    expect(
      fires('LD-003', events(signIn(0, PLACES.asheville), signIn(5, PLACES.ashburn, { ip_class: 'vpn' }))),
    ).toHaveLength(0);
    expect(
      fires('LD-003', events(signIn(0, PLACES.charlotte), signIn(374, PLACES.denver, { ip_class: 'hotel' }))),
    ).toHaveLength(0);
    expect(
      fires(
        'LD-003',
        events(signIn(0, PLACES.charlotte), signIn(39, PLACES.bucharest, { result: 'failure' })),
      ),
    ).toHaveLength(0);
  });

  it('would fire on the VPN egress without the exclusion, which is why the exclusion is there', () => {
    const r = builtin('LD-003');
    const loose = { ...r, matchAst: { type: 'cmp', field: 'result', op: 'eq', value: 'success' } as const };
    expect(
      runRule(loose, events(signIn(0, PLACES.asheville), signIn(5, PLACES.ashburn, { ip_class: 'vpn' }))),
    ).toHaveLength(1);
  });
});

describe('LD-004 MFA fatigue', () => {
  const push = (m: number, mfa: LogEvent['mfa'], result: LogEvent['result'] = 'failure'): EventSpec => ({
    ts: T0 + min(m),
    user: U('praman'),
    mfa,
    result,
  });

  it('fires for five denials or timeouts then an approval', () => {
    const evs = events(
      push(0, 'push_denied'),
      push(2, 'push_denied'),
      push(4, 'push_timeout'),
      push(6, 'push_denied'),
      push(8, 'push_denied'),
      push(10, 'push_approved', 'success'),
    );
    expect(fires('LD-004', evs)).toHaveLength(1);
  });

  it('stays quiet for four denials, for denials with no approval, and for an approval after 30 minutes', () => {
    const four = [0, 2, 4, 6].map((m) => push(m, 'push_denied'));
    expect(fires('LD-004', events(...four, push(8, 'push_approved', 'success')))).toHaveLength(0);
    const five = [0, 2, 4, 6, 8].map((m) => push(m, 'push_denied'));
    expect(fires('LD-004', events(...five))).toHaveLength(0);
    expect(fires('LD-004', events(...five, push(39, 'push_approved', 'success')))).toHaveLength(0);
  });

  it('stays quiet for the everyday one denial then approval', () => {
    expect(fires('LD-004', events(push(0, 'push_denied'), push(1, 'push_approved', 'success')))).toHaveLength(
      0,
    );
  });
});

describe('LD-005 external forwarding rule', () => {
  const rule = (external: boolean, forward_to?: string): EventSpec => ({
    ts: T0,
    source: 'mail',
    action: 'inbox_rule.create',
    user: U('t'),
    external,
    forward_to,
  });
  it('fires for a rule forwarding outside', () => {
    expect(fires('LD-005', events(rule(true, 'x@quickmail-relay.example')))).toHaveLength(1);
  });
  it('stays quiet for internal forwarding and for rules that only move mail', () => {
    expect(fires('LD-005', events(rule(false, 'benefits@cedarlinehealth.example')))).toHaveLength(0);
    expect(fires('LD-005', events(rule(false)))).toHaveLength(0);
  });
});

describe('LD-006 phish click then forwarding rule', () => {
  const click = (ts: number, verdict: LogEvent['verdict'] = 'phish'): EventSpec => ({
    ts,
    source: 'mail',
    action: 'mail.click',
    user: U('t'),
    verdict,
  });
  const fwd = (ts: number, forward_to?: string): EventSpec => ({
    ts,
    source: 'mail',
    action: 'inbox_rule.create',
    user: U('t'),
    forward_to,
    external: true,
  });
  it('fires for a phish click then a forwarding rule within a day', () => {
    expect(fires('LD-006', events(click(T0), fwd(T0 + 22 * 60_000, 'x@y.example')))).toHaveLength(1);
  });
  it('stays quiet for a clean click, a rule without forwarding, or a rule more than a day later', () => {
    expect(fires('LD-006', events(click(T0, 'clean'), fwd(T0 + 60_000, 'x@y.example')))).toHaveLength(0);
    expect(fires('LD-006', events(click(T0), fwd(T0 + 60_000)))).toHaveLength(0);
    expect(fires('LD-006', events(click(T0), fwd(T0 + 24 * HOUR + 1, 'x@y.example')))).toHaveLength(0);
  });
});

describe('LD-007 leaver bulk download', () => {
  const dl = (n: number, status: LogEvent['user_status'], spacing = 5000): EventSpec[] =>
    Array.from({ length: n }, (_, i) => ({
      ts: T0 + i * spacing,
      source: 'file',
      action: 'file.download',
      user: U('ghale'),
      user_status: status,
      object: `/f/${i}`,
    }));
  it('fires for fifty downloads in an hour by a leaver', () => {
    expect(fires('LD-007', events(...dl(50, 'leaver')))).toHaveLength(1);
  });
  it('stays quiet for 49, for an active employee, and for fifty spread over a day', () => {
    expect(fires('LD-007', events(...dl(49, 'leaver')))).toHaveLength(0);
    expect(fires('LD-007', events(...dl(50, 'active')))).toHaveLength(0);
    expect(fires('LD-007', events(...dl(50, 'leaver', 10 * 60_000)))).toHaveLength(0);
  });
});

describe('LD-008 repeated bad passwords', () => {
  const tries = (n: number, spacing: number) =>
    Array.from({ length: n }, (_, i) => fail(T0 + i * spacing, 'lfischer', '2001:db8:4c::9'));
  it('fires for ten bad passwords on one account in ten minutes', () => {
    expect(fires('LD-008', events(...tries(10, 30_000)))).toHaveLength(1);
  });
  it('stays quiet for nine, or ten over a longer time', () => {
    expect(fires('LD-008', events(...tries(9, 30_000)))).toHaveLength(0);
    expect(fires('LD-008', events(...tries(10, 70_000)))).toHaveLength(0);
  });
});

describe('LD-009 privileged role out of hours', () => {
  const grant = (ts: number, role: string): EventSpec => ({
    ts,
    source: 'admin',
    action: 'role.assign',
    user: U('admin'),
    target: U('x'),
    role,
  });
  it('fires for Global Administrator at 02:17 on a Sunday and Exchange Administrator at 20:35 on a weekday', () => {
    expect(
      fires('LD-009', events(grant(fromLocal(2026, 12, 20, 2, 17), 'Global Administrator'))),
    ).toHaveLength(1);
    expect(
      fires('LD-009', events(grant(fromLocal(2026, 12, 17, 20, 35), 'Exchange Administrator'))),
    ).toHaveLength(1);
  });
  it('stays quiet in business hours and for low-privilege roles out of hours', () => {
    expect(
      fires('LD-009', events(grant(fromLocal(2026, 12, 17, 10, 0), 'Global Administrator'))),
    ).toHaveLength(0);
    expect(fires('LD-009', events(grant(fromLocal(2026, 12, 20, 2, 17), 'Reports Reader')))).toHaveLength(0);
  });
});

describe('LD-010 new account made admin', () => {
  const create = (ts: number): EventSpec => ({
    ts,
    source: 'admin',
    action: 'user.create',
    user: U('admin'),
    target: U('svc'),
  });
  const grant = (ts: number, role: string, target = U('svc')): EventSpec => ({
    ts,
    source: 'admin',
    action: 'role.assign',
    user: U('admin'),
    target,
    role,
  });
  it('fires for creation then Global Administrator within an hour', () => {
    expect(fires('LD-010', events(create(T0), grant(T0 + min(4), 'Global Administrator')))).toHaveLength(1);
  });
  it('stays quiet for an ordinary role, for a grant after an hour, or for a different account', () => {
    expect(fires('LD-010', events(create(T0), grant(T0 + min(4), 'Reports Reader')))).toHaveLength(0);
    expect(fires('LD-010', events(create(T0), grant(T0 + HOUR + 1, 'Global Administrator')))).toHaveLength(0);
    expect(
      fires('LD-010', events(create(T0), grant(T0 + min(4), 'Global Administrator', U('other')))),
    ).toHaveLength(0);
  });
});

describe('LD-011 VPN from abroad', () => {
  it('fires for a VPN session from Canada and not from the US', () => {
    expect(
      fires('LD-011', events({ ts: T0, source: 'vpn', action: 'vpn.connect', country: 'CA', user: U('a') })),
    ).toHaveLength(1);
    expect(
      fires('LD-011', events({ ts: T0, source: 'vpn', action: 'vpn.connect', country: 'US', user: U('a') })),
    ).toHaveLength(0);
  });
});

describe('LD-012 bulk download by anyone', () => {
  const dl = (n: number, distinct: boolean): EventSpec[] =>
    Array.from({ length: n }, (_, i) => ({
      ts: T0 + i * 5000,
      source: 'file',
      action: 'file.download',
      user: U('jreyes'),
      object: distinct ? `/a/${i}` : '/a/same.zip',
    }));
  it('fires for 300 different files in an hour', () => {
    expect(fires('LD-012', events(...dl(300, true)))).toHaveLength(1);
  });
  it('stays quiet for 299 files, or the same file downloaded 300 times', () => {
    expect(fires('LD-012', events(...dl(299, true)))).toHaveLength(0);
    expect(fires('LD-012', events(...dl(300, false)))).toHaveLength(0);
  });
});
