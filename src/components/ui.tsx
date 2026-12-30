import { useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { technique, techniqueUrl } from '../domain/attack';
import { describeEvent } from '../domain/describe';
import { FIELDS } from '../domain/fields';
import { formatDateTime, formatDay, formatTime } from '../domain/time';
import { RESOLUTION_LABEL, STATUS_LABEL, type Resolution, type TriageStatus } from '../domain/triage';
import type { LogEvent, Severity } from '../domain/types';
import { useStore } from '../state/store';

const SEV_LABEL: Record<Severity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

export function SeverityTag({ severity }: { severity: Severity }) {
  return <span className={`sev sev-${severity}`}>{SEV_LABEL[severity]}</span>;
}

export function StatusTag({ status, resolution }: { status: TriageStatus; resolution?: Resolution }) {
  const label =
    status === 'closed' && resolution
      ? resolution === 'true_positive'
        ? 'Closed: true positive'
        : resolution === 'benign'
          ? 'Closed: benign'
          : 'Closed: false positive'
      : STATUS_LABEL[status];
  return <span className={`status status-${status}${resolution ? ` res-${resolution}` : ''}`}>{label}</span>;
}

export function AttackChip({ id }: { id: string }) {
  const t = technique(id);
  return (
    <a
      className="attack"
      href={techniqueUrl(id)}
      target="_blank"
      rel="noreferrer noopener"
      title={t?.name ?? id}
    >
      <span className="mono">{id}</span>
      {t && <span className="attack-name">{t.name}</span>}
    </a>
  );
}

export function PersonLink({ upn }: { upn: string }) {
  const { nameOf } = useStore();
  return (
    <Link className="entity-link" to={`/entities/user/${encodeURIComponent(upn)}`}>
      {nameOf(upn)}
    </Link>
  );
}

export function IpLink({ ip }: { ip: string }) {
  return (
    <Link className="entity-link mono" to={`/entities/ip/${encodeURIComponent(ip)}`}>
      {ip}
    </Link>
  );
}

/** Link for whatever an alert is grouped by. */
export function KeyLink({ field, value }: { field: string; value: string }) {
  if (field === 'ip') return <IpLink ip={value} />;
  if (field === 'user' || field === 'target') return <PersonLink upn={value} />;
  return <span className="mono">{value}</span>;
}

export function When({ ts, seconds }: { ts: number; seconds?: boolean }) {
  return <time dateTime={new Date(ts).toISOString()}>{formatDateTime(ts, seconds)}</time>;
}

export function Loading({ label }: { label: string }) {
  return (
    <div className="loading" role="status" aria-live="polite">
      <div className="loading-bars" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <p>{label}</p>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <p className="empty-title">{title}</p>
      {children && <div className="empty-body">{children}</div>}
    </div>
  );
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** A table of log events with expandable rows. `marked` events are drawn as evidence. */
export function EventTable({
  events,
  marked,
  onFilter,
  caption,
  showUser = true,
}: {
  events: readonly LogEvent[];
  marked?: ReadonlySet<number>;
  onFilter?: (field: string, value: string, negate: boolean) => void;
  caption: string;
  showUser?: boolean;
}) {
  const { nameOf } = useStore();
  const [open, setOpen] = useState<number | undefined>();
  return (
    <div className="table-wrap">
      <table className="events">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Time (ET)</th>
            <th scope="col">Source</th>
            {showUser && <th scope="col">Account</th>}
            <th scope="col">What happened</th>
            <th scope="col">Address</th>
          </tr>
        </thead>
        <tbody>
          {events.map((e) => {
            const isOpen = open === e.id;
            return (
              <EventRows
                key={e.id}
                e={e}
                isOpen={isOpen}
                marked={marked?.has(e.id) ?? false}
                toggle={() => setOpen(isOpen ? undefined : e.id)}
                text={describeEvent(e, nameOf)}
                showUser={showUser}
                onFilter={onFilter}
              />
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function EventRows({
  e,
  isOpen,
  marked,
  toggle,
  text,
  showUser,
  onFilter,
}: {
  e: LogEvent;
  isOpen: boolean;
  marked: boolean;
  toggle: () => void;
  text: string;
  showUser: boolean;
  onFilter?: (field: string, value: string, negate: boolean) => void;
}) {
  const detailId = useId();
  const cols = showUser ? 5 : 4;
  return (
    <>
      <tr className={`${marked ? 'marked' : ''}${e.result === 'failure' ? ' failed' : ''}`}>
        <td className="mono nowrap">
          <button
            type="button"
            className="row-toggle"
            aria-expanded={isOpen}
            aria-controls={detailId}
            onClick={toggle}
          >
            <span className="sr-only">
              {isOpen ? 'Hide' : 'Show'} details of event {e.id},{' '}
            </span>
            {formatDay(e.ts)} {formatTime(e.ts, true)}
          </button>
        </td>
        <td>
          <span className={`src src-${e.source}`}>{e.source}</span>
        </td>
        {showUser && (
          <td className="nowrap">
            <PersonLink upn={e.user} />
          </td>
        )}
        <td className="what">{text}</td>
        <td className="nowrap">
          {e.ip ? <IpLink ip={e.ip} /> : <span className="muted">none</span>}
          {e.ip_class && <span className={`ipclass ipclass-${e.ip_class}`}>{e.ip_class}</span>}
        </td>
      </tr>
      {isOpen && (
        <tr className="detail-row" id={detailId}>
          <td colSpan={cols}>
            <EventFields e={e} onFilter={onFilter} />
          </td>
        </tr>
      )}
    </>
  );
}

export function EventFields({
  e,
  onFilter,
}: {
  e: LogEvent;
  onFilter?: (field: string, value: string, negate: boolean) => void;
}) {
  const rows = FIELDS.filter((f) => !f.derived || f.name === 'offhours')
    .map((f) => [f.name, f.get(e)] as const)
    .filter(([, v]) => v !== undefined && v !== '');
  return (
    <dl className="fields">
      <div className="field-row">
        <dt>time</dt>
        <dd className="mono">{new Date(e.ts).toISOString()}</dd>
      </div>
      {rows.map(([name, v]) => (
        <div className="field-row" key={name}>
          <dt>{name}</dt>
          <dd className="mono">
            <span className="field-value">{String(v)}</span>
            {onFilter && name !== 'id' && (
              <span className="field-actions">
                <button
                  type="button"
                  className="mini"
                  onClick={() => onFilter(name, String(v), false)}
                  aria-label={`Filter for ${name} ${String(v)}`}
                >
                  +
                </button>
                <button
                  type="button"
                  className="mini"
                  onClick={() => onFilter(name, String(v), true)}
                  aria-label={`Exclude ${name} ${String(v)}`}
                >
                  &minus;
                </button>
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Small bar chart of counts per day (no axes), for entity pages and lists. */
export function DailyBars({
  counts,
  label,
  highlight,
}: {
  counts: readonly number[];
  label: string;
  highlight?: ReadonlySet<number>;
}) {
  const max = Math.max(1, ...counts);
  const w = 8;
  const gap = 3;
  const h = 36;
  return (
    <svg
      className="daily"
      viewBox={`0 0 ${counts.length * (w + gap) - gap} ${h}`}
      role="img"
      aria-label={label}
      preserveAspectRatio="none"
    >
      {counts.map((c, i) => {
        const bh = c === 0 ? 1 : Math.max(2, (c / max) * h);
        return (
          <rect
            key={i}
            x={i * (w + gap)}
            y={h - bh}
            width={w}
            height={bh}
            className={highlight?.has(i) ? 'bar hot' : 'bar'}
          />
        );
      })}
    </svg>
  );
}

export function resolutionText(r: Resolution): string {
  return RESOLUTION_LABEL[r];
}
