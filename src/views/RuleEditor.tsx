import { Flask } from '@phosphor-icons/react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Empty, KeyLink, SeverityTag, When } from '../components/ui';
import { FIELDS } from '../domain/fields';
import { RULE_KEYS, explainRule, parseRule, ruleTemplate } from '../domain/rules';
import { engine } from '../lib/engine';
import { builtinSource, useStore } from '../state/store';
import type { TestRuleResult } from '../worker/protocol';

const KEY_HELP: Record<(typeof RULE_KEYS)[number], string> = {
  id: 'Unique id, capital letters, digits and dashes',
  title: 'What the alert is called',
  severity: 'low, medium, high or critical',
  attack: 'MITRE ATT&CK technique ids, comma separated',
  description: 'What it means and what to check first',
  match: 'Query for the events this rule looks at',
  group_by: 'Field that ties events together (default user)',
  window: 'Sliding window for the threshold, e.g. 30m',
  threshold: 'count >= N or distinct(field) >= N',
  then: 'Query for a follow-up event by the same group',
  within: 'How soon the follow-up must come, e.g. 2h',
  detect: 'impossible_travel (the only built-in detector)',
  max_speed_kmh: 'Travel speed limit for impossible_travel (default 900)',
  min_distance_km: 'Ignore hops shorter than this (default 500)',
  suppress: 'Merge repeat hits closer than this into one alert (default 24h)',
};

function nextId(ids: readonly string[]): string {
  let n = 13;
  while (ids.includes(`LD-${String(n).padStart(3, '0')}`)) n++;
  return `LD-${String(n).padStart(3, '0')}`;
}

export default function RuleEditor() {
  const { id } = useParams();
  const isNew = id === undefined;
  const { rules, alerts, saveRule, revertRule, deleteRule, toggleRule } = useStore();
  const record = rules.find((r) => r.id === id);
  const navigate = useNavigate();
  const location = useLocation();
  const flash = (location.state as { saved?: string } | null)?.saved;
  const [text, setText] = useState(() => record?.source ?? ruleTemplate(nextId(rules.map((r) => r.id))));
  const [test, setTest] = useState<TestRuleResult>();
  const [testing, setTesting] = useState(false);
  const [saveError, setSaveError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (record) setText(record.source);
    setTest(undefined);
    // Only when navigating to another rule.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const result = useMemo(() => parseRule(text), [text]);
  const dirty = text !== (record?.source ?? '');
  const current = alerts.filter((a) => a.ruleId === id);
  const builtin = id ? builtinSource(id) : undefined;
  const modified = record?.builtin && builtin !== record.source;

  if (!isNew && !record) {
    return (
      <div className="page">
        <h1>No rule with the ID {id}</h1>
        <Empty title="This rule does not exist">
          <p>
            It may have been deleted. <Link to="/rules">Back to the rules</Link>.
          </p>
        </Empty>
      </div>
    );
  }

  const runTest = async () => {
    setTesting(true);
    try {
      setTest(await engine.call({ type: 'testRule', source: text }));
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    setSaving(true);
    const err = await saveRule(record?.id, text);
    setSaving(false);
    setSaveError(err);
    if (!err && result.ok)
      navigate(`/rules/${result.rule.id}`, {
        replace: true,
        state: { saved: `Saved ${result.rule.id}. The alert queue has been updated.` },
      });
  };

  return (
    <div className="page rule-editor">
      <nav aria-label="Breadcrumb" className="crumbs">
        <Link to="/rules">Rules</Link> <span aria-hidden="true">/</span>{' '}
        <span className="mono">{isNew ? 'new' : id}</span>
      </nav>
      <header className="page-head">
        <h1>{isNew ? 'New rule' : `Edit ${id}`}</h1>
        <p className="lede">
          {result.ok ? explainRule(result.rule) : 'Fix the problems below to see what this rule does.'}
        </p>
        {flash && !dirty && (
          <p className="flash" role="status">
            {flash}
          </p>
        )}
      </header>

      <div className="editor-grid">
        <div>
          <label htmlFor="rule-src" className="query-label">
            Rule
          </label>
          <textarea
            id="rule-src"
            className="code-input mono"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setSaveError(undefined);
            }}
            spellCheck={false}
            rows={Math.max(12, text.split('\n').length + 2)}
            aria-invalid={!result.ok}
            aria-describedby="rule-problems"
          />
          <div id="rule-problems" aria-live="polite">
            {!result.ok && (
              <ul className="problems" aria-label="Problems">
                {result.errors.map((e, i) => (
                  <li key={i} className="problem error">
                    {e.line > 0 && <span className="mono">Line {e.line}: </span>}
                    {e.message}
                  </li>
                ))}
              </ul>
            )}
            {result.warnings.length > 0 && (
              <ul className="problems" aria-label="Warnings">
                {result.warnings.map((w, i) => (
                  <li key={i} className="problem warn">
                    {w.line > 0 && <span className="mono">Line {w.line}: </span>}
                    {w.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {saveError && (
            <p className="form-error" role="alert">
              {saveError}
            </p>
          )}
          <div className="actions wrap">
            <button
              type="button"
              className="btn"
              disabled={!result.ok || testing}
              onClick={() => void runTest()}
            >
              <Flask size={16} aria-hidden="true" /> {testing ? 'Testing...' : 'Test against the logs'}
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={!result.ok || !dirty || saving}
              onClick={() => void save()}
            >
              {saving ? 'Saving...' : isNew ? 'Create rule' : 'Save rule'}
            </button>
            {dirty && !isNew && (
              <button type="button" className="btn ghost" onClick={() => setText(record?.source ?? '')}>
                Discard changes
              </button>
            )}
            {record && modified && (
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  revertRule(record.id);
                  if (builtin) setText(builtin);
                }}
              >
                Restore the shipped version
              </button>
            )}
            {record && (
              <button type="button" className="btn ghost" onClick={() => toggleRule(record.id)}>
                {record.enabled ? 'Disable rule' : 'Enable rule'}
              </button>
            )}
            {record && !record.builtin && (
              <button
                type="button"
                className={`btn ${confirmDelete ? 'danger' : 'ghost'}`}
                onClick={() => {
                  if (!confirmDelete) return setConfirmDelete(true);
                  deleteRule(record.id);
                  navigate('/rules');
                }}
              >
                {confirmDelete ? 'Click again to delete' : 'Delete rule'}
              </button>
            )}
          </div>

          <section className="panel test-panel" aria-labelledby="test-title" aria-live="polite">
            <h2 id="test-title">Dry run</h2>
            {!test ? (
              <p className="muted">
                Test the rule as written against all the logs before saving.{' '}
                {!isNew &&
                  `Right now ${id} has ${current.length} alert${current.length === 1 ? '' : 's'} in the queue.`}
              </p>
            ) : !test.ok ? (
              <p className="form-error">The rule has errors.</p>
            ) : (
              <>
                <p className="test-result">
                  <strong>
                    {test.alerts.length} alert{test.alerts.length === 1 ? '' : 's'}
                  </strong>{' '}
                  from {test.hits} hit{test.hits === 1 ? '' : 's'}, in {Math.max(1, Math.round(test.ms))} ms.
                  {!isNew && ` The saved version has ${current.length}.`}
                </p>
                {test.alerts.length > 0 && (
                  <ul className="test-list">
                    {test.alerts.slice(0, 12).map((a) => (
                      <li key={a.id}>
                        <SeverityTag severity={a.severity} /> <KeyLink field={a.groupBy} value={a.key} />{' '}
                        <span className="muted mono">
                          <When ts={a.first} />
                        </span>{' '}
                        <span className="muted">
                          {a.eventIds.length} event{a.eventIds.length === 1 ? '' : 's'}
                        </span>
                      </li>
                    ))}
                    {test.alerts.length > 12 && <li className="muted">and {test.alerts.length - 12} more</li>}
                  </ul>
                )}
              </>
            )}
          </section>
        </div>

        <aside className="panel dsl-ref" aria-labelledby="ref-title">
          <h2 id="ref-title">Rule keys</h2>
          <dl className="key-ref">
            {RULE_KEYS.map((k) => (
              <div key={k}>
                <dt className="mono">{k}</dt>
                <dd>{KEY_HELP[k]}</dd>
              </div>
            ))}
          </dl>
          <p className="muted small">
            Indent a line to continue the one above. Lines starting with # are comments. The{' '}
            <code>match</code> and <code>then</code> lines use the same language as the search bar.
          </p>
          <details>
            <summary>Fields</summary>
            <p className="mono small field-list">{FIELDS.map((f) => f.name).join(', ')}</p>
          </details>
        </aside>
      </div>
    </div>
  );
}
