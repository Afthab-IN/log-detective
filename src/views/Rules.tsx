import { Plus } from '@phosphor-icons/react';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { AttackChip, SeverityTag } from '../components/ui';
import { TACTIC_ORDER, technique } from '../domain/attack';
import { builtinSource, useStore } from '../state/store';

const KIND_LABEL = {
  single: 'Single event',
  threshold: 'Threshold',
  sequence: 'Sequence',
  travel: 'Impossible travel',
} as const;

export default function Rules() {
  const { rules, parsed, runs, toggleRule, meta, detectMs, detecting } = useStore();
  const enabled = rules.filter((r) => r.enabled);

  const coverage = useMemo(() => {
    const byTactic = new Map<string, Map<string, string[]>>();
    for (const r of enabled) {
      const rule = parsed.get(r.id);
      if (!rule) continue;
      for (const id of rule.attack) {
        const tactics = technique(id)?.tactics ?? ['Unmapped'];
        for (const tactic of tactics) {
          const m = byTactic.get(tactic) ?? new Map<string, string[]>();
          m.set(id, [...(m.get(id) ?? []), rule.id]);
          byTactic.set(tactic, m);
        }
      }
    }
    return byTactic;
  }, [enabled, parsed]);

  const tactics = [
    ...TACTIC_ORDER,
    ...[...coverage.keys()].filter((t) => !(TACTIC_ORDER as readonly string[]).includes(t)),
  ];

  return (
    <div className="page">
      <header className="page-head with-action">
        <div>
          <h1>Detection rules</h1>
          <p className="lede">
            {rules.length} rules, {enabled.length} enabled. They ran over{' '}
            {meta?.count.toLocaleString('en-US')} events in {Math.max(1, Math.round(detectMs))} ms
            {detecting ? ' (running again now)' : ''}. Each rule is a few lines of text you can read and edit.
          </p>
        </div>
        <Link to="/rules/new" className="btn primary">
          <Plus size={16} aria-hidden="true" /> New rule
        </Link>
      </header>

      <div className="table-wrap">
        <table className="rules-table">
          <caption className="sr-only">Detection rules</caption>
          <thead>
            <tr>
              <th scope="col">On</th>
              <th scope="col">Rule</th>
              <th scope="col">Kind</th>
              <th scope="col">Severity</th>
              <th scope="col">MITRE ATT&amp;CK</th>
              <th scope="col" className="num">
                Hits
              </th>
              <th scope="col" className="num">
                Alerts
              </th>
            </tr>
          </thead>
          <tbody>
            {rules.map((r) => {
              const rule = parsed.get(r.id);
              const run = runs.get(r.id);
              const modified = r.builtin && builtinSource(r.id) !== r.source;
              return (
                <tr key={r.id} className={r.enabled ? '' : 'disabled'}>
                  <td>
                    <button
                      type="button"
                      className="switch"
                      aria-pressed={r.enabled}
                      aria-label={`${r.enabled ? 'Disable' : 'Enable'} ${r.id}`}
                      onClick={() => toggleRule(r.id)}
                    >
                      <span aria-hidden="true" />
                    </button>
                  </td>
                  <td>
                    <Link to={`/rules/${r.id}`} className="rule-link">
                      <span className="mono">{r.id}</span> {rule?.title ?? 'Unreadable rule'}
                    </Link>
                    {modified && <span className="badge">Edited</span>}
                    {!r.builtin && <span className="badge">Custom</span>}
                  </td>
                  <td className="nowrap">{rule ? KIND_LABEL[rule.kind] : ''}</td>
                  <td>{rule && <SeverityTag severity={rule.severity} />}</td>
                  <td>
                    <span className="entity-list">
                      {rule?.attack.map((a) => (
                        <AttackChip key={a} id={a} />
                      ))}
                    </span>
                  </td>
                  <td className="num mono">{r.enabled ? (run?.hits ?? 0) : '-'}</td>
                  <td className="num mono">
                    {r.enabled && run && run.alerts > 0 ? (
                      <Link to={`/alerts?status=all&rule=${r.id}`}>{run.alerts}</Link>
                    ) : r.enabled ? (
                      0
                    ) : (
                      '-'
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <section className="panel coverage" aria-labelledby="coverage-title">
        <h2 id="coverage-title">ATT&amp;CK coverage of the enabled rules</h2>
        <p className="muted small">
          Techniques grouped by tactic. A technique appears under every tactic MITRE lists for it. This is
          coverage of the log sources Cedarline collects, not of the whole matrix.
        </p>
        <div className="tactics">
          {tactics.map((tactic) => {
            const techs = coverage.get(tactic);
            return (
              <section key={tactic} className={`tactic${techs ? '' : ' none'}`}>
                <h3>{tactic}</h3>
                {techs ? (
                  <ul>
                    {[...techs.entries()].map(([id, ruleIds]) => (
                      <li key={id}>
                        <AttackChip id={id} />
                        <span className="tactic-rules mono">{ruleIds.join(', ')}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted small">No enabled rule</p>
                )}
              </section>
            );
          })}
        </div>
      </section>
    </div>
  );
}
