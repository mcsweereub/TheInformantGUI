import { useState, type KeyboardEvent } from "react";
import { ChartTip, useWidth } from "./hooks";
import { axisFormatter, columnPath, compact, niceTicks, textWidth, type Unit } from "./scale";

export interface TrendPoint {
  /** Short x label (e.g. "2024"). */
  label: string;
  /** Longer label for the tooltip (e.g. "Year ending 31 Mar 2024"). */
  detail?: string;
  value: number | null;
}

/** One measure over time, with a labelled value axis and time axis.
 *  - `column` for amounts over a period (turnover, profit, money awarded in a year);
 *  - `line` for levels at a point in time (cash, net assets, employees).
 *  Hover or arrow keys show each value; the newest value is labelled on the chart. */
export function TrendChart({
  data,
  kind,
  unit,
  color,
  format,
  height = 240,
  label,
}: {
  data: TrendPoint[];
  kind: "line" | "column";
  unit: Unit;
  color: string;
  format: (v: number) => string;
  height?: number;
  label: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const values = data.map((d) => d.value).filter((v): v is number => v != null);
  if (!values.length) return null;

  let lo = Math.min(...values);
  let hi = Math.max(...values);
  // Columns always stand on zero. Lines keep zero in view unless the values sit far above it.
  if (kind === "column" || lo <= 0 || lo < hi * 0.5) {
    lo = Math.min(lo, 0);
    hi = Math.max(hi, 0);
  }
  const ticks = niceTicks(lo, hi, height >= 220 ? 5 : 3);
  const fmtAxis = axisFormatter(ticks, unit);
  const y0 = ticks[0];
  const y1 = ticks.at(-1)!;

  const m = { top: 22, right: 14, bottom: 28, left: 10 + Math.max(...ticks.map((t) => textWidth(fmtAxis(t), 11.5))) };
  const iw = Math.max(40, width - m.left - m.right);
  const ih = height - m.top - m.bottom;
  const band = iw / data.length;
  const cx = (i: number) => m.left + band * (i + 0.5);
  const y = (v: number) => m.top + ih - ((v - y0) / (y1 - y0 || 1)) * ih;
  const base = y(Math.max(y0, Math.min(0, y1)));
  const colW = Math.min(24, band * 0.56);
  // Thin out x labels so they never collide.
  const every = Math.max(1, Math.ceil((Math.max(...data.map((d) => textWidth(d.label, 11.5))) + 12) / band));

  const pts = data.map((d, i) => (d.value == null ? null : ([cx(i), y(d.value)] as const)));
  const segments: string[] = [];
  let seg = "";
  pts.forEach((p) => {
    if (!p) {
      if (seg) segments.push(seg);
      seg = "";
      return;
    }
    seg += `${seg ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`;
  });
  if (seg) segments.push(seg);
  const valid = pts.filter((p): p is readonly [number, number] => p != null);
  const area =
    // the wash shows magnitude, so only when the axis starts at zero
    kind === "line" && valid.length > 1 && y0 <= 0 && y1 >= 0
      ? `M${valid[0][0]},${base}` + valid.map((p) => `L${p[0]},${p[1]}`).join("") + `L${valid.at(-1)![0]},${base}Z`
      : "";
  const lastIdx = data.map((d) => d.value != null).lastIndexOf(true);
  // Label one value on the chart: the newest for a line, the largest for columns.
  const labelIdx =
    kind === "line"
      ? lastIdx
      : data.reduce(
          (best, d, i) => (d.value != null && Math.abs(d.value) > Math.abs(data[best]?.value ?? -1) ? i : best),
          lastIdx,
        );

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const step = e.key === "ArrowLeft" ? -1 : 1;
    setActive((a) => Math.max(0, Math.min(data.length - 1, (a ?? lastIdx) + step)));
  };
  const summary =
    `${label}: ` + data.map((d) => `${d.label} ${d.value == null ? "no figure" : format(d.value)}`).join(", ");
  const act = active != null ? data[active] : null;

  return (
    <div ref={ref} className="inf-chart" style={{ height }}>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={summary}
        tabIndex={0}
        onKeyDown={onKey}
        onFocus={() => setActive(lastIdx)}
        onBlur={() => setActive(null)}
        onPointerLeave={() => setActive(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={m.left}
              x2={m.left + iw}
              y1={y(t)}
              y2={y(t)}
              className={t === 0 ? "inf-chart-zero" : "inf-chart-grid"}
            />
            <text x={m.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="inf-chart-tick">
              {fmtAxis(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) =>
          i % every === (data.length - 1) % every ? (
            <text key={i} x={cx(i)} y={height - 8} textAnchor="middle" className="inf-chart-tick">
              {d.label}
            </text>
          ) : null,
        )}

        {kind === "column" &&
          data.map((d, i) =>
            d.value == null || d.value === 0 ? null : (
              <path
                key={i}
                d={columnPath(cx(i) - colW / 2, colW, base, y(d.value))}
                style={{ fill: color }}
                className={`inf-chart-mark ${active != null && active !== i ? "dim" : ""}`}
              />
            ),
          )}

        {kind === "line" && (
          <>
            {area && <path d={area} style={{ fill: color }} opacity={0.1} />}
            {segments.map((s, i) => (
              <path
                key={i}
                d={s}
                fill="none"
                style={{ stroke: color }}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
            {active != null && (
              <line x1={cx(active)} x2={cx(active)} y1={m.top} y2={m.top + ih} className="inf-chart-cross" />
            )}
            {valid.length <= 16 &&
              pts.map((p, i) =>
                p ? (
                  <circle
                    key={i}
                    cx={p[0]}
                    cy={p[1]}
                    r={i === active || i === lastIdx ? 5 : 4}
                    style={{ fill: color }}
                    className="inf-chart-dot"
                  />
                ) : null,
              )}
          </>
        )}

        {/* one value labelled where it is drawn */}
        {labelIdx >= 0 && active == null && (
          <text
            x={Math.min(cx(labelIdx), m.left + iw - 4)}
            y={
              data[labelIdx].value! < 0 && kind === "column"
                ? y(data[labelIdx].value!) + 16
                : y(data[labelIdx].value!) - 10
            }
            textAnchor={cx(labelIdx) > m.left + iw - 40 ? "end" : "middle"}
            className="inf-chart-label"
          >
            {compact(data[labelIdx].value!, unit)}
          </text>
        )}

        {/* hit areas: the whole band, much bigger than the mark */}
        {data.map((_, i) => (
          <rect
            key={i}
            x={m.left + band * i}
            y={m.top}
            width={band}
            height={ih}
            fill="transparent"
            onPointerEnter={() => setActive(i)}
            onPointerMove={() => setActive(i)}
          />
        ))}
      </svg>
      {act && active != null && (
        <ChartTip x={cx(active)} y={act.value != null ? Math.min(y(act.value), height - 70) - 20 : m.top} width={width}>
          <strong>{act.value == null ? "No figure" : format(act.value)}</strong>
          <span>{act.detail ?? act.label}</span>
        </ChartTip>
      )}
    </div>
  );
}
