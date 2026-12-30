/** The seeded dataset: size, determinism, sanity, and that every planted story is caught. */
import { describe, expect, it } from 'vitest';
import { technique } from './attack';
import { BUILTIN_RULES } from './builtinRules';
import { runDetections } from './detect';
import { DAYS, WINDOW_END, WINDOW_START, generateDataset } from './generate';
import { buildDirectory } from './people';
import { parseRule, type Rule } from './rules';
import { localParts } from './time';

const ds = generateDataset();
const rules = BUILTIN_RULES.map((s) => {
  const r = parseRule(s);
  if (!r.ok) throw new Error('bad rule');
  return r.rule;
}) as Rule[];
const { alerts } = runDetections(rules, ds.events);
const byRule = (id: string) => alerts.filter((a) => a.ruleId === id);

describe('the directory', () => {
  const staff = buildDirectory();
  it('has 162 staff with unique accounts and the department sizes from the brief', () => {
    expect(staff).toHaveLength(162);
    expect(new Set(staff.map((s) => s.upn)).size).toBe(162);
    const count = (d: string) => staff.filter((s) => s.dept === d).length;
    expect([count('Clinical'), count('Front Desk'), count('Billing & Revenue Cycle'), count('IT')]).toEqual([
      84, 27, 20, 3,
    ]);
    expect(staff.filter((s) => s.title === 'Physician')).toHaveLength(18);
    expect(staff.filter((s) => s.location === 'Remote')).toHaveLength(12);
  });

  it('gives each clinic three front desk staff and exactly one leaver', () => {
    const fd = staff.filter((s) => s.dept === 'Front Desk');
    expect(new Set(fd.map((s) => s.location)).size).toBe(9);
    expect(staff.filter((s) => s.status === 'leaver').map((s) => s.upn)).toEqual([
      'ghale@cedarlinehealth.example',
    ]);
  });

  it('is the same on every build', () => {
    expect(buildDirectory().map((s) => s.upn)).toEqual(staff.map((s) => s.upn));
  });
});

describe('the generated logs', () => {
  it('hold about 20,000 events across all five sources over 14 days', () => {
    expect(ds.events.length).toBeGreaterThan(19_000);
    expect(ds.events.length).toBeLessThan(21_000);
    expect(new Set(ds.events.map((e) => e.source))).toEqual(
      new Set(['signin', 'admin', 'file', 'vpn', 'mail']),
    );
    expect(DAYS).toBe(14);
  });

  it('are sorted by time with dense ids, all inside the case window', () => {
    ds.events.forEach((e, i) => {
      expect(e.id).toBe(i);
      if (i > 0) expect(e.ts).toBeGreaterThanOrEqual(ds.events[i - 1]!.ts);
      expect(e.ts).toBeGreaterThanOrEqual(WINDOW_START);
      expect(e.ts).toBeLessThan(WINDOW_END);
    });
  });

  it('are identical for the same seed and different for another', () => {
    const again = generateDataset();
    expect(again.events.length).toBe(ds.events.length);
    expect(JSON.stringify(again.events.slice(0, 500))).toBe(JSON.stringify(ds.events.slice(0, 500)));
    expect(JSON.stringify(generateDataset(7).events.slice(0, 50))).not.toBe(
      JSON.stringify(ds.events.slice(0, 50)),
    );
  });

  it('use only documentation and private address ranges', () => {
    for (const e of ds.events) {
      if (!e.ip) continue;
      expect(e.ip).toMatch(/^(192\.0\.2\.|198\.51\.100\.|203\.0\.113\.|2001:db8:)/);
    }
  });

  it('enrich every staff event with department and status from the directory', () => {
    const known = new Set(ds.people.map((p) => p.upn));
    for (const e of ds.events) {
      expect(known.has(e.user)).toBe(true);
      expect(e.dept).toBeDefined();
    }
  });

  it('keep ordinary admin work inside business hours', () => {
    const planted = new Set(ds.stories.flatMap((s) => s.eventIds));
    const offHoursGrants = ds.events.filter(
      (e) =>
        e.action === 'role.assign' &&
        !planted.has(e.id) &&
        (localParts(e.ts).hour < 7 || localParts(e.ts).hour >= 20),
    );
    // Only the approved change on Thu 17 Dec (CHG-2291) happens out of hours.
    expect(offHoursGrants.map((e) => e.ticket)).toEqual(['CHG-2291']);
  });
});

describe('the planted stories', () => {
  it('are six, each with planted events and ATT&CK ids the app can name', () => {
    expect(ds.stories.map((s) => s.id)).toEqual([
      'spray',
      'travel',
      'fatigue',
      'phish',
      'leaver',
      'offhours',
    ]);
    for (const s of ds.stories) {
      expect(s.eventIds.length).toBeGreaterThan(0);
      for (const t of s.attack) expect(technique(t)).toBeDefined();
    }
  });

  it('are each caught by every rule the story names', () => {
    for (const s of ds.stories) {
      const planted = new Set(s.eventIds);
      for (const ruleId of s.ruleIds) {
        const caught = byRule(ruleId).some((a) => a.eventIds.some((id) => planted.has(id)));
        expect(caught, `${s.id} should be caught by ${ruleId}`).toBe(true);
      }
    }
  });

  it('match the README: which rules catch which story', () => {
    const matrix = Object.fromEntries(
      ds.stories.map((s) => {
        const planted = new Set(s.eventIds);
        const ids = [
          ...new Set(alerts.filter((a) => a.eventIds.some((id) => planted.has(id))).map((a) => a.ruleId)),
        ].sort();
        return [s.id, ids];
      }),
    );
    expect(matrix).toEqual({
      spray: ['LD-001', 'LD-002', 'LD-003'],
      travel: ['LD-003'],
      fatigue: ['LD-003', 'LD-004'],
      phish: ['LD-003', 'LD-005', 'LD-006'],
      leaver: ['LD-007', 'LD-012'],
      offhours: ['LD-009', 'LD-010'],
    });
  });

  it('spray: 46 accounts from one address, and Dana Whitfield falls', () => {
    const a = byRule('LD-002')[0];
    expect(a?.key).toBe('203.0.113.77');
    expect(a?.users).toContain('dwhitfield@cedarlinehealth.example');
    expect(a?.users).toHaveLength(46);
  });

  it('travel: Charlotte to Bucharest in about 40 minutes', () => {
    const a = byRule('LD-003').find((x) => x.key === 'mbell@cedarlinehealth.example');
    expect(a?.summary).toMatch(/^Charlotte, US to Bucharest, RO: 8,504 km in 40m/);
  });

  it('leaver: 612 files on the last afternoon', () => {
    expect(byRule('LD-007').map((a) => [a.key, a.eventIds.length])).toEqual([
      ['ghale@cedarlinehealth.example', 612],
    ]);
  });
});

describe('the look-alikes', () => {
  it('raise the expected benign alerts, so triage has real decisions to make', () => {
    const keys = (id: string) =>
      byRule(id)
        .map((a) => a.key)
        .sort();
    expect(keys('LD-008')).toEqual(['lfischer@cedarlinehealth.example']);
    expect(keys('LD-011')).toEqual(['anwosu@cedarlinehealth.example']);
    expect(keys('LD-012')).toEqual(['ghale@cedarlinehealth.example', 'jreyes@cedarlinehealth.example']);
    expect(keys('LD-005')).toEqual(['kmensah@cedarlinehealth.example', 'therrera@cedarlinehealth.example']);
    expect(keys('LD-009')).toEqual([
      'jreyes@cedarlinehealth.example',
      'svc-reporting@cedarlinehealth.example',
    ]);
  });

  it('do not fire for the real trip to Denver or the locum physician account', () => {
    expect(byRule('LD-003').some((a) => a.key === 'evasquez@cedarlinehealth.example')).toBe(false);
    expect(byRule('LD-010').map((a) => a.key)).toEqual(['svc-reporting@cedarlinehealth.example']);
  });

  it('merge the three conference evenings in Toronto into one VPN alert', () => {
    expect(byRule('LD-011')[0]?.hits).toBe(3);
  });

  it('produce 18 alerts in total from the shipped rules', () => {
    expect(alerts).toHaveLength(18);
  });
});
