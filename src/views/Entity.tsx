import { MagnifyingGlass } from '@phosphor-icons/react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  DailyBars,
  Empty,
  EventTable,
  Fact,
  IpLink,
  Loading,
  PersonLink,
  SeverityTag,
  StatusTag,
  When,
} from '../components/ui';
import { DAY, formatDay } from '../domain/time';
import { INITIAL_TRIAGE } from '../domain/triage';
import { engine } from '../lib/engine';
import { useStore } from '../state/store';
import type { EntityResult } from '../worker/protocol';

const RECENT = 150;

export default function Entity() {
  const { kind = '', value: raw = '' } = useParams();
  const value = decodeURIComponent(raw);
  const { people, alerts, triage, meta } = useStore();
  const [data, setData] = useState<EntityResult>();
  const [error, setError] = useState<string>();
  const valid = kind === 'user' || kind === 'ip';

  useEffect(() => {
    if (!valid) return;
    let live = true;
    setData(undefined);
    engine
      .call({ type: 'entity', kind: kind as 'user' | 'ip', value, recent: RECENT })
      .then((r) => live && setData(r))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [kind, value, valid]);

  const related = useMemo(
    () =>
      alerts.filter((a) =>
        kind === 'ip' ? a.ips.includes(value) || a.key === value : a.key === value || a.users.includes(value),
      ),
    [alerts, kind, value],
  );

  if (!valid) {
    return (
      <div className="page">
        <h1>This page is not in the case files</h1>
        <p>
          <Link to="/entities">Back to people and addresses</Link>
        </p>
      </div>
    );
  }

  const person = kind === 'user' ? people.get(value) : undefined;
  const p = data?.profile;
  const first = p?.ips[0];
  const title = kind === 'user' ? (person?.name ?? value) : value;
  const searchQ = kind === 'user' ? `user:${value} or target:${value}` : `ip:${value}`;
  const alertDays = new Set(related.map((a) => Math.floor((a.first - (meta?.start ?? 0)) / DAY)));

  return (
    <div className="page entity">
      <nav aria-label="Breadcrumb" className="crumbs">
        <Link to="/entities">Entities</Link> <span aria-hidden="true">/</span>{' '}
        <span>{kind === 'user' ? 'Account' : 'Address'}</span>
      </nav>
      <header className="page-head">
        <h1 className={kind === 'ip' ? 'mono-head' : ''}>{title}</h1>
        {kind === 'user' ? (
          person ? (
            <p className="lede">
              {person.title}, {person.dept}, {person.location}.{' '}
              <span className="mono muted">{person.upn}</span>
              {person.status === 'leaver' && (
                <span className="badge warn">Leaver, last day {person.lastDay}</span>
              )}
              {person.admin && <span className="badge">Admin rights</span>}
            </p>
          ) : (
            <p className="lede">Not in the Cedarline directory.</p>
          )
        ) : (
          first && (
            <p className="lede">
              {[first.city, first.country].filter(Boolean).join(', ')}. {first.isp}, {first.ip_class} network.
            </p>
          )
        )}
      </header>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {!data ? (
        <Loading label="Collecting everything the logs say..." />
      ) : data.total === 0 ? (
        <Empty title={`No events for ${title}`}>
          <p>
            Nothing in the fortnight mentions this {kind === 'user' ? 'account' : 'address'}.{' '}
            <Link to="/entities">Back to people and addresses</Link>.
          </p>
        </Empty>
      ) : (
        <>
          <div className="board-grid">
            <section className="panel" aria-labelledby="profile-title">
              <h2 id="profile-title">Profile</h2>
              <dl className="facts">
                <Fact label="Events">
                  <span className="mono">{data.total.toLocaleString('en-US')}</span>
                </Fact>
                <Fact label="Failures">
                  <span className="mono">{p?.failures}</span>
                </Fact>
                <Fact label="Out of hours">
                  <span className="mono">{p?.offHours}</span>
                </Fact>
                <Fact label="First seen (ET)">
                  {p?.first !== undefined ? <When ts={p.first} /> : 'never'}
                </Fact>
                <Fact label="Last seen (ET)">{p?.last !== undefined ? <When ts={p.last} /> : 'never'}</Fact>
                <Fact label="By source">
                  <span className="mono small">
                    {Object.entries(p?.bySource ?? {})
                      .map(([k, n]) => `${k} ${n}`)
                      .join(', ')}
                  </span>
                </Fact>
              </dl>
              <h3 className="small-head">Events per day</h3>
              <DailyBars
                counts={p?.daily ?? []}
                label={`Events per day for ${title}`}
                highlight={alertDays}
              />
              <div className="daily-axis muted small" aria-hidden="true">
                <span>{meta ? formatDay(meta.start) : ''}</span>
                <span>{meta ? formatDay(meta.end - 1) : ''}</span>
              </div>
              <Link className="btn small" to={`/search?q=${encodeURIComponent(searchQ)}`}>
                <MagnifyingGlass size={16} aria-hidden="true" /> Open in search
              </Link>
            </section>
            <section className="panel" aria-labelledby="alerts-title">
              <h2 id="alerts-title">Alerts</h2>
              {related.length === 0 ? (
                <p className="muted">No alert involves this {kind === 'user' ? 'account' : 'address'}.</p>
              ) : (
                <ul className="tally-list">
                  {related.map((a) => {
                    const t = triage[a.id] ?? INITIAL_TRIAGE;
                    return (
                      <li key={a.id}>
                        <SeverityTag severity={a.severity} />
                        <Link to={`/alerts/${a.id}`}>{a.title}</Link>
                        <StatusTag status={t.status} resolution={t.resolution} />
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          <div className="board-grid">
            {kind === 'user' ? (
              <section className="panel" aria-labelledby="where-title">
                <h2 id="where-title">Where they connect from</h2>
                <div className="table-wrap">
                  <table className="mini-table">
                    <caption className="sr-only">Addresses used by this account</caption>
                    <thead>
                      <tr>
                        <th scope="col">Address</th>
                        <th scope="col">Place</th>
                        <th scope="col">Network</th>
                        <th scope="col" className="num">
                          Events
                        </th>
                        <th scope="col" className="num">
                          Failed
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {p?.ips.slice(0, 12).map((u) => (
                        <tr key={u.ip} className={u.country && u.country !== 'US' ? 'flag' : ''}>
                          <td>
                            <IpLink ip={u.ip} />
                          </td>
                          <td>{[u.city, u.country].filter(Boolean).join(', ')}</td>
                          <td>{u.ip_class}</td>
                          <td className="num mono">{u.count}</td>
                          <td className="num mono">{u.failures}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : (
              <section className="panel" aria-labelledby="who-title">
                <h2 id="who-title">Accounts seen from this address</h2>
                <p className="muted small">{p?.accounts.length} accounts</p>
                <div className="table-wrap">
                  <table className="mini-table">
                    <caption className="sr-only">Accounts seen from this address</caption>
                    <thead>
                      <tr>
                        <th scope="col">Account</th>
                        <th scope="col" className="num">
                          Events
                        </th>
                        <th scope="col" className="num">
                          Failed
                        </th>
                        <th scope="col" className="num">
                          Signed in
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {p?.accounts.slice(0, 50).map((a) => (
                        <tr key={a.user} className={a.successes > 0 && (p?.failures ?? 0) > 10 ? 'flag' : ''}>
                          <td>
                            <PersonLink upn={a.user} />
                          </td>
                          <td className="num mono">{a.count}</td>
                          <td className="num mono">{a.failures}</td>
                          <td className="num mono">{a.successes}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
            <section className="panel" aria-labelledby="dev-title">
              <h2 id="dev-title">Devices and apps</h2>
              <h3 className="small-head">Devices</h3>
              <ul className="plain-list">
                {p?.devices.slice(0, 6).map((d) => (
                  <li key={d.device}>
                    {d.device} <span className="muted mono">{d.count}</span>
                  </li>
                ))}
                {p?.devices.length === 0 && <li className="muted">None recorded</li>}
              </ul>
              <h3 className="small-head">Apps</h3>
              <ul className="plain-list">
                {p?.apps.slice(0, 6).map((d) => (
                  <li key={d.app}>
                    {d.app} <span className="muted mono">{d.count}</span>
                  </li>
                ))}
                {p?.apps.length === 0 && <li className="muted">None recorded</li>}
              </ul>
              <h3 className="small-head">Countries</h3>
              <ul className="plain-list">
                {p?.countries.map((c) => (
                  <li key={c.country}>
                    {c.country} <span className="muted mono">{c.count}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <section className="panel" aria-labelledby="recent-title">
            <h2 id="recent-title">Latest events</h2>
            <p className="muted small">
              The {Math.min(RECENT, data.total)} most recent of {data.total.toLocaleString('en-US')}. Open in
              search for the rest.
            </p>
            <EventTable
              events={data.recent}
              caption={`Latest events for ${title}`}
              showUser={kind === 'ip'}
            />
          </section>
        </>
      )}
    </div>
  );
}
