/** Messages between the UI thread and the log engine worker. */
import type { Alert, RuleRun } from '../domain/detect';
import type { Profile } from '../domain/entity';
import type { RuleProblem } from '../domain/rules';
import type { SearchRequest, SearchResponse } from '../domain/search';
import type { LogEvent, Person, Story } from '../domain/types';

export interface InitResult {
  people: Person[];
  stories: Story[];
  start: number;
  end: number;
  count: number;
  bySource: Record<string, number>;
  ms: number;
}

export interface RuleInput {
  id: string;
  source: string;
}

export interface DetectResult {
  alerts: Alert[];
  runs: RuleRun[];
  /** Rules that failed to parse (stored rules are validated on save, so this should stay empty). */
  broken: { id: string; errors: RuleProblem[] }[];
  ms: number;
}

export interface TestRuleResult {
  ok: boolean;
  errors: RuleProblem[];
  hits: number;
  alerts: Alert[];
  ms: number;
}

export interface EntityResult {
  profile: Profile;
  /** Most recent events first, capped. */
  recent: LogEvent[];
  total: number;
}

export type Request =
  | { type: 'init' }
  | { type: 'detect'; rules: RuleInput[] }
  | { type: 'testRule'; source: string }
  | { type: 'search'; req: SearchRequest }
  | { type: 'export'; q: string; from: number; to: number; max: number }
  | { type: 'events'; ids: number[] }
  | { type: 'context'; users: string[]; ips: string[]; from: number; to: number; max: number }
  | { type: 'entity'; kind: 'user' | 'ip'; value: string; recent: number };

export interface ResponseMap {
  init: InitResult;
  detect: DetectResult;
  testRule: TestRuleResult;
  search: SearchResponse & { ms: number };
  export: { ok: true; rows: LogEvent[] } | { ok: false; error: string };
  events: LogEvent[];
  context: LogEvent[];
  entity: EntityResult;
}

export type Envelope = { id: number; request: Request };

export type Reply = { id: number; ok: true; data: unknown } | { id: number; ok: false; error: string };
