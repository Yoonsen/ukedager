import { useMemo, useRef, useState } from 'react';
import { formatNumber } from '../format';

export interface LineSeries {
  label: string;
  /** CSS colour, e.g. var(--s1). */
  color: string;
  values: (number | null)[];
}

interface Props {
  title: string;
  years: number[];
  series: LineSeries[];
  yLabel: string;
  digits?: number;
}

const W = 860;
const H = 340;
const M = { top: 16, right: 16, bottom: 30, left: 56 };

function niceTicks(max: number, count = 5): number[] {
  if (max <= 0) return [0];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= raw) ?? raw;
  const ticks: number[] = [];
  let v = 0;
  for (; v < max; v += step) ticks.push(v);
  ticks.push(v);
  return ticks;
}

/** Yearly lines with a crosshair tooltip. One shared y axis. */
export function LineChart({ title, years, series, yLabel, digits = 1 }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const max = useMemo(() => {
    let m = 0;
    for (const s of series) for (const v of s.values) if (v != null && v > m) m = v;
    return m;
  }, [series]);
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1] || 1;
  const x0 = years[0];
  const x1 = years[years.length - 1];
  const sx = (y: number) => M.left + ((y - x0) / Math.max(1, x1 - x0)) * (W - M.left - M.right);
  const sy = (v: number) => H - M.bottom - (v / top) * (H - M.top - M.bottom);
  const yearStep = [1, 2, 5, 10, 20, 25, 50, 100].find((s) => (x1 - x0) / s <= 12) ?? 100;
  const xTicks = years.filter((y) => y % yearStep === 0);

  const path = (vals: (number | null)[]) => {
    let d = '';
    let pen = false;
    vals.forEach((v, i) => {
      if (v == null) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${sx(years[i]).toFixed(1)},${sy(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const yr = Math.round(x0 + ((px - M.left) / (W - M.left - M.right)) * (x1 - x0));
    const i = years.indexOf(Math.min(x1, Math.max(x0, yr)));
    setHover(i >= 0 ? i : null);
  };

  const hx = hover != null ? sx(years[hover]) : 0;
  return (
    <figure className="chart">
      <figcaption>{title}</figcaption>
      <div className="legend">
        {series.map((s) => (
          <span key={s.label} className="legend-item">
            <span className="swatch line" style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
      </div>
      <div className="chart-box">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={title}
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line className="grid" x1={M.left} x2={W - M.right} y1={sy(t)} y2={sy(t)} />
              <text className="tick" x={M.left - 6} y={sy(t) + 4} textAnchor="end">
                {formatNumber(t, t < 10 && top < 10 ? 1 : 0)}
              </text>
            </g>
          ))}
          {xTicks.map((y) => (
            <text key={y} className="tick" x={sx(y)} y={H - M.bottom + 18} textAnchor="middle">
              {y}
            </text>
          ))}
          <text className="axis-label" x={12} y={M.top + 4} transform={`rotate(-90 12 ${M.top + 4})`} textAnchor="end">
            {yLabel}
          </text>
          {series.map((s) => (
            <path key={s.label} d={path(s.values)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />
          ))}
          {hover != null && (
            <g>
              <line className="crosshair" x1={hx} x2={hx} y1={M.top} y2={H - M.bottom} />
              {series.map((s) =>
                s.values[hover] != null ? (
                  <circle
                    key={s.label}
                    cx={hx}
                    cy={sy(s.values[hover] as number)}
                    r={4}
                    fill={s.color}
                    className="marker"
                  />
                ) : null
              )}
            </g>
          )}
        </svg>
        {hover != null && (
          <div className="tooltip" style={{ left: `${(hx / W) * 100}%` }}>
            <strong>{years[hover]}</strong>
            {series
              .map((s) => ({ s, v: s.values[hover] }))
              .sort((a, b) => (b.v ?? -1) - (a.v ?? -1))
              .map(({ s, v }) => (
                <div key={s.label} className="tooltip-row">
                  <span className="swatch" style={{ background: s.color }} />
                  <span>{s.label}</span>
                  <span className="num">{v == null ? '–' : formatNumber(v, digits)}</span>
                </div>
              ))}
          </div>
        )}
      </div>
    </figure>
  );
}
