import { DownloadSimple, MagnifyingGlass } from '@phosphor-icons/react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Histogram } from '../components/Histogram';
import { Empty, EventTable } from '../components/ui';
import { toCsv } from '../domain/csv';
import { FIELDS } from '../domain/fields';
import { addFilter, type QueryError } from '../domain/query';
import type { Facet, Histogram as HistogramData } from '../domain/search';
import { DAY, durationLabel, formatDateTime, formatDay, isoDate } from '../domain/time';
import type { LogEvent } from '../domain/types';
import { downloadText } from '../lib/download';
import { engine } from '../lib/engine';
import { useStore } from '../state/store';

const PAGE = 100;
const EXPORT_MAX = 5000;

const EXAMPLES: { q: string; label: string }[] = [
  { q: 'source:signin result:failure reason:"Invalid password"', label: 'Bad passwords' },
  { q: 'source:signin not country:US', label: 'Sign-ins from abroad' },
  { q: 'ip_class:hosting', label: 'Hosting networks' },
  { q: 'source:admin offhours:true', label: 'Admin work out of hours' },
  { q: 'source:mail action:inbox_rule.create', label: 'New inbox rules' },
  { q: 'source:file action:file.download user_status:leaver', label: 'Downloads by leavers' },
  { q: 'mfa in (push_denied, push_timeout)', label: 'Rejected MFA prompts' },
];

type Results = { total: number; rows: LogEvent[]; histogram: HistogramData; facets: Facet[]; ms: number };

const FACET_LABEL: Record<string, string> = {
  source: 'Source',
  action: 'Action',
  result: 'Result',
  user: 'Account',
  ip: 'Address',
  country: 'Country',
  ip_class: 'Network type',
  app: 'App',
};

function ErrorMark({ q, error }: { q: string; error: QueryError }) {
  const start = Math.min(error.start, q.length);
  const end = Math.max(start, Math.min(error.end, q.length));
  return (
    <div className="query-error" role="alert">
      <p>{error.message}</p>
      {q && (
        <p className="mono error-echo" aria-hidden="true">
          {q.slice(0, start)}
          <mark>{q.slice(start, end) || ' '}</mark>
          {q.slice(end)}
        </p>
      )}
    </div>
  );
}

export default function Search() {
  const { meta, nameOf } = useStore();
  const [params, setParams] = useSearchParams();
  const winStart = meta?.start ?? 0;
  const winEnd = meta?.end ?? 0;
  const q = params.get('q') ?? '';
  const from = Number(params.get('from')) || winStart;
  const to = Number(params.get('to')) || winEnd;
  const [draft, setDraft] = useState(q);
  const [results, setResults] = useState<Results>();
  const [error, setError] = useState<QueryError>();
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const seq = useRef(0);

  useEffect(() => setDraft(q), [q]);

  const run = useCallback(
    async (offset: number) => {
      const mine = ++seq.current;
      if (offset === 0) setBusy(true);
      else setMore(true);
      try {
        const r = await engine.call({ type: 'search', req: { q, from, to, offset, limit: PAGE } });
        if (mine !== seq.current) return;
        if (!r.ok) {
          setError(r.error);
          setResults(undefined);
        } else {
          setError(undefined);
          setResults((prev) =>
            offset === 0 || !prev
              ? { total: r.total, rows: r.rows, histogram: r.histogram, facets: r.facets, ms: r.ms }
              : { ...prev, rows: [...prev.rows, ...r.rows] },
          );
        }
      } finally {
        if (mine === seq.current) {
          setBusy(false);
          setMore(false);
        }
      }
    },
    [q, from, to],
  );

  useEffect(() => {
    void run(0);
  }, [run]);

  const navigate = (next: { q?: string; from?: number; to?: number }) => {
    const p = new URLSearchParams();
    const nq = next.q ?? q;
    const nf = next.from ?? from;
    const nt = next.to ?? to;
    if (nq) p.set('q', nq);
    if (nf !== winStart) p.set('from', String(nf));
    if (nt !== winEnd) p.set('to', String(nt));
    setParams(p);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (draft === q) void run(0);
    else navigate({ q: draft });
  };

  const filter = (field: string, value: string, negate: boolean) =>
    navigate({ q: addFilter(q, field, value, negate) });

  const exportRows = async (kind: 'csv' | 'json') => {
    const r = await engine.call({ type: 'export', q, from, to, max: EXPORT_MAX });
    if (!r.ok) return;
    const name = `cedarline-logs-${isoDate(from)}`;
    if (kind === 'json') {
      downloadText(`${name}.json`, JSON.stringify(r.rows, null, 2), 'application/json');
      return;
    }
    const cols = FIELDS.filter((f) => !f.derived).map((f) => f.name);
    downloadText(
      `${name}.csv`,
      toCsv(
        ['time', ...cols],
        r.rows.map((e) => [
          new Date(e.ts).toISOString(),
          ...cols.map((c) => (e as unknown as Record<string, unknown>)[c]),
        ]),
      ),
    );
  };

  const days: number[] = [];
  for (let t = winStart; t < winEnd; t += DAY) days.push(t);
  const zoomed = from !== winStart || to !== winEnd;

  return (
    <div className="page search">
      <header className="page-head">
        <h1>Search the logs</h1>
        <p className="lede">
          One query language for every source. Results come from a background worker, so the page stays
          responsive while it scans all {meta?.count.toLocaleString('en-US')} events.
        </p>
      </header>

      <form className="query-bar" role="search" onSubmit={submit}>
        <label htmlFor="q" className="query-label">
          Query
        </label>
        <div className="query-row">
          <input
            id="q"
            className="mono"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            spellCheck={false}
            autoComplete="off"
            placeholder="source:signin result:failure not country:US"
            aria-invalid={error ? true : undefined}
            aria-describedby="q-help"
          />
          <button type="submit" className="btn primary">
            <MagnifyingGlass size={16} aria-hidden="true" /> Run
          </button>
        </div>
        <p id="q-help" className="muted small">
          <code>field:value</code>, <code>and</code>, <code>or</code>, <code>not</code>, parentheses,{' '}
          <code>field in (a, b)</code>, wildcards <code>*</code>, numbers <code>hour&gt;=20</code>, or plain
          words.
        </p>
        {error && <ErrorMark q={q} error={error} />}
      </form>

      <div className="examples">
        <span className="muted small">Try</span>
        {EXAMPLES.map((ex) => (
          <button
            key={ex.q}
            type="button"
            className="chip"
            onClick={() => navigate({ q: ex.q })}
            title={ex.q}
          >
            {ex.label}
          </button>
        ))}
      </div>

      <details className="syntax">
        <summary>Fields you can search</summary>
        <dl className="field-ref">
          {FIELDS.map((f) => (
            <div key={f.name}>
              <dt className="mono">{f.name}</dt>
              <dd>
                {f.description}
                {f.derived ? ' (worked out at query time)' : ''}
              </dd>
            </div>
          ))}
        </dl>
      </details>

      <section className="panel" aria-labelledby="volume-title">
        <div className="panel-head">
          <h2 id="volume-title">
            {formatDateTime(from)} to {formatDateTime(to - 1)}
            {results && (
              <span className="muted small"> ({durationLabel(results.histogram.bucketMs)} bars)</span>
            )}
          </h2>
          {zoomed && (
            <button
              type="button"
              className="btn ghost small"
              onClick={() => navigate({ from: winStart, to: winEnd })}
            >
              Whole fortnight
            </button>
          )}
        </div>
        {results ? (
          <Histogram
            start={results.histogram.start}
            bucketMs={results.histogram.bucketMs}
            counts={results.histogram.counts}
            label="Matching events over time"
            onPick={(f, t) => navigate({ from: f, to: t })}
          />
        ) : (
          <div className="skeleton chart" aria-hidden="true" />
        )}
        <div className="day-picker" role="group" aria-label="Zoom to a day">
          {days.map((d) => (
            <button
              key={d}
              type="button"
              className="chip"
              aria-pressed={from === d && to === d + DAY}
              onClick={() => navigate({ from: d, to: d + DAY })}
            >
              {formatDay(d).replace(/^(\w+) (\d+).*/, '$1 $2')}
            </button>
          ))}
        </div>
      </section>

      <div className="search-grid">
        <aside className="facets" aria-label="Top values">
          {results?.facets.map((f) => (
            <section key={f.field} className="facet">
              <h2>
                {FACET_LABEL[f.field] ?? f.field} <span className="muted small mono">{f.distinct}</span>
              </h2>
              {f.values.length === 0 ? (
                <p className="muted small">No values</p>
              ) : (
                <ul>
                  {f.values.map((v) => (
                    <li key={v.value}>
                      <button
                        type="button"
                        className="facet-add"
                        onClick={() => filter(f.field, v.value, false)}
                        title={`Filter for ${f.field}:${v.value}`}
                      >
                        <span className="facet-value">{f.field === 'user' ? nameOf(v.value) : v.value}</span>
                        <span className="mono facet-count">{v.count.toLocaleString('en-US')}</span>
                      </button>
                      <button
                        type="button"
                        className="mini"
                        onClick={() => filter(f.field, v.value, true)}
                        aria-label={`Exclude ${f.field} ${v.value}`}
                      >
                        &minus;
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </aside>
        <section className="results" aria-labelledby="results-title" aria-busy={busy}>
          <div className="result-bar">
            <h2 id="results-title" aria-live="polite">
              {results
                ? `${results.total.toLocaleString('en-US')} event${results.total === 1 ? '' : 's'} matched in ${Math.max(1, Math.round(results.ms))} ms`
                : busy
                  ? 'Searching...'
                  : 'No results'}
            </h2>
            <div className="result-tools">
              <button
                type="button"
                className="btn small"
                disabled={!results?.total}
                onClick={() => void exportRows('csv')}
              >
                <DownloadSimple size={16} aria-hidden="true" /> CSV
              </button>
              <button
                type="button"
                className="btn small"
                disabled={!results?.total}
                onClick={() => void exportRows('json')}
              >
                <DownloadSimple size={16} aria-hidden="true" /> JSON
              </button>
            </div>
          </div>
          {results && results.total > EXPORT_MAX && (
            <p className="muted small">
              Exports hold the first {EXPORT_MAX.toLocaleString('en-US')} matching events, oldest first.
            </p>
          )}
          {results && results.total === 0 && (
            <Empty title="Nothing matched">
              <p>Check the spelling of values, widen the time range, or remove a filter.</p>
            </Empty>
          )}
          {results && results.rows.length > 0 && (
            <>
              <EventTable events={results.rows} caption="Matching events, newest first" onFilter={filter} />
              {results.rows.length < results.total && (
                <button
                  type="button"
                  className="btn ghost load-more"
                  disabled={more}
                  onClick={() => void run(results.rows.length)}
                >
                  {more
                    ? 'Loading...'
                    : `Show ${Math.min(PAGE, results.total - results.rows.length)} more of ${(results.total - results.rows.length).toLocaleString('en-US')}`}
                </button>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
