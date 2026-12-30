import { DownloadSimple, MagnifyingGlass, Printer } from '@phosphor-icons/react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AttackChip,
  Empty,
  Fact,
  IpLink,
  KeyLink,
  Loading,
  PersonLink,
  SeverityTag,
  StatusTag,
  When,
} from '../components/ui';
import { describeEvent } from '../domain/describe';
import type { Alert } from '../domain/detect';
import { explainRule } from '../domain/rules';
import { HOUR, formatDateTime, formatDay, formatDuration, formatTime } from '../domain/time';
import {
  RESOLUTION_LABEL,
  STATUS_LABEL,
  allowedNext,
  type Resolution,
  type TriageEntry,
  type TriageStatus,
} from '../domain/triage';
import type { LogEvent } from '../domain/types';
import { downloadText } from '../lib/download';
import { engine } from '../lib/engine';
import { ANALYSTS } from '../state/seedTriage';
import { useStore } from '../state/store';

const CONTEXT_PAD = 2 * HOUR;
const FIRST_PAGE = 60;

const ACTION_LABEL: Record<TriageStatus, string> = {
  new: 'Back to new',
  investigating: 'Start investigating',
  escalated: 'Escalate',
  closed: 'Close the case',
};

function historyLine(h: TriageEntry): string {
  if (h.kind === 'assign') return h.assignee ? `assigned the case to ${h.assignee}` : 'unassigned the case';
  if (h.kind === 'note') return 'added a note';
  if (h.to === 'closed')
    return `closed the case as ${RESOLUTION_LABEL[h.resolution ?? 'benign'].toLowerCase()}`;
  if (h.from === 'closed') return 'reopened the case';
  return `moved the case from ${STATUS_LABEL[h.from ?? 'new']} to ${STATUS_LABEL[h.to ?? 'new']}`;
}

function TriagePanel({ alert }: { alert: Alert }) {
  const { triageOf, moveAlert, assignAlert, noteAlert, settings } = useStore();
  const t = triageOf(alert.id);
  const [note, setNote] = useState('');
  const [resolution, setResolution] = useState<Resolution | ''>('');
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState<string>();
  const next = allowedNext(t.status);

  const act = (to: TriageStatus) => {
    const err = moveAlert(alert.id, { to, note, resolution: resolution || undefined });
    setError(err);
    if (!err) {
      setNote('');
      setResolution('');
      setSaved(`Case moved to ${STATUS_LABEL[to]}.`);
    } else setSaved(undefined);
  };

  const addNote = (e: FormEvent) => {
    e.preventDefault();
    const err = noteAlert(alert.id, note);
    setError(err);
    if (!err) {
      setNote('');
      setSaved('Note added to the case file.');
    } else setSaved(undefined);
  };

  return (
    <section className="panel triage" aria-labelledby="triage-title">
      <h2 id="triage-title">Triage</h2>
      <div className="triage-state">
        <StatusTag status={t.status} resolution={t.resolution} />
        <label className="inline-field">
          <span>Assignee</span>
          <select
            value={t.assignee ?? ''}
            disabled={t.status === 'closed'}
            onChange={(e) => {
              const err = assignAlert(alert.id, e.target.value || undefined);
              setError(err);
              setSaved(err ? undefined : 'Assignee changed.');
            }}
          >
            <option value="">Nobody</option>
            {ANALYSTS.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
      </div>
      <form onSubmit={addNote} aria-label="Case note and decision" className="triage-form">
        <label className="stack">
          <span>Case note</span>
          <textarea
            className="typed"
            rows={4}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="What you checked, who you called, what you found."
            aria-describedby="note-help"
          />
          <small id="note-help" className="muted">
            Written as {settings.actingAs}. Closing, escalating and reopening need a note of at least 10
            characters.
          </small>
        </label>
        {next.includes('closed') && (
          <fieldset className="resolution">
            <legend>Resolution, if you are closing</legend>
            {(Object.keys(RESOLUTION_LABEL) as Resolution[]).map((r) => (
              <label key={r} className="radio">
                <input
                  type="radio"
                  name="resolution"
                  value={r}
                  checked={resolution === r}
                  onChange={() => setResolution(r)}
                />
                <span>{RESOLUTION_LABEL[r]}</span>
              </label>
            ))}
          </fieldset>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <p className="sr-only" role="status" aria-live="polite">
          {saved ?? ''}
        </p>
        <div className="actions wrap">
          {next.map((to) => (
            <button
              key={to}
              type="button"
              className={`btn${to === 'closed' ? ' primary' : ''}`}
              onClick={() => act(to)}
            >
              {t.status === 'closed' && to === 'investigating' ? 'Reopen' : ACTION_LABEL[to]}
            </button>
          ))}
          <button type="submit" className="btn ghost">
            Add note
          </button>
        </div>
      </form>
      <h3 className="small-head">Case notes and history</h3>
      {t.history.length === 0 ? (
        <p className="muted small">Nobody has touched this case yet.</p>
      ) : (
        <ol className="history">
          {[...t.history].reverse().map((h, i) => (
            <li key={i}>
              <p className="history-line">
                <span className="mono">{formatDateTime(h.at)}</span> {h.by} {historyLine(h)}
              </p>
              {h.note && <p className="typed note">{h.note}</p>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Timeline({ alert }: { alert: Alert }) {
  const { nameOf } = useStore();
  const [evidence, setEvidence] = useState<LogEvent[]>();
  const [context, setContext] = useState<LogEvent[]>();
  const [withContext, setWithContext] = useState(false);
  const [all, setAll] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let live = true;
    setEvidence(undefined);
    engine
      .call({ type: 'events', ids: alert.eventIds })
      .then((evs) => live && setEvidence(evs))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [alert]);

  useEffect(() => {
    if (!withContext || context) return;
    let live = true;
    engine
      .call({
        type: 'context',
        users: alert.users,
        ips: alert.ips,
        from: alert.first - CONTEXT_PAD,
        to: alert.last + CONTEXT_PAD,
        max: 1500,
      })
      .then((evs) => live && setContext(evs))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [withContext, context, alert]);

  const marked = useMemo(() => new Set(alert.eventIds), [alert]);
  const rows = useMemo(() => {
    if (!evidence) return [];
    if (!withContext || !context) return evidence;
    const byId = new Map<number, LogEvent>();
    for (const e of [...context, ...evidence]) byId.set(e.id, e);
    return [...byId.values()].sort((a, b) => a.ts - b.ts || a.id - b.id);
  }, [evidence, context, withContext]);

  if (error)
    return (
      <p className="form-error" role="alert">
        Could not load the evidence: {error}
      </p>
    );
  if (!evidence) return <Loading label="Pulling the evidence..." />;
  const visible = all ? rows : rows.slice(0, FIRST_PAGE);
  let lastDay = '';

  return (
    <section className="panel timeline-panel" aria-labelledby="timeline-title">
      <div className="panel-head">
        <h2 id="timeline-title">Evidence timeline</h2>
        <label className="check">
          <input type="checkbox" checked={withContext} onChange={(e) => setWithContext(e.target.checked)} />
          <span>Show activity two hours either side</span>
        </label>
      </div>
      <p className="muted small">
        {evidence.length} matched event{evidence.length === 1 ? '' : 's'} over{' '}
        {formatDuration(alert.last - alert.first || 1000)}
        {withContext && context
          ? `, plus ${rows.length - evidence.length} surrounding events for the same accounts and addresses`
          : ''}
        . Matched events are marked.
      </p>
      <ol className="timeline">
        {visible.map((e) => {
          const day = formatDay(e.ts);
          const showDay = day !== lastDay;
          lastDay = day;
          const isEvidence = marked.has(e.id);
          return (
            <li
              key={e.id}
              className={`tl-item${isEvidence ? ' evidence' : ' context'}${e.result === 'failure' ? ' failed' : ''}`}
            >
              {showDay && <p className="tl-day">{day}</p>}
              <div className="tl-row">
                <span className="tl-time mono">{formatTime(e.ts, true)}</span>
                <span className={`src src-${e.source}`}>{e.source}</span>
                <div className="tl-body">
                  <p className="tl-what">
                    {isEvidence && <span className="sr-only">Matched: </span>}
                    {describeEvent(e, nameOf)}
                  </p>
                  <p className="tl-meta">
                    <PersonLink upn={e.user} />
                    {e.ip && (
                      <>
                        {' '}
                        from <IpLink ip={e.ip} />
                      </>
                    )}
                    {e.device && <span className="muted"> on {e.device}</span>}
                  </p>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      {rows.length > FIRST_PAGE && (
        <button type="button" className="btn ghost small" onClick={() => setAll(!all)}>
          {all ? `Show the first ${FIRST_PAGE}` : `Show all ${rows.length} events`}
        </button>
      )}
    </section>
  );
}

export default function CaseFile() {
  const { id = '' } = useParams();
  const { alerts, parsed, triageOf, nameOf, rules } = useStore();
  const alert = alerts.find((a) => a.id === id);

  if (!alert) {
    return (
      <div className="page">
        <h1>No case with the ID {id}</h1>
        <Empty title="This alert is not in the queue">
          <p>
            Alert IDs come from the rule, the account and the first event, so editing or disabling a rule can
            retire a case. <Link to="/alerts">Back to the alert queue</Link>.
          </p>
        </Empty>
      </div>
    );
  }

  const rule = parsed.get(alert.ruleId);
  const record = rules.find((r) => r.id === alert.ruleId);
  const t = triageOf(alert.id);
  const searchQuery = alert.groupBy === 'ip' ? `ip:${alert.key}` : `user:${alert.key} or target:${alert.key}`;
  const searchHref = `/search?q=${encodeURIComponent(searchQuery)}&from=${alert.first - CONTEXT_PAD}&to=${alert.last + CONTEXT_PAD}`;

  const exportJson = async () => {
    const events = await engine.call({ type: 'events', ids: alert.eventIds });
    const body = {
      case: alert.id,
      rule: { id: alert.ruleId, title: alert.title, source: record?.source },
      severity: alert.severity,
      attack: alert.attack,
      entity: { field: alert.groupBy, value: alert.key },
      first: new Date(alert.first).toISOString(),
      last: new Date(alert.last).toISOString(),
      summary: alert.summary,
      triage: t,
      events,
    };
    downloadText(`${alert.id}-evidence.json`, JSON.stringify(body, null, 2), 'application/json');
  };

  return (
    <div className="page case-file">
      <nav aria-label="Breadcrumb" className="crumbs">
        <Link to="/alerts">Alerts</Link> <span aria-hidden="true">/</span>{' '}
        <span className="mono">{alert.id}</span>
      </nav>
      <header className="folder case-head">
        <div className="folder-tab mono" aria-hidden="true">
          Case {alert.id}
        </div>
        <div className="case-head-main">
          <div className="case-head-tags">
            <SeverityTag severity={alert.severity} />
            <span className="mono muted">{alert.ruleId}</span>
          </div>
          <h1>{alert.title}</h1>
          <p className="case-sub">
            {alert.groupBy === 'ip' ? 'Address' : alert.groupBy === 'target' ? 'Account acted on' : 'Account'}
            : <KeyLink field={alert.groupBy} value={alert.key} />
            {alert.groupBy !== 'ip' && <span className="muted mono"> {alert.key}</span>}
          </p>
          <p className="summary">{alert.summary.replace(alert.key, nameOf(alert.key))}</p>
        </div>
        {t.status === 'closed' && (
          <p
            className={`stamp res-${t.resolution ?? 'benign'}`}
            aria-label={`Closed as ${RESOLUTION_LABEL[t.resolution ?? 'benign']}`}
          >
            {t.resolution === 'true_positive'
              ? 'Confirmed'
              : t.resolution === 'false_positive'
                ? 'Misfire'
                : 'Cleared'}
          </p>
        )}
      </header>

      <div className="case-grid">
        <div className="case-main-col">
          <section className="panel" aria-labelledby="facts-title">
            <h2 id="facts-title" className="sr-only">
              Facts
            </h2>
            <dl className="facts">
              <Fact label="First seen (ET)">
                <When ts={alert.first} seconds />
              </Fact>
              <Fact label="Last seen (ET)">
                <When ts={alert.last} seconds />
              </Fact>
              <Fact label="Events">
                <span className="mono">{alert.eventIds.length}</span>
                {alert.hits > 1 && <span className="muted"> in {alert.hits} merged hits</span>}
              </Fact>
              <Fact label="Accounts">
                <span className="entity-list">
                  {alert.users.slice(0, 6).map((u) => (
                    <PersonLink key={u} upn={u} />
                  ))}
                  {alert.users.length > 6 && <span className="muted">and {alert.users.length - 6} more</span>}
                </span>
              </Fact>
              <Fact label="Addresses">
                <span className="entity-list">
                  {alert.ips.slice(0, 4).map((ip) => (
                    <IpLink key={ip} ip={ip} />
                  ))}
                  {alert.ips.length === 0 && <span className="muted">none</span>}
                  {alert.ips.length > 4 && <span className="muted">and {alert.ips.length - 4} more</span>}
                </span>
              </Fact>
              <Fact label="MITRE ATT&CK">
                <span className="entity-list">
                  {alert.attack.map((a) => (
                    <AttackChip key={a} id={a} />
                  ))}
                </span>
              </Fact>
            </dl>
            {rule?.description && (
              <div className="guidance">
                <h3 className="small-head">What this means and what to check</h3>
                <p>{rule.description}</p>
              </div>
            )}
            <div className="actions wrap no-print">
              <Link className="btn small" to={searchHref}>
                <MagnifyingGlass size={16} aria-hidden="true" /> Search around this
              </Link>
              <button type="button" className="btn small" onClick={() => window.print()}>
                <Printer size={16} aria-hidden="true" /> Print case report
              </button>
              <button type="button" className="btn small" onClick={() => void exportJson()}>
                <DownloadSimple size={16} aria-hidden="true" /> Evidence JSON
              </button>
            </div>
          </section>
          <Timeline key={alert.id} alert={alert} />
          {record && rule && (
            <section className="panel" aria-labelledby="why-title">
              <div className="panel-head">
                <h2 id="why-title">Why it fired</h2>
                <Link to={`/rules/${rule.id}`} className="more no-print">
                  Edit {rule.id}
                </Link>
              </div>
              <p>{explainRule(rule)}</p>
              <pre className="code" aria-label={`Rule ${rule.id} source`}>
                {record.source}
              </pre>
            </section>
          )}
        </div>
        <aside className="case-side">
          <TriagePanel key={alert.id} alert={alert} />
        </aside>
      </div>
    </div>
  );
}
