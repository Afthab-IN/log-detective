import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { BUILTIN_RULES } from '../domain/builtinRules';
import type { Alert, RuleRun } from '../domain/detect';
import { parseRule, type Rule } from '../domain/rules';
import {
  INITIAL_TRIAGE,
  addNote,
  assign,
  transition,
  type TransitionInput,
  type TriageState,
} from '../domain/triage';
import type { Person } from '../domain/types';
import { engine } from '../lib/engine';
import type { InitResult } from '../worker/protocol';
import { db, type RuleRecord } from './db';
import { ANALYSTS, seededTriage } from './seedTriage';

export type LoadState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready' };

interface Settings {
  actingAs: string;
  startHereHidden: boolean;
  revealed: boolean;
}

interface StoreValue {
  load: LoadState;
  meta: InitResult | undefined;
  people: Map<string, Person>;
  nameOf: (upn: string) => string;
  rules: RuleRecord[];
  parsed: Map<string, Rule>;
  alerts: Alert[];
  runs: Map<string, RuleRun>;
  detectMs: number;
  detecting: boolean;
  triage: Record<string, TriageState>;
  settings: Settings;
  setSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  triageOf: (alertId: string) => TriageState;
  moveAlert: (alertId: string, input: Omit<TransitionInput, 'by' | 'at'>) => string | undefined;
  assignAlert: (alertId: string, assignee: string | undefined) => string | undefined;
  noteAlert: (alertId: string, note: string) => string | undefined;
  saveRule: (previousId: string | undefined, source: string) => Promise<string | undefined>;
  toggleRule: (id: string) => void;
  revertRule: (id: string) => void;
  deleteRule: (id: string) => void;
  resetDemo: () => Promise<void>;
}

const StoreContext = createContext<StoreValue | null>(null);

const DEFAULT_SETTINGS: Settings = { actingAs: ANALYSTS[0], startHereHidden: false, revealed: false };

function builtinRecords(): RuleRecord[] {
  return BUILTIN_RULES.map((source, order) => {
    const r = parseRule(source);
    if (!r.ok) throw new Error('A built-in rule does not parse');
    return { id: r.rule.id, source, enabled: true, builtin: true, order };
  });
}

export const builtinSource = (id: string) => BUILTIN_RULES.find((s) => s.startsWith(`id: ${id}\n`));

async function readSettings(): Promise<Settings> {
  const rows = await db.settings.toArray();
  const s = { ...DEFAULT_SETTINGS };
  for (const r of rows) {
    if (r.key === 'actingAs' && typeof r.value === 'string') s.actingAs = r.value;
    if (r.key === 'startHereHidden' && typeof r.value === 'boolean') s.startHereHidden = r.value;
    if (r.key === 'revealed' && typeof r.value === 'boolean') s.revealed = r.value;
  }
  return s;
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });
  const [meta, setMeta] = useState<InitResult>();
  const [rules, setRules] = useState<RuleRecord[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [runs, setRuns] = useState<Map<string, RuleRun>>(new Map());
  const [detectMs, setDetectMs] = useState(0);
  const [detecting, setDetecting] = useState(false);
  const [triage, setTriage] = useState<Record<string, TriageState>>({});
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const triageRef = useRef(triage);
  triageRef.current = triage;
  const detectSeq = useRef(0);

  const runDetection = useCallback(async (records: RuleRecord[]) => {
    const seq = ++detectSeq.current;
    setDetecting(true);
    const res = await engine.call({
      type: 'detect',
      rules: records.filter((r) => r.enabled).map((r) => ({ id: r.id, source: r.source })),
    });
    if (seq !== detectSeq.current) return res.alerts;
    setAlerts(res.alerts);
    setRuns(new Map(res.runs.map((r) => [r.ruleId, r])));
    setDetectMs(res.ms);
    setDetecting(false);
    return res.alerts;
  }, []);

  const boot = useCallback(async () => {
    setLoad({ status: 'loading' });
    try {
      const [init, stored, triageRows, s] = await Promise.all([
        engine.call({ type: 'init' }),
        db.rules.orderBy('order').toArray(),
        db.triage.toArray(),
        readSettings(),
      ]);
      let records = stored;
      if (records.length === 0) {
        records = builtinRecords();
        await db.rules.bulkPut(records);
      }
      setMeta(init);
      setRules(records);
      setSettings(s);
      const found = await runDetection(records);
      const t: Record<string, TriageState> = Object.fromEntries(triageRows.map((r) => [r.alertId, r.state]));
      const seeded = await db.settings.get('seeded');
      if (!seeded) {
        const seeds = seededTriage(found);
        Object.assign(t, seeds);
        await db.triage.bulkPut(Object.entries(seeds).map(([alertId, state]) => ({ alertId, state })));
        await db.settings.put({ key: 'seeded', value: true });
      }
      setTriage(t);
      setLoad({ status: 'ready' });
    } catch (e) {
      setLoad({ status: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  }, [runDetection]);

  useEffect(() => {
    void boot();
  }, [boot]);

  const people = useMemo(() => new Map((meta?.people ?? []).map((p) => [p.upn, p])), [meta]);
  const nameOf = useCallback((upn: string) => people.get(upn)?.name ?? upn.split('@')[0] ?? upn, [people]);
  const parsed = useMemo(() => {
    const m = new Map<string, Rule>();
    for (const r of rules) {
      const p = parseRule(r.source);
      if (p.ok) m.set(r.id, p.rule);
    }
    return m;
  }, [rules]);

  const setSetting = useCallback(<K extends keyof Settings>(key: K, value: Settings[K]) => {
    setSettings((s) => ({ ...s, [key]: value }));
    void db.settings.put({ key, value });
  }, []);

  const triageOf = useCallback((id: string) => triage[id] ?? INITIAL_TRIAGE, [triage]);

  const commitTriage = useCallback((alertId: string, state: TriageState) => {
    setTriage((t) => ({ ...t, [alertId]: state }));
    void db.triage.put({ alertId, state });
  }, []);

  const moveAlert = useCallback(
    (alertId: string, input: Omit<TransitionInput, 'by' | 'at'>) => {
      const r = transition(triageRef.current[alertId] ?? INITIAL_TRIAGE, {
        ...input,
        by: settings.actingAs,
        at: Date.now(),
      });
      if (!r.ok) return r.error;
      commitTriage(alertId, r.state);
      return undefined;
    },
    [commitTriage, settings.actingAs],
  );

  const assignAlert = useCallback(
    (alertId: string, assignee: string | undefined) => {
      const r = assign(triageRef.current[alertId] ?? INITIAL_TRIAGE, assignee, settings.actingAs, Date.now());
      if (!r.ok) return r.error;
      commitTriage(alertId, r.state);
      return undefined;
    },
    [commitTriage, settings.actingAs],
  );

  const noteAlert = useCallback(
    (alertId: string, note: string) => {
      const r = addNote(triageRef.current[alertId] ?? INITIAL_TRIAGE, note, settings.actingAs, Date.now());
      if (!r.ok) return r.error;
      commitTriage(alertId, r.state);
      return undefined;
    },
    [commitTriage, settings.actingAs],
  );

  const persistRules = useCallback(
    async (next: RuleRecord[]) => {
      setRules(next);
      await db.transaction('rw', db.rules, async () => {
        await db.rules.clear();
        await db.rules.bulkPut(next);
      });
      await runDetection(next);
    },
    [runDetection],
  );

  const saveRule = useCallback(
    async (previousId: string | undefined, source: string) => {
      const r = parseRule(source);
      if (!r.ok) return r.errors[0]?.message ?? 'The rule has errors';
      const id = r.rule.id;
      if (id !== previousId && rules.some((x) => x.id === id))
        return `Another rule already uses the id ${id}`;
      const existing = rules.find((x) => x.id === previousId);
      if (existing?.builtin && id !== previousId)
        return 'Built-in rules keep their id. Create a new rule instead.';
      const record: RuleRecord = {
        id,
        source,
        enabled: existing?.enabled ?? true,
        builtin: existing?.builtin ?? false,
        order: existing?.order ?? Math.max(-1, ...rules.map((x) => x.order)) + 1,
        updatedAt: Date.now(),
        updatedBy: settings.actingAs,
      };
      const next = existing ? rules.map((x) => (x.id === previousId ? record : x)) : [...rules, record];
      await persistRules(next);
      return undefined;
    },
    [persistRules, rules, settings.actingAs],
  );

  const toggleRule = useCallback(
    (id: string) => void persistRules(rules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r))),
    [persistRules, rules],
  );

  const revertRule = useCallback(
    (id: string) => {
      const src = builtinSource(id);
      if (!src) return;
      void persistRules(
        rules.map((r) =>
          r.id === id ? { ...r, source: src, updatedAt: undefined, updatedBy: undefined } : r,
        ),
      );
    },
    [persistRules, rules],
  );

  const deleteRule = useCallback(
    (id: string) => void persistRules(rules.filter((r) => r.id !== id || r.builtin)),
    [persistRules, rules],
  );

  const resetDemo = useCallback(async () => {
    await db.transaction('rw', db.rules, db.triage, db.settings, async () => {
      await db.rules.clear();
      await db.triage.clear();
      await db.settings.clear();
    });
    await boot();
  }, [boot]);

  const value: StoreValue = {
    load,
    meta,
    people,
    nameOf,
    rules,
    parsed,
    alerts,
    runs,
    detectMs,
    detecting,
    triage,
    settings,
    setSetting,
    triageOf,
    moveAlert,
    assignAlert,
    noteAlert,
    saveRule,
    toggleRule,
    revertRule,
    deleteRule,
    resetDemo,
  };
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const v = useContext(StoreContext);
  if (!v) throw new Error('useStore outside StoreProvider');
  return v;
}
