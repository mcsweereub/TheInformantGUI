/** A small line for a figure's card: shape only, first and last labels, no axis. The full chart is
 *  in Financials. Zero is kept in view, and drawn when some values are below it. */
export function TrendLine({
  points,
  label,
  format,
}: {
  points: { label: string; value: number }[]; // oldest first
  label: string;
  format: (v: number) => string;
}) {
  const W = 240;
  const H = 56;
  const lo = Math.min(0, ...points.map((p) => p.value));
  const hi = Math.max(0, ...points.map((p) => p.value));
  const x = (i: number) => (i / (points.length - 1)) * W;
  const y = (v: number) => 4 + (H - 8) * (1 - (v - lo) / (hi - lo || 1));
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join("");
  return (
    <span className="inf-trendline">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${label}: ${points.map((p) => `${p.label} ${format(p.value)}`).join(", ")}`}
      >
        <path className="wash" d={`${line}L${W},${y(0)}L0,${y(0)}Z`} />
        {lo < 0 && <path className="zero" d={`M0,${y(0)}H${W}`} />}
        <path className="line" d={line} />
      </svg>
      <span className="inf-trendline-ends">
        <span>{points[0].label}</span>
        <span>{points.at(-1)!.label}</span>
      </span>
    </span>
  );
}
