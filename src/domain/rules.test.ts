import { describe, expect, it } from 'vitest';
import { BUILTIN_RULES } from './builtinRules';
import {
  explainRule,
  meetsThreshold,
  parseRule,
  parseThreshold,
  ruleTemplate,
  thresholdLabel,
  thresholdWords,
} from './rules';
import { DAY, HOUR, MINUTE } from './time';

const BASE = `id: LD-100
title: Test rule
severity: high
attack: T1110.003
match: source:signin result:failure`;

const ok = (src: string) => {
  const r = parseRule(src);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r;
};
const errors = (src: string) => {
  const r = parseRule(src);
  if (r.ok) throw new Error('expected errors');
  return r.errors;
};

describe('rule DSL parser', () => {
  it('parses a single-event rule with defaults', () => {
    const { rule, warnings } = ok(BASE);
    expect(rule).toMatchObject({
      id: 'LD-100',
      title: 'Test rule',
      severity: 'high',
      attack: ['T1110.003'],
      kind: 'single',
      groupBy: 'user',
      window: 0,
      suppress: 24 * HOUR,
    });
    expect(warnings).toEqual([]);
  });

  it('parses a threshold rule', () => {
    const { rule } = ok(`${BASE}\ngroup_by: ip\nwindow: 30m\nthreshold: distinct(user) >= 10\nsuppress: 12h`);
    expect(rule.kind).toBe('threshold');
    expect(rule.groupBy).toBe('ip');
    expect(rule.window).toBe(30 * MINUTE);
    expect(rule.threshold).toEqual({ fn: 'distinct', field: 'user', op: '>=', value: 10 });
    expect(rule.suppress).toBe(12 * HOUR);
  });

  it('parses a sequence rule with and without a threshold step', () => {
    const a = ok(`${BASE}\nthen: source:signin result:success\nwithin: 2h`).rule;
    expect(a.kind).toBe('sequence');
    expect(a.threshold).toBeUndefined();
    expect(a.within).toBe(2 * HOUR);
    const b = ok(`${BASE}\nwindow: 30m\nthreshold: count >= 5\nthen: result:success\nwithin: 30m`).rule;
    expect(b.kind).toBe('sequence');
    expect(b.threshold?.value).toBe(5);
  });

  it('parses the impossible travel detector with its parameters and defaults', () => {
    const a = ok(`${BASE}\ndetect: impossible_travel\nmax_speed_kmh: 1000\nmin_distance_km: 300`).rule;
    expect(a).toMatchObject({ kind: 'travel', maxSpeedKmh: 1000, minDistanceKm: 300 });
    const b = ok(`${BASE}\ndetect: impossible_travel`).rule;
    expect(b).toMatchObject({ maxSpeedKmh: 900, minDistanceKm: 500 });
  });

  it('ignores comments and blank lines and joins indented continuation lines', () => {
    const { rule } = ok(
      `# a comment\n\n${BASE.replace('match: source:signin result:failure', 'match: source:signin\n  result:failure\n  not ip_class:vpn')}`,
    );
    expect(rule.match).toBe('source:signin result:failure not ip_class:vpn');
  });

  it('accepts several ATT&CK ids and warns about ids it cannot name', () => {
    const r = ok(BASE.replace('attack: T1110.003', 'attack: T1110.003, T1078, T9999'));
    expect(r.rule.attack).toEqual(['T1110.003', 'T1078', 'T9999']);
    expect(r.warnings).toEqual([{ line: 4, message: expect.stringContaining('T9999') }]);
  });

  it('warns when a rule has no ATT&CK technique', () => {
    const r = ok(BASE.replace('attack: T1110.003\n', ''));
    expect(r.warnings[0]?.message).toMatch(/No ATT&CK technique/);
  });

  it('reports each mistake with its line number', () => {
    expect(errors(BASE.replace('severity: high', 'severity: urgent'))).toEqual([
      { line: 3, message: expect.stringContaining('Severity is one of') },
    ]);
    expect(errors(BASE.replace('T1110.003', 'TA0006'))[0]).toMatchObject({
      line: 4,
      message: expect.stringContaining('not an ATT&CK technique id'),
    });
    expect(errors(`${BASE}\nwindow: soon\nthreshold: count >= 3`)[0]).toMatchObject({
      line: 6,
      message: expect.stringContaining('duration'),
    });
    expect(errors(BASE.replace('result:failure', 'reslt:failure'))[0]).toMatchObject({
      line: 5,
      message: "match: Unknown field 'reslt'. Did you mean 'result'?",
    });
    expect(errors(`${BASE}\ngroupby: ip`)[0]).toMatchObject({
      line: 6,
      message: "Unknown key 'groupby'. Did you mean 'group_by'?",
    });
    expect(errors(`${BASE}\ntitle: again`)[0]).toMatchObject({ line: 6, message: "'title' appears twice" });
    expect(errors(`${BASE}\nnot a key value line`)[0]).toMatchObject({
      line: 6,
      message: "Expected 'key: value'",
    });
    expect(errors(`  indented first\n${BASE}`)[0]).toMatchObject({ line: 1 });
  });

  it('requires id, title, severity and match', () => {
    const msgs = errors('attack: T1078').map((e) => e.message);
    expect(msgs).toEqual(
      expect.arrayContaining([
        "'id' is required",
        "'title' is required",
        "'severity' is required",
        "'match' is required",
      ]),
    );
    expect(errors(BASE.replace('id: LD-100', 'id: ld 100'))[0]?.message).toMatch(/capital letters/);
  });

  it('checks that keys come in the right combinations', () => {
    expect(errors(`${BASE}\nthreshold: count >= 5`)[0]?.message).toMatch(/needs a 'window'/);
    expect(errors(`${BASE}\nwindow: 5m`)[0]?.message).toMatch(/only applies with a 'threshold'/);
    expect(errors(`${BASE}\nthen: result:success`)[0]?.message).toMatch(/needs a 'within'/);
    expect(errors(`${BASE}\nwithin: 5m`)[0]?.message).toMatch(/only applies with a 'then'/);
    expect(errors(`${BASE}\nmax_speed_kmh: 900`)[0]?.message).toMatch(/only applies with 'detect/);
    expect(errors(`${BASE}\ndetect: teleport`)[0]?.message).toMatch(/only built-in detector/);
    expect(errors(`${BASE}\ndetect: impossible_travel\nmax_speed_kmh: fast`)[0]?.message).toMatch(
      /positive number/,
    );
    expect(
      errors(`${BASE}\ndetect: impossible_travel\nwindow: 5m\nthreshold: count >= 2`).some((e) =>
        /cannot be combined/.test(e.message),
      ),
    ).toBe(true);
    expect(errors(`${BASE}\ngroup_by: person`)[0]?.message).toMatch(/Unknown field 'person' in group_by/);
  });
});

describe('thresholds', () => {
  it('parses count and distinct forms', () => {
    expect(parseThreshold('count >= 20')).toEqual({ fn: 'count', op: '>=', value: 20 });
    expect(parseThreshold('count>5')).toEqual({ fn: 'count', op: '>', value: 5 });
    expect(parseThreshold('distinct( object ) = 3')).toEqual({
      fn: 'distinct',
      field: 'object',
      op: '=',
      value: 3,
    });
  });

  it('rejects bad thresholds', () => {
    expect(parseThreshold('count >= 0')).toMatch(/at least 1/);
    expect(parseThreshold('sum(bytes) > 5')).toMatch(/must look like/);
    expect(parseThreshold('distinct(colour) >= 2')).toMatch(/Unknown field/);
    expect(parseThreshold('count => 5')).toMatch(/must look like/);
  });

  it('compares at the boundary', () => {
    const t = { fn: 'count', op: '>=', value: 10 } as const;
    expect(meetsThreshold(t, 9)).toBe(false);
    expect(meetsThreshold(t, 10)).toBe(true);
    expect(meetsThreshold({ ...t, op: '>' }, 10)).toBe(false);
    expect(meetsThreshold({ ...t, op: '>' }, 11)).toBe(true);
    expect(meetsThreshold({ ...t, op: '=' }, 10)).toBe(true);
    expect(meetsThreshold({ ...t, op: '=' }, 11)).toBe(false);
    expect(thresholdLabel({ fn: 'distinct', field: 'user', op: '>=', value: 10 })).toBe(
      'distinct(user) >= 10',
    );
    expect(thresholdWords({ fn: 'count', op: '>=', value: 5 })).toBe('5 or more matching events');
    expect(thresholdWords({ fn: 'count', op: '>', value: 5 })).toBe('more than 5 matching events');
    expect(thresholdWords({ fn: 'distinct', field: 'object', op: '=', value: 3 })).toBe(
      'exactly 3 different object values',
    );
  });
});

describe('built-in rules', () => {
  it('all parse without errors or warnings and have unique ids', () => {
    const ids = BUILTIN_RULES.map((src) => {
      const r = ok(src);
      expect(r.warnings).toEqual([]);
      return r.rule.id;
    });
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(12);
  });

  it('cover every rule kind and get a plain-English explanation', () => {
    const rules = BUILTIN_RULES.map((s) => ok(s).rule);
    expect(new Set(rules.map((r) => r.kind))).toEqual(new Set(['single', 'threshold', 'sequence', 'travel']));
    for (const r of rules) expect(explainRule(r).length).toBeGreaterThan(20);
    expect(explainRule(rules[0]!)).toBe(
      'Fires when 10 or more different user values turn up within 30m for the same ip.',
    );
    expect(rules.find((r) => r.id === 'LD-011')?.suppress).toBe(3 * DAY);
  });

  it('the new-rule template parses', () => {
    expect(ok(ruleTemplate('LD-013')).rule.id).toBe('LD-013');
  });
});
