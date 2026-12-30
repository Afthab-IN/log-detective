import { ArrowRight, Folder, FolderOpen } from '@phosphor-icons/react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Histogram } from '../components/Histogram';
import { AttackChip, KeyLink, SeverityTag, StatusTag, When } from '../components/ui';
import { technique } from '../domain/attack';
import { headline, queueStats, storyStatus } from '../domain/casebook';
import { isOpen } from '../domain/triage';
import { SEVERITIES, type Severity } from '../domain/types';
import { engine } from '../lib/engine';
import { useStore } from '../state/store';
import type { Histogram as HistogramData } from '../domain/search';

const SEV_WORD: Record<Severity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

function closedLine(n: number): string {
  if (n === 0) return 'None are closed yet.';
  if (n === 1) return 'One is closed.';
  return `${n} are closed.`;
}

function StartHere({ onHide, worst }: { onHide: () => void; worst?: string }) {
  return (
    <section className="folder start-here" aria-labelledby="start-here-title">
      <div className="folder-tab" aria-hidden="true">
        Start here
      </div>
      <h2 id="start-here-title">Start here</h2>
      <div className="typed">
        <p>
          This is a small security monitoring tool (a SIEM) that runs entirely in your browser. It holds two
          weeks of made-up activity logs from Cedarline Health, a fictional group of nine clinics: sign-ins,
          admin changes, file downloads, VPN sessions and email events. About 20,000 lines.
        </p>
        <p>
          Six real-looking attacks are hidden in those logs, along with harmless activity that looks
          suspicious. Detection rules flag both. The job is to open each alert, read the evidence, and decide:
          real attack, expected activity, or a rule that misfired.
        </p>
        <p>
          Everything is live. You can search the logs, edit a rule and watch the alerts change, and close
          cases with notes. Each case you close as a true positive unseals one of the six case folders below.
        </p>
      </div>
      <div className="actions">
        {worst && (
          <Link className="btn primary" to={`/alerts/${worst}`}>
            Open the worst case <ArrowRight size={16} aria-hidden="true" />
          </Link>
        )}
        <button type="button" className="btn ghost" onClick={onHide}>
          Got it, hide this
        </button>
      </div>
    </section>
  );
}

export function CaseBoard() {
  const { alerts, triage, meta, settings, setSetting, rules, detectMs, nameOf } = useStore();
  const stats = useMemo(() => queueStats(alerts, triage), [alerts, triage]);
  const stories = useMemo(() => storyStatus(meta?.stories ?? [], alerts, triage), [meta, alerts, triage]);
  const open = alerts.filter((a) => isOpen(triage[a.id]));
  const [hist, setHist] = useState<HistogramData>();

  useEffect(() => {
    if (!meta) return;
    let live = true;
    void engine
      .call({ type: 'search', req: { q: '', from: meta.start, to: meta.end, offset: 0, limit: 0 } })
      .then((r) => {
        if (live && r.ok) setHist(r.histogram);
      });
    return () => {
      live = false;
    };
  }, [meta]);

  const techniques = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of open) for (const t of a.attack) m.set(t, (m.get(t) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [open]);

  const solved = stories.filter((s) => s.solved).length;
  const enabled = rules.filter((r) => r.enabled).length;

  return (
    <div className="page board">
      <header className="page-head">
        <h1>{headline(stats)}</h1>
        <p className="lede">
          {meta?.count.toLocaleString('en-US')} log events from five sources over fourteen days. {enabled}{' '}
          detection rules ran in a background worker in {Math.max(1, Math.round(detectMs))} ms and raised{' '}
          {stats.total} alerts. {closedLine(stats.closedTruePositive + stats.closedNoise)}
        </p>
        {settings.startHereHidden && (
          <p>
            <button type="button" className="linkish" onClick={() => setSetting('startHereHidden', false)}>
              What is this?
            </button>
          </p>
        )}
      </header>

      {!settings.startHereHidden && (
        <StartHere onHide={() => setSetting('startHereHidden', true)} worst={open[0]?.id} />
      )}

      <div className="board-grid">
        <section className="panel open-cases" aria-labelledby="open-title">
          <div className="panel-head">
            <h2 id="open-title">Open cases</h2>
            <Link to="/alerts" className="more">
              Full queue <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
          {open.length === 0 ? (
            <p className="muted">Nothing open. Every alert has a decision on file.</p>
          ) : (
            <ol className="case-list">
              {open.slice(0, 7).map((a) => {
                const t = triage[a.id];
                return (
                  <li key={a.id}>
                    <SeverityTag severity={a.severity} />
                    <div className="case-main">
                      <Link to={`/alerts/${a.id}`} className="case-title">
                        {a.title}
                      </Link>
                      <span className="case-meta">
                        <KeyLink field={a.groupBy} value={a.key} /> <span aria-hidden="true">/</span>{' '}
                        <When ts={a.first} />
                      </span>
                    </div>
                    <StatusTag status={t?.status ?? 'new'} />
                  </li>
                );
              })}
            </ol>
          )}
          {open.length > 7 && <p className="muted small">And {open.length - 7} more in the queue.</p>}
        </section>

        <section className="panel queue-panel" aria-labelledby="queue-title">
          <h2 id="queue-title">The queue</h2>
          <table className="mini-table">
            <caption className="sr-only">Alerts by severity</caption>
            <thead>
              <tr>
                <th scope="col">Severity</th>
                <th scope="col" className="num">
                  Open
                </th>
                <th scope="col" className="num">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {[...SEVERITIES].reverse().map((s) => (
                <tr key={s}>
                  <th scope="row">
                    <Link to={`/alerts?severity=${s}`} className={`sev-text sev-${s}`}>
                      {SEV_WORD[s]}
                    </Link>
                  </th>
                  <td className="num mono">{stats.bySeverity[s].open}</td>
                  <td className="num mono muted">{stats.bySeverity[s].total}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="queue-facts">
            <div>
              <dt>Unassigned</dt>
              <dd className="mono">{stats.unassignedOpen}</dd>
            </div>
            <div>
              <dt>Investigating</dt>
              <dd className="mono">{stats.byStatus.investigating}</dd>
            </div>
            <div>
              <dt>Escalated</dt>
              <dd className="mono">{stats.byStatus.escalated}</dd>
            </div>
            <div>
              <dt>Closed as real</dt>
              <dd className="mono">{stats.closedTruePositive}</dd>
            </div>
          </dl>
          {techniques.length > 0 && (
            <>
              <h3 className="small-head">Techniques in open cases</h3>
              <ul className="chip-list">
                {techniques.slice(0, 8).map(([id, n]) => (
                  <li key={id} title={technique(id)?.name}>
                    <AttackChip id={id} />
                    <span className="chip-count mono">{n}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>

      <section className="panel fortnight" aria-labelledby="fortnight-title">
        <div className="panel-head">
          <h2 id="fortnight-title">The fortnight, every three hours</h2>
          <p className="muted small">Lines mark when each alert started. Shaded columns are weekends.</p>
        </div>
        {hist ? (
          <Histogram
            start={hist.start}
            bucketMs={hist.bucketMs}
            counts={hist.counts}
            label="Log events across the fortnight"
            markers={alerts.map((a) => ({
              ts: a.first,
              severity: a.severity,
              label: `${a.title}: ${nameOf(a.key)}`,
            }))}
            height={130}
          />
        ) : (
          <div className="skeleton chart" aria-hidden="true" />
        )}
      </section>

      <section className="casebook" aria-labelledby="casebook-title">
        <div className="panel-head">
          <h2 id="casebook-title">
            Casebook: {solved} of {stories.length} cases cracked
          </h2>
          <button
            type="button"
            className="btn ghost small"
            onClick={() => setSetting('revealed', !settings.revealed)}
            aria-pressed={settings.revealed}
          >
            {settings.revealed ? 'Seal the unsolved cases' : 'Reveal all six'}
          </button>
        </div>
        <p className="muted">
          Six attacks were planted in the logs. A case opens when you close one of its alerts as a true
          positive.
        </p>
        <ol className="stories">
          {stories.map((s, i) => {
            const show = s.solved || settings.revealed;
            return (
              <li key={s.story.id} className={`story${s.solved ? ' solved' : ''}${show ? ' shown' : ''}`}>
                <div className="story-head">
                  {show ? (
                    <FolderOpen size={20} aria-hidden="true" />
                  ) : (
                    <Folder size={20} aria-hidden="true" />
                  )}
                  <span className="story-no">Case {i + 1}</span>
                  <span className="story-state">
                    {s.solved ? 'Cracked' : s.detected ? 'Flagged, not closed' : 'Missed'}
                  </span>
                </div>
                <h3>{show ? s.story.title : 'Sealed'}</h3>
                <p className={show ? '' : 'typed'}>{show ? s.story.plot : `Clue: ${s.story.hint}`}</p>
                {show && (
                  <p className="story-rules">
                    Caught by{' '}
                    {[...new Set(s.alerts.map((a) => a.ruleId))].sort().map((id, j, arr) => (
                      <span key={id}>
                        <Link to={`/rules/${id}`} className="mono">
                          {id}
                        </Link>
                        {j < arr.length - 1 ? ', ' : ''}
                      </span>
                    ))}
                    {s.alerts.length === 0 && ' no rule at the moment'}
                    {s.story.attack.length > 0 && (
                      <span className="muted"> ({s.story.attack.join(', ')})</span>
                    )}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
