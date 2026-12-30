/// <reference lib="webworker" />
/**
 * The log engine. Generates the seeded logs once, keeps them in memory, and answers searches,
 * detections and entity look-ups off the main thread so the interface never stalls.
 */
import { buildAlerts, indexEvents, runRule, sortAlerts, type Alert, type RuleRun } from '../domain/detect';
import { eventsForIp, eventsForUser, profile } from '../domain/entity';
import { DAYS, generateDataset } from '../domain/generate';
import { parseRule, type Rule } from '../domain/rules';
import { collect, lowerBound, search } from '../domain/search';
import type { Dataset, LogEvent } from '../domain/types';
import type { DetectResult, Envelope, Reply, Request, ResponseMap } from './protocol';

declare const self: DedicatedWorkerGlobalScope;

let data: Dataset | undefined;
let byId: ((id: number) => LogEvent | undefined) | undefined;

function dataset(): Dataset {
  if (!data) {
    data = generateDataset();
    byId = indexEvents(data.events);
  }
  return data;
}

function detect(rules: Rule[], events: readonly LogEvent[]): { alerts: Alert[]; runs: RuleRun[] } {
  const lookup = byId ?? indexEvents(events);
  const alerts: Alert[] = [];
  const runs: RuleRun[] = [];
  for (const rule of rules) {
    const t0 = performance.now();
    const hits = runRule(rule, events);
    const found = buildAlerts(rule, hits, lookup);
    alerts.push(...found);
    runs.push({ ruleId: rule.id, hits: hits.length, alerts: found.length, ms: performance.now() - t0 });
  }
  return { alerts: sortAlerts(alerts), runs };
}

function handle(req: Request): ResponseMap[Request['type']] {
  const ds = dataset();
  const t0 = performance.now();
  switch (req.type) {
    case 'init': {
      const bySource: Record<string, number> = {};
      for (const e of ds.events) bySource[e.source] = (bySource[e.source] ?? 0) + 1;
      return {
        people: ds.people,
        stories: ds.stories,
        start: ds.start,
        end: ds.end,
        count: ds.events.length,
        bySource,
        ms: 0,
      };
    }
    case 'detect': {
      const rules: Rule[] = [];
      const broken: DetectResult['broken'] = [];
      for (const r of req.rules) {
        const parsed = parseRule(r.source);
        if (parsed.ok) rules.push(parsed.rule);
        else broken.push({ id: r.id, errors: parsed.errors });
      }
      const out = detect(rules, ds.events);
      return { ...out, broken, ms: performance.now() - t0 };
    }
    case 'testRule': {
      const parsed = parseRule(req.source);
      if (!parsed.ok) return { ok: false, errors: parsed.errors, hits: 0, alerts: [], ms: 0 };
      const out = detect([parsed.rule], ds.events);
      return {
        ok: true,
        errors: [],
        hits: out.runs[0]?.hits ?? 0,
        alerts: out.alerts,
        ms: performance.now() - t0,
      };
    }
    case 'search':
      return { ...search(ds.events, req.req), ms: performance.now() - t0 };
    case 'export': {
      const rows = collect(ds.events, req.q, req.from, req.to, req.max);
      return Array.isArray(rows) ? { ok: true, rows } : { ok: false, error: rows.message };
    }
    case 'events':
      return req.ids.map((id) => byId?.(id)).filter((e): e is LogEvent => e !== undefined);
    case 'context': {
      const users = new Set(req.users);
      const ips = new Set(req.ips);
      const out: LogEvent[] = [];
      for (let i = lowerBound(ds.events, req.from); i < ds.events.length; i++) {
        const e = ds.events[i] as LogEvent;
        if (e.ts >= req.to) break;
        if (
          users.has(e.user) ||
          (e.target !== undefined && users.has(e.target)) ||
          (e.ip !== undefined && ips.has(e.ip))
        ) {
          out.push(e);
          if (out.length >= req.max) break;
        }
      }
      return out;
    }
    case 'entity': {
      const events =
        req.kind === 'user' ? eventsForUser(ds.events, req.value) : eventsForIp(ds.events, req.value);
      return {
        profile: profile(events, ds.start, DAYS),
        recent: events.slice(-req.recent).reverse(),
        total: events.length,
      };
    }
  }
}

self.onmessage = (msg: MessageEvent<Envelope>) => {
  const { id, request } = msg.data;
  let reply: Reply;
  try {
    reply = { id, ok: true, data: handle(request) };
  } catch (e) {
    reply = { id, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  self.postMessage(reply);
};
