import { DownloadSimple } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Empty, KeyLink, SeverityTag, StatusTag, When } from '../components/ui';
import { toCsv } from '../domain/csv';
import { formatDateTime, isoDate } from '../domain/time';
import { INITIAL_TRIAGE, isOpen, RESOLUTION_LABEL, STATUS_LABEL, type TriageStatus } from '../domain/triage';
import { SEVERITIES } from '../domain/types';
import { downloadText } from '../lib/download';
import { ANALYSTS } from '../state/seedTriage';
import { useStore } from '../state/store';

const STATUS_FILTERS = ['open', 'all', 'new', 'investigating', 'escalated', 'closed'] as const;

export default function Alerts() {
  const { alerts, triage, parsed, nameOf, detecting } = useStore();
  const [params, setParams] = useSearchParams();
  const status = (params.get('status') ?? 'open') as (typeof STATUS_FILTERS)[number];
  const severity = params.get('severity') ?? '';
  const rule = params.get('rule') ?? '';
  const owner = params.get('owner') ?? '';
  const text = params.get('q') ?? '';

  // Navigation updates land in a transition, so two quick filter changes could both start from the
  // same old URL. Keep the newest params in a ref so the second change builds on the first.
  const latest = useRef(params);
  useEffect(() => {
    latest.current = params;
  }, [params]);
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(latest.current);
    if (value) next.set(key, value);
    else next.delete(key);
    latest.current = next;
    setParams(next, { replace: true });
  };

  const shown = useMemo(() => {
    const q = text.trim().toLowerCase();
    return alerts.filter((a) => {
      const t = triage[a.id] ?? INITIAL_TRIAGE;
      if (status === 'open' && !isOpen(t)) return false;
      if (status !== 'open' && status !== 'all' && t.status !== status) return false;
      if (severity && a.severity !== severity) return false;
      if (rule && a.ruleId !== rule) return false;
      if (owner === 'none' ? t.assignee : owner && t.assignee !== owner) return false;
      if (q) {
        const hay = [a.id, a.title, a.key, nameOf(a.key), ...a.users.map(nameOf), ...a.ips]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [alerts, triage, status, severity, rule, owner, text, nameOf]);

  const exportCsv = () => {
    const rows = shown.map((a) => {
      const t = triage[a.id] ?? INITIAL_TRIAGE;
      return [
        a.id,
        a.ruleId,
        a.title,
        a.severity,
        a.attack.join(' '),
        a.groupBy,
        a.key,
        formatDateTime(a.first, true),
        formatDateTime(a.last, true),
        a.eventIds.length,
        STATUS_LABEL[t.status],
        t.resolution ? RESOLUTION_LABEL[t.resolution] : '',
        t.assignee ?? '',
        a.summary,
      ];
    });
    downloadText(
      `cedarline-alerts-${isoDate(Date.now())}.csv`,
      toCsv(
        [
          'Alert',
          'Rule',
          'Title',
          'Severity',
          'ATT&CK',
          'Grouped by',
          'Entity',
          'First (ET)',
          'Last (ET)',
          'Events',
          'Status',
          'Resolution',
          'Assignee',
          'Summary',
        ],
        rows,
      ),
    );
  };

  const filtered = status !== 'open' || severity || rule || owner || text;

  return (
    <div className="page">
      <header className="page-head">
        <h1>Alert queue</h1>
        <p className="lede">
          Every alert the rules raised, most severe first. Repeat hits for the same rule and account are
          merged into one case.
        </p>
      </header>

      <form className="filters" role="search" aria-label="Filter alerts" onSubmit={(e) => e.preventDefault()}>
        <fieldset className="segmented">
          <legend className="sr-only">Status</legend>
          {STATUS_FILTERS.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={status === s}
              onClick={() => set('status', s === 'open' ? '' : s)}
            >
              {s === 'open' ? 'Open' : s === 'all' ? 'All' : STATUS_LABEL[s as TriageStatus]}
            </button>
          ))}
        </fieldset>
        <label>
          <span>Severity</span>
          <select value={severity} onChange={(e) => set('severity', e.target.value)}>
            <option value="">Any</option>
            {[...SEVERITIES].reverse().map((s) => (
              <option key={s} value={s}>
                {s.charAt(0).toUpperCase() + s.slice(1)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Rule</span>
          <select value={rule} onChange={(e) => set('rule', e.target.value)}>
            <option value="">Any</option>
            {[...parsed.values()].map((r) => (
              <option key={r.id} value={r.id}>
                {r.id} {r.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Assignee</span>
          <select value={owner} onChange={(e) => set('owner', e.target.value)}>
            <option value="">Anyone</option>
            <option value="none">Unassigned</option>
            {ANALYSTS.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        <label className="grow">
          <span>Find</span>
          <input
            type="search"
            value={text}
            placeholder="Name, address or case number"
            onChange={(e) => set('q', e.target.value)}
          />
        </label>
      </form>

      <div className="result-bar">
        <p aria-live="polite">
          Showing {shown.length} of {alerts.length} alerts{detecting ? ' (rules re-running)' : ''}
        </p>
        <div className="result-tools">
          {filtered && (
            <button
              type="button"
              className="btn ghost small"
              onClick={() => {
                latest.current = new URLSearchParams();
                setParams(latest.current, { replace: true });
              }}
            >
              Clear filters
            </button>
          )}
          <button type="button" className="btn small" onClick={exportCsv} disabled={shown.length === 0}>
            <DownloadSimple size={16} aria-hidden="true" /> Export CSV
          </button>
        </div>
      </div>

      {shown.length === 0 ? (
        <Empty title={alerts.length === 0 ? 'The rules raised no alerts' : 'No alert matches these filters'}>
          {alerts.length === 0 ? (
            <p>
              Every rule is disabled or quiet. <Link to="/rules">Check the rules</Link>.
            </p>
          ) : (
            <p>Try All instead of Open, or clear the filters.</p>
          )}
        </Empty>
      ) : (
        <div className="table-wrap">
          <table className="alerts-table">
            <caption className="sr-only">Alerts</caption>
            <thead>
              <tr>
                <th scope="col">Severity</th>
                <th scope="col">Case</th>
                <th scope="col">Alert</th>
                <th scope="col">Entity</th>
                <th scope="col">First seen (ET)</th>
                <th scope="col" className="num">
                  Events
                </th>
                <th scope="col">Status</th>
                <th scope="col">Assignee</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((a) => {
                const t = triage[a.id] ?? INITIAL_TRIAGE;
                return (
                  <tr key={a.id} className={isOpen(t) ? '' : 'closed'}>
                    <td>
                      <SeverityTag severity={a.severity} />
                    </td>
                    <td className="mono nowrap">
                      <Link to={`/alerts/${a.id}`}>{a.id}</Link>
                    </td>
                    <td>
                      <Link to={`/alerts/${a.id}`} className="alert-title">
                        {a.title}
                      </Link>
                      <span className="muted small mono"> {a.ruleId}</span>
                    </td>
                    <td className="nowrap">
                      <KeyLink field={a.groupBy} value={a.key} />
                    </td>
                    <td className="mono nowrap">
                      <When ts={a.first} />
                    </td>
                    <td className="num mono">{a.eventIds.length}</td>
                    <td>
                      <StatusTag status={t.status} resolution={t.resolution} />
                    </td>
                    <td className="nowrap">{t.assignee ?? <span className="muted">Unassigned</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
