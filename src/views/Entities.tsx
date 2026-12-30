import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Empty, IpLink, PersonLink, SeverityTag } from '../components/ui';
import type { Alert } from '../domain/detect';
import { isOpen } from '../domain/triage';
import { SEVERITY_RANK, type Severity } from '../domain/types';
import { useStore } from '../state/store';

interface Tally {
  open: number;
  total: number;
  worst?: Severity;
}

function tally(
  alerts: readonly Alert[],
  triage: ReturnType<typeof useStore>['triage'],
  keyOf: (a: Alert) => string[],
) {
  const m = new Map<string, Tally>();
  for (const a of alerts) {
    for (const k of new Set(keyOf(a))) {
      const t = m.get(k) ?? { open: 0, total: 0 };
      t.total++;
      if (isOpen(triage[a.id])) t.open++;
      if (!t.worst || SEVERITY_RANK[a.severity] > SEVERITY_RANK[t.worst]) t.worst = a.severity;
      m.set(k, t);
    }
  }
  return m;
}

export default function Entities() {
  const { meta, alerts, triage } = useStore();
  const [q, setQ] = useState('');
  const [ip, setIp] = useState('');
  const navigate = useNavigate();
  const people = useMemo(() => meta?.people ?? [], [meta]);

  // A spray alert names every account it tried, so only count the account each alert is about.
  const byUser = useMemo(
    () => tally(alerts, triage, (a) => (a.groupBy === 'ip' ? [] : [a.key])),
    [alerts, triage],
  );
  const byIp = useMemo(
    () => tally(alerts, triage, (a) => (a.groupBy === 'ip' ? [a.key] : a.ips)),
    [alerts, triage],
  );

  const flagged = [...byUser.entries()].sort((a, b) => b[1].open - a[1].open || b[1].total - a[1].total);
  const ips = [...byIp.entries()].sort((a, b) => b[1].open - a[1].open || b[1].total - a[1].total);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return people;
    return people.filter((p) =>
      [p.name, p.upn, p.dept, p.location, p.title, p.status].join(' ').toLowerCase().includes(needle),
    );
  }, [people, q]);

  const goIp = (e: FormEvent) => {
    e.preventDefault();
    const v = ip.trim();
    if (v) navigate(`/entities/ip/${encodeURIComponent(v)}`);
  };

  return (
    <div className="page">
      <header className="page-head">
        <h1>People and addresses</h1>
        <p className="lede">
          Every account in the directory and every address that appears in an alert. Open one to see
          everything the logs say about it.
        </p>
      </header>

      <div className="board-grid">
        <section className="panel" aria-labelledby="flagged-title">
          <h2 id="flagged-title">Accounts at the centre of an alert</h2>
          {flagged.length === 0 ? (
            <p className="muted">No account is the subject of an alert.</p>
          ) : (
            <ul className="tally-list">
              {flagged.map(([upn, t]) => (
                <li key={upn}>
                  {t.worst && <SeverityTag severity={t.worst} />}
                  <PersonLink upn={upn} />
                  <span className="muted small">
                    {t.open} open of {t.total}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="panel" aria-labelledby="ips-title">
          <h2 id="ips-title">Addresses in alerts</h2>
          <ul className="tally-list">
            {ips.slice(0, 14).map(([addr, t]) => (
              <li key={addr}>
                {t.worst && <SeverityTag severity={t.worst} />}
                <IpLink ip={addr} />
                <span className="muted small">
                  {t.open} open of {t.total}
                </span>
              </li>
            ))}
          </ul>
          <form className="inline-form" onSubmit={goIp} role="search" aria-label="Look up an address">
            <label>
              <span>Look up an address</span>
              <input
                className="mono"
                value={ip}
                onChange={(e) => setIp(e.target.value)}
                placeholder="203.0.113.77"
              />
            </label>
            <button type="submit" className="btn small">
              Open
            </button>
          </form>
        </section>
      </div>

      <section className="panel" aria-labelledby="dir-title">
        <div className="panel-head">
          <h2 id="dir-title">Directory</h2>
          <label className="inline-field">
            <span>Filter</span>
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Name, department, clinic"
            />
          </label>
        </div>
        <p className="muted small" aria-live="polite">
          {shown.length} of {people.length} accounts
        </p>
        {shown.length === 0 ? (
          <Empty title="Nobody matches">
            <p>Try a department such as Billing, or a clinic such as Durham.</p>
          </Empty>
        ) : (
          <div className="table-wrap">
            <table className="dir-table">
              <caption className="sr-only">Directory</caption>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Account</th>
                  <th scope="col">Title</th>
                  <th scope="col">Department</th>
                  <th scope="col">Location</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((p) => (
                  <tr key={p.upn}>
                    <td>
                      <Link to={`/entities/user/${encodeURIComponent(p.upn)}`}>{p.name}</Link>
                    </td>
                    <td className="mono small">{p.upn.split('@')[0]}</td>
                    <td>{p.title}</td>
                    <td>{p.dept}</td>
                    <td>{p.location}</td>
                    <td>
                      {p.status === 'leaver' ? (
                        <span className="badge warn">Leaver, last day {p.lastDay}</span>
                      ) : p.kind !== 'staff' ? (
                        <span className="badge">{p.kind}</span>
                      ) : (
                        'Active'
                      )}
                      {p.admin && <span className="badge">Admin</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
