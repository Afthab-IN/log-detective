/**
 * Detection rule DSL. A rule is a short block of `key: value` lines in the spirit of Sigma, but small
 * enough to read in one go. Long values can continue on the next line if it is indented.
 *
 *   id: LD-001
 *   title: Password spray from one address
 *   severity: high
 *   attack: T1110.003
 *   match: source:signin result:failure reason:"Invalid password"
 *   group_by: ip
 *   window: 30m
 *   threshold: distinct(user) >= 10
 *
 * Four kinds of rule come out of the same keys:
 *   single     match only: every matching event is a hit
 *   threshold  match + window + threshold: count or distinct values per group inside a sliding window
 *   sequence   a single or threshold step, then a `then` event for the same group `within` a time
 *   travel     `detect: impossible_travel`: consecutive matching events too far apart for the time
 */
import { TECHNIQUE_ID, technique } from './attack';
import { field as lookupField } from './fields';
import { parseQuery, type QueryNode } from './query';
import { durationLabel, parseDuration, HOUR } from './time';
import { SEVERITIES, type Severity } from './types';

export type RuleKind = 'single' | 'threshold' | 'sequence' | 'travel';

export interface Threshold {
  fn: 'count' | 'distinct';
  field?: string;
  op: '>=' | '>' | '=';
  value: number;
}

export interface Rule {
  id: string;
  title: string;
  severity: Severity;
  attack: string[];
  description: string;
  kind: RuleKind;
  match: string;
  matchAst: QueryNode;
  groupBy: string;
  /** Sliding window for the threshold, in ms (0 when there is no threshold). */
  window: number;
  threshold?: Threshold;
  then?: string;
  thenAst?: QueryNode;
  within?: number;
  maxSpeedKmh?: number;
  minDistanceKm?: number;
  /** Hits for the same rule and group closer together than this merge into one alert. */
  suppress: number;
}

export interface RuleProblem {
  /** 1-based line number, or 0 when the problem is about the rule as a whole. */
  line: number;
  message: string;
}

export type RuleParseResult =
  | { ok: true; rule: Rule; warnings: RuleProblem[] }
  | { ok: false; errors: RuleProblem[]; warnings: RuleProblem[] };

export const RULE_KEYS = [
  'id',
  'title',
  'severity',
  'attack',
  'description',
  'match',
  'group_by',
  'window',
  'threshold',
  'then',
  'within',
  'detect',
  'max_speed_kmh',
  'min_distance_km',
  'suppress',
] as const;

type RuleKey = (typeof RULE_KEYS)[number];

const DEFAULT_SUPPRESS = 24 * HOUR;

export function parseThreshold(text: string): Threshold | string {
  const m = /^(count|distinct\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\))\s*(>=|>|=)\s*(\d+)$/.exec(text.trim());
  if (!m) return "Threshold must look like 'count >= 20' or 'distinct(user) >= 10'";
  const value = Number(m[4]);
  if (value < 1) return 'Threshold must be at least 1';
  if (m[2] !== undefined) {
    const def = lookupField(m[2]);
    if (!def) return `Unknown field '${m[2]}' in distinct()`;
    return { fn: 'distinct', field: def.name, op: m[3] as Threshold['op'], value };
  }
  return { fn: 'count', op: m[3] as Threshold['op'], value };
}

export function thresholdLabel(t: Threshold): string {
  return `${t.fn === 'count' ? 'count' : `distinct(${t.field})`} ${t.op} ${t.value}`;
}

export function meetsThreshold(t: Threshold, n: number): boolean {
  return t.op === '>=' ? n >= t.value : t.op === '>' ? n > t.value : n === t.value;
}

export function parseRule(source: string): RuleParseResult {
  const errors: RuleProblem[] = [];
  const warnings: RuleProblem[] = [];
  const values = new Map<RuleKey, { value: string; line: number }>();
  let last: RuleKey | undefined;

  source.split(/\r?\n/).forEach((raw, idx) => {
    const line = idx + 1;
    if (raw.trim() === '' || raw.trim().startsWith('#')) return;
    if (/^\s/.test(raw)) {
      if (!last) {
        errors.push({ line, message: 'Indented line does not continue any key' });
        return;
      }
      const prev = values.get(last);
      if (prev) prev.value = `${prev.value} ${raw.trim()}`;
      return;
    }
    const m = /^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/.exec(raw);
    if (!m) {
      errors.push({ line, message: "Expected 'key: value'" });
      last = undefined;
      return;
    }
    const key = (m[1] as string).toLowerCase();
    if (!(RULE_KEYS as readonly string[]).includes(key)) {
      const close = RULE_KEYS.find((k) => k.startsWith(key.slice(0, 3)));
      errors.push({ line, message: `Unknown key '${key}'${close ? `. Did you mean '${close}'?` : ''}` });
      last = undefined;
      return;
    }
    if (values.has(key as RuleKey)) {
      errors.push({ line, message: `'${key}' appears twice` });
      last = undefined;
      return;
    }
    values.set(key as RuleKey, { value: (m[2] as string).trim(), line });
    last = key as RuleKey;
  });

  const get = (k: RuleKey) => values.get(k);
  const need = (k: RuleKey) => {
    const v = get(k);
    if (!v || v.value === '') {
      errors.push({ line: v?.line ?? 0, message: `'${k}' is required` });
      return undefined;
    }
    return v;
  };

  const id = need('id');
  if (id && !/^[A-Z][A-Z0-9-]{1,19}$/.test(id.value)) {
    errors.push({ line: id.line, message: 'id uses capital letters, digits and dashes, e.g. LD-013' });
  }
  const title = need('title');
  const sevLine = need('severity');
  let severity: Severity = 'medium';
  if (sevLine) {
    const s = sevLine.value.toLowerCase();
    if ((SEVERITIES as readonly string[]).includes(s)) severity = s as Severity;
    else errors.push({ line: sevLine.line, message: `Severity is one of ${SEVERITIES.join(', ')}` });
  }

  const attack: string[] = [];
  const attackLine = get('attack');
  if (attackLine && attackLine.value) {
    for (const part of attackLine.value
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean)) {
      if (!TECHNIQUE_ID.test(part)) {
        errors.push({
          line: attackLine.line,
          message: `'${part}' is not an ATT&CK technique id (T1234 or T1234.001)`,
        });
      } else {
        attack.push(part);
        if (!technique(part)) {
          warnings.push({
            line: attackLine.line,
            message: `${part} is not in this app's technique list, so it shows without a name`,
          });
        }
      }
    }
  } else {
    warnings.push({
      line: attackLine?.line ?? 0,
      message: 'No ATT&CK technique: the rule will not show on the coverage map',
    });
  }

  const query = (k: 'match' | 'then', required: boolean): QueryNode | undefined => {
    const v = required ? need(k) : get(k);
    if (!v) return undefined;
    if (v.value === '') {
      errors.push({ line: v.line, message: `'${k}' needs a query` });
      return undefined;
    }
    const r = parseQuery(v.value);
    if (!r.ok) {
      errors.push({ line: v.line, message: `${k}: ${r.error.message}` });
      return undefined;
    }
    return r.ast;
  };
  const matchAst = query('match', true);
  const thenAst = query('then', false);

  const duration = (k: RuleKey): number | undefined => {
    const v = get(k);
    if (!v) return undefined;
    const ms = parseDuration(v.value);
    if (ms === null) {
      errors.push({ line: v.line, message: `${k} must be a duration such as 30m, 2h or 1d` });
      return undefined;
    }
    return ms;
  };
  const window = duration('window');
  const within = duration('within');
  const suppress = duration('suppress') ?? DEFAULT_SUPPRESS;

  let groupBy = 'user';
  const gb = get('group_by');
  if (gb) {
    const def = lookupField(gb.value);
    if (!def) errors.push({ line: gb.line, message: `Unknown field '${gb.value}' in group_by` });
    else groupBy = def.name;
  }

  let threshold: Threshold | undefined;
  const th = get('threshold');
  if (th) {
    const t = parseThreshold(th.value);
    if (typeof t === 'string') errors.push({ line: th.line, message: t });
    else threshold = t;
    if (!get('window'))
      errors.push({ line: th.line, message: "A threshold needs a 'window' (for example 30m)" });
  } else if (get('window')) {
    errors.push({ line: get('window')?.line ?? 0, message: "'window' only applies with a 'threshold'" });
  }

  if (get('then') && !get('within')) {
    errors.push({ line: get('then')?.line ?? 0, message: "'then' needs a 'within' time (for example 2h)" });
  }
  if (get('within') && !get('then')) {
    errors.push({ line: get('within')?.line ?? 0, message: "'within' only applies with a 'then' step" });
  }

  const detect = get('detect');
  let kind: RuleKind = threshold || th ? 'threshold' : 'single';
  if (get('then')) kind = 'sequence';
  let maxSpeedKmh: number | undefined;
  let minDistanceKm: number | undefined;
  if (detect) {
    if (detect.value !== 'impossible_travel') {
      errors.push({ line: detect.line, message: "The only built-in detector is 'impossible_travel'" });
    } else {
      kind = 'travel';
      if (th || get('then')) {
        errors.push({
          line: detect.line,
          message: 'impossible_travel cannot be combined with threshold or then',
        });
      }
    }
    const num = (k: 'max_speed_kmh' | 'min_distance_km', fallback: number) => {
      const v = get(k);
      if (!v) return fallback;
      const n = Number(v.value);
      if (!Number.isFinite(n) || n <= 0) {
        errors.push({ line: v.line, message: `${k} must be a positive number` });
        return fallback;
      }
      return n;
    };
    maxSpeedKmh = num('max_speed_kmh', 900);
    minDistanceKm = num('min_distance_km', 500);
  } else {
    for (const k of ['max_speed_kmh', 'min_distance_km'] as const) {
      const v = get(k);
      if (v) errors.push({ line: v.line, message: `'${k}' only applies with 'detect: impossible_travel'` });
    }
  }

  if (errors.length > 0 || !id || !title || !matchAst) {
    if (errors.length === 0) errors.push({ line: 0, message: 'Rule is incomplete' });
    return { ok: false, errors: errors.sort((a, b) => a.line - b.line), warnings };
  }

  const rule: Rule = {
    id: id.value,
    title: title.value,
    severity,
    attack,
    description: get('description')?.value ?? '',
    kind,
    match: get('match')?.value ?? '',
    matchAst,
    groupBy,
    window: window ?? 0,
    threshold,
    then: get('then')?.value,
    thenAst,
    within,
    maxSpeedKmh,
    minDistanceKm,
    suppress,
  };
  return { ok: true, rule, warnings };
}

/** One-line plain-English description of what a rule looks for. */
/** The threshold in words: "10 or more different user values", "more than 5 matching events". */
export function thresholdWords(t: Threshold): string {
  const n =
    t.op === '>=' ? `${t.value} or more` : t.op === '>' ? `more than ${t.value}` : `exactly ${t.value}`;
  return t.fn === 'count' ? `${n} matching events` : `${n} different ${t.field} values`;
}

/** One plain sentence saying when the rule fires, for the editor and the case file. */
export function explainRule(rule: Rule): string {
  const same = `for the same ${rule.groupBy}`;
  switch (rule.kind) {
    case 'single':
      return `Fires on every matching event. Hits ${same} are merged into one alert.`;
    case 'threshold':
      return `Fires when ${thresholdWords(rule.threshold as Threshold)} turn up within ${durationLabel(rule.window)} ${same}.`;
    case 'sequence':
      return `Fires when ${rule.threshold ? `${thresholdWords(rule.threshold)} within ${durationLabel(rule.window)} are` : 'a matching event is'} followed by a 'then' event ${same} within ${durationLabel(rule.within ?? 0)}.`;
    case 'travel':
      return `Compares each matching event with the one before it ${same}. Fires when two places at least ${rule.minDistanceKm} km apart would need more than ${rule.maxSpeedKmh} km/h.`;
  }
}

/** Blank template for the "New rule" editor. */
export function ruleTemplate(id: string): string {
  return [
    `id: ${id}`,
    'title: Describe what this catches',
    'severity: medium',
    'attack: T1078',
    'description: Why this matters and what to check first.',
    'match: source:signin result:failure',
    'group_by: user',
    'window: 15m',
    'threshold: count >= 8',
    '',
  ].join('\n');
}
