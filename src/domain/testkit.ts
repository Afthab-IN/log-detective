/** Helpers for the unit tests: tiny event factories and rule loaders. */
import { BUILTIN_RULES } from './builtinRules';
import { parseRule, type Rule } from './rules';
import { MINUTE, fromLocal } from './time';
import type { LogEvent } from './types';

/** Wednesday 16 December 2026, 10:00 US Eastern. */
export const T0 = fromLocal(2026, 12, 16, 10, 0);

export const min = (n: number) => n * MINUTE;

export type EventSpec = Partial<LogEvent> & { ts: number };

/** Builds time-ordered events with dense ids, the way the generator does. */
export function events(...specs: EventSpec[]): LogEvent[] {
  return [...specs]
    .sort((a, b) => a.ts - b.ts)
    .map((s, id) => ({
      source: 'signin',
      action: 'signin',
      user: 'someone@cedarlinehealth.example',
      result: 'success',
      ...s,
      id,
    }));
}

export function rule(source: string): Rule {
  const r = parseRule(source);
  if (!r.ok) throw new Error(r.errors.map((e) => `${e.line}: ${e.message}`).join('\n'));
  return r.rule;
}

export function builtin(id: string): Rule {
  const src = BUILTIN_RULES.find((s) => s.startsWith(`id: ${id}\n`));
  if (!src) throw new Error(`no built-in rule ${id}`);
  return rule(src);
}

export const U = (local: string) => `${local}@cedarlinehealth.example`;
