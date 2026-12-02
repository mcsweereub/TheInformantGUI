import { useState, type ReactNode } from "react";
import { ChartTip, useWidth } from "./hooks";
import { textWidth } from "./scale";

export interface Period {
  id: string;
  label: string;
  start: Date;
  end: Date;
  /** Short text after the bar (e.g. the value). */
  note?: string;
  tip: ReactNode;
}

const ROW = 30;
const BAR = 12;

/** Date ranges on a shared time axis (e.g. how long each contract runs), with a "today" line so
 *  what's live and what has ended reads at a glance. Ended periods are drawn lighter. */
export function PeriodChart({ periods, color, label }: { periods: Period[]; color: string; label: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<string | null>(null);
  if (!periods.length) return null;

  const now = new Date();
  const t0 = Math.min(...periods.map((p) => p.start.getTime()));
  const t1 = Math.max(...periods.map((p) => p.end.getTime()), now.getTime());
  const y0 = new Date(t0).getFullYear();
  const y1 = new Date(t1).getFullYear() + 1;
  const left = Math.min(260, Math.max(...periods.map((p) => textWidth(p.label, 12.5))) + 16);
  const right = Math.max(56, ...periods.map((p) => textWidth(p.note ?? "", 12) + 12));
  const top = 8;
  const height = top + periods.length * ROW + 30;
  const iw = Math.max(80, width - left - right);
  const x = (t: number) =>
    left + ((t - new Date(y0, 0, 1).getTime()) / (new Date(y1, 0, 1).getTime() - new Date(y0, 0, 1).getTime())) * iw;
  const span = y1 - y0;
  const stepYears = span <= 8 ? 1 : span <= 16 ? 2 : 5;
  const years: number[] = [];
  for (let yr = y0; yr <= y1; yr += stepYears) years.push(yr);
  const short = (s: string) => (s.length > 38 ? s.slice(0, 37) + "…" : s);
  const act = periods.find((p) => p.id === active);
  const actIndex = periods.findIndex((p) => p.id === active);

  return (
    <div ref={ref} className="inf-chart" style={{ height }} onPointerLeave={() => setActive(null)}>
      <svg width={width} height={height} role="img" aria-label={label}>
        {years.map((yr) => (
          <g key={yr}>
            <line
              x1={x(new Date(yr, 0, 1).getTime())}
              x2={x(new Date(yr, 0, 1).getTime())}
              y1={top}
              y2={height - 24}
              className="inf-chart-grid"
            />
            <text x={x(new Date(yr, 0, 1).getTime())} y={height - 8} textAnchor="middle" className="inf-chart-tick">
              {yr}
            </text>
          </g>
        ))}
        {periods.map((p, i) => {
          const cy = top + i * ROW + ROW / 2;
          const xs = x(p.start.getTime());
          const xe = Math.max(xs + BAR, x(p.end.getTime()));
          const ended = p.end < now;
          return (
            <g
              key={p.id}
              tabIndex={0}
              onPointerEnter={() => setActive(p.id)}
              onFocus={() => setActive(p.id)}
              onBlur={() => setActive(null)}
              className={active && active !== p.id ? "inf-period dim" : "inf-period"}
            >
              <rect x={0} y={cy - ROW / 2} width={width} height={ROW} fill="transparent" />
              <text x={left - 10} y={cy} dy="0.32em" textAnchor="end" className="inf-chart-cat">
                <title>{p.label}</title>
                {short(p.label)}
              </text>
              <rect
                x={xs}
                y={cy - BAR / 2}
                width={xe - xs}
                height={BAR}
                rx={BAR / 2}
                style={{ fill: color }}
                opacity={ended ? 0.4 : 1}
              />
              {p.note && (
                <text x={xe + 6} y={cy} dy="0.32em" className="inf-chart-label">
                  {p.note}
                </text>
              )}
            </g>
          );
        })}
        <line x1={x(now.getTime())} x2={x(now.getTime())} y1={top - 4} y2={height - 24} className="inf-chart-today" />
        <text x={x(now.getTime()) + 4} y={top + 4} className="inf-chart-tick">
          Today
        </text>
      </svg>
      {act && (
        <ChartTip x={x(act.start.getTime())} y={top + actIndex * ROW + ROW} width={width}>
          {act.tip}
        </ChartTip>
      )}
    </div>
  );
}
