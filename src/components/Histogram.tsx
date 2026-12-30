import { DAY, formatDateTime, formatDay, localParts } from '../domain/time';

export interface Marker {
  ts: number;
  label: string;
  severity: string;
}

/**
 * Event volume over time as an SVG bar chart. Bars are drawn with SVG attributes rather than inline
 * styles, so the strict style-src CSP holds. Clicking a bar is a mouse shortcut; the day buttons
 * rendered by the caller are the keyboard route.
 */
const isWeekend = (t: number) => {
  const d = localParts(t).weekday;
  return d === 'sat' || d === 'sun';
};

export function Histogram({
  start,
  bucketMs,
  counts,
  markers = [],
  onPick,
  label,
  height = 120,
}: {
  start: number;
  bucketMs: number;
  counts: readonly number[];
  markers?: readonly Marker[];
  onPick?: (from: number, to: number) => void;
  label: string;
  height?: number;
}) {
  const width = 1000;
  const top = 10;
  const axis = 2;
  const plot = height - axis - top;
  const max = Math.max(1, ...counts);
  const bw = width / Math.max(1, counts.length);
  const end = start + counts.length * bucketMs;
  const x = (ts: number) => ((ts - start) / (end - start)) * width;
  const dayTicks: number[] = [];
  if (end - start >= 2 * DAY) {
    for (let t = start; t < end; t += DAY) dayTicks.push(t);
  }
  const total = counts.reduce((a, b) => a + b, 0);
  const peak = counts.indexOf(max);

  return (
    <figure className="histogram">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${label}: ${total.toLocaleString('en-US')} events, busiest bar ${max.toLocaleString('en-US')} around ${formatDay(start + peak * bucketMs)}`}
      >
        {dayTicks.filter(isWeekend).map((t) => (
          <rect key={t} x={x(t)} y={top} width={x(t + DAY) - x(t)} height={plot} className="weekend-band" />
        ))}
        <line x1={0} x2={width} y1={top + plot} y2={top + plot} className="axis" />
        {dayTicks.map((t) => (
          <line key={t} x1={x(t)} x2={x(t)} y1={top} y2={top + plot} className="grid" />
        ))}
        {counts.map((c, i) => {
          if (c === 0) return null;
          const h = Math.max(1.5, (c / max) * plot);
          const from = start + i * bucketMs;
          return (
            <rect
              key={i}
              x={i * bw + bw * 0.12}
              y={top + plot - h}
              width={Math.max(0.8, bw * 0.76)}
              height={h}
              className={onPick ? 'bar pickable' : 'bar'}
              onClick={onPick ? () => onPick(from, from + bucketMs) : undefined}
            >
              <title>{`${c.toLocaleString('en-US')} events`}</title>
            </rect>
          );
        })}
        {markers.map((m, i) => (
          <g key={i} className={`marker sev-${m.severity}`}>
            <line x1={x(m.ts)} x2={x(m.ts)} y1={top - 6} y2={top + plot} />
            <title>{m.label}</title>
          </g>
        ))}
      </svg>
      {dayTicks.length > 0 ? (
        <div className="hist-days" aria-hidden="true">
          {dayTicks.map((t) => (
            <span key={t}>{formatDay(t).replace(/^(\w+) (\d+).*/, '$1 $2')}</span>
          ))}
        </div>
      ) : (
        <div className="hist-days ends" aria-hidden="true">
          <span>{formatDateTime(start)}</span>
          <span>{formatDateTime(end)}</span>
        </div>
      )}
    </figure>
  );
}
