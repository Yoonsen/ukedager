import { useState } from 'react';
import { formatNumber } from '../format';
import { WEEKDAY_NAMES, WEEKDAY_SHORT } from '../weekdays';

export interface BarSeries {
  label: string;
  color: string;
  /** Per weekday: value and 95 % interval. */
  values: { v: number; lo: number; hi: number; count: number }[];
}

interface Props {
  title: string;
  series: BarSeries[];
  yLabel: string;
}

const W = 860;
const H = 320;
const M = { top: 16, right: 12, bottom: 30, left: 56 };

function niceMax(max: number): { top: number; ticks: number[] } {
  if (max <= 0) return { top: 1, ticks: [0, 1] };
  const raw = max / 5;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= raw) ?? raw;
  const ticks: number[] = [];
  let v = 0;
  for (; v < max; v += step) ticks.push(v);
  ticks.push(v);
  return { top: v, ticks };
}

/** Grouped bars: weekdays on the x axis, one bar per word, with 95 % Poisson intervals. */
export function WeekBarChart({ title, series, yLabel }: Props) {
  const [hover, setHover] = useState<{ s: number; d: number } | null>(null);
  let max = 0;
  for (const s of series) for (const x of s.values) max = Math.max(max, x.hi);
  const { top, ticks } = niceMax(max);
  const groupW = (W - M.left - M.right) / 7;
  const gap = 2;
  const barW = Math.min(48, (groupW * 0.78) / Math.max(1, series.length));
  const sy = (v: number) => H - M.bottom - (v / top) * (H - M.top - M.bottom);
  const digits = top < 10 ? 2 : 1;

  return (
    <figure className="chart">
      <figcaption>{title}</figcaption>
      {series.length > 1 && (
        <div className="legend">
          {series.map((s) => (
            <span key={s.label} className="legend-item">
              <span className="swatch" style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
      )}
      <div className="chart-box">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title} onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line className="grid" x1={M.left} x2={W - M.right} y1={sy(t)} y2={sy(t)} />
              <text className="tick" x={M.left - 6} y={sy(t) + 4} textAnchor="end">
                {formatNumber(t, top < 10 ? 1 : 0)}
              </text>
            </g>
          ))}
          <text className="axis-label" x={12} y={M.top + 4} transform={`rotate(-90 12 ${M.top + 4})`} textAnchor="end">
            {yLabel}
          </text>
          {WEEKDAY_SHORT.map((name, d) => {
            const gx = M.left + d * groupW;
            const inner = series.length * barW;
            const bx0 = gx + (groupW - inner) / 2;
            return (
              <g key={name}>
                <text className="tick day-tick" x={gx + groupW / 2} y={H - M.bottom + 18} textAnchor="middle">
                  {name}
                </text>
                {series.map((s, si) => {
                  const x = s.values[d];
                  const bx = bx0 + si * barW + gap / 2;
                  const bw = barW - gap;
                  const y = sy(x.v);
                  const h = H - M.bottom - y;
                  const r = Math.min(4, bw / 2, h);
                  const cx = bx + bw / 2;
                  return (
                    <g key={s.label} onMouseEnter={() => setHover({ s: si, d })}>
                      <rect className="hit" x={bx} y={M.top} width={bw} height={H - M.top - M.bottom} />
                      <path
                        d={`M${bx},${H - M.bottom}V${y + r}Q${bx},${y} ${bx + r},${y}H${bx + bw - r}Q${bx + bw},${y} ${bx + bw},${y + r}V${H - M.bottom}Z`}
                        fill={s.color}
                        opacity={hover && (hover.s !== si || hover.d !== d) ? 0.55 : 1}
                      />
                      <line className="errbar" x1={cx} x2={cx} y1={sy(x.lo)} y2={sy(x.hi)} />
                      <line className="errbar" x1={cx - 3} x2={cx + 3} y1={sy(x.hi)} y2={sy(x.hi)} />
                      <line className="errbar" x1={cx - 3} x2={cx + 3} y1={sy(x.lo)} y2={sy(x.lo)} />
                    </g>
                  );
                })}
              </g>
            );
          })}
          <line className="baseline" x1={M.left} x2={W - M.right} y1={H - M.bottom} y2={H - M.bottom} />
        </svg>
        {hover && (
          <div className="tooltip" style={{ left: `${((M.left + (hover.d + 0.5) * groupW) / W) * 100}%` }}>
            <strong>
              {series[hover.s].label}, {WEEKDAY_NAMES[hover.d]}
            </strong>
            <div className="tooltip-row">
              <span>Per million ord</span>
              <span className="num">{formatNumber(series[hover.s].values[hover.d].v, digits)}</span>
            </div>
            <div className="tooltip-row">
              <span>95 %-intervall</span>
              <span className="num">
                {formatNumber(series[hover.s].values[hover.d].lo, digits)}–
                {formatNumber(series[hover.s].values[hover.d].hi, digits)}
              </span>
            </div>
            <div className="tooltip-row">
              <span>Treff</span>
              <span className="num">{formatNumber(series[hover.s].values[hover.d].count)}</span>
            </div>
          </div>
        )}
      </div>
    </figure>
  );
}
