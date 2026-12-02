// Shared chart arithmetic: clean axis ticks and the number styles axes use.

/** Round tick values covering [min, max]: steps of 1, 2 or 5 × 10^n. */
export function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const f = raw / mag;
  const step = (f >= 7.5 ? 10 : f >= 3.5 ? 5 : f >= 1.5 ? 2 : 1) * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.abs(v) < step / 1e6 ? 0 : Number(v.toPrecision(12)));
  return out;
}

const GBP_COMPACT = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "GBP",
  notation: "compact",
  maximumFractionDigits: 1,
});
const GBP_WHOLE = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });
const NUM_COMPACT = new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 });
const NUM_WHOLE = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });

export type Unit = "money" | "count";

/** One label style per axis: values in full below 10,000, compact (£2.5M, 12K) above. */
export function axisFormatter(ticks: number[], unit: Unit): (v: number) => string {
  const big = ticks.some((t) => Math.abs(t) >= 10_000);
  const f = unit === "money" ? (big ? GBP_COMPACT : GBP_WHOLE) : big ? NUM_COMPACT : NUM_WHOLE;
  return (v) => (v < 0 ? "−" + f.format(-v) : f.format(v));
}

/** Compact value for direct labels (£2.5M, 1.2K, 840). */
export function compact(v: number, unit: Unit): string {
  const f = unit === "money" ? GBP_COMPACT : NUM_COMPACT;
  return (v < 0 ? "−" : "") + f.format(Math.abs(v));
}

/** Rough text width (px) for laying out axis labels before they render. */
export const textWidth = (s: string, size = 12) => s.length * size * 0.58;

/** Path for a column with a 4px rounded data end and a square baseline end. */
export function columnPath(x: number, w: number, base: number, top: number, r = 4): string {
  const h = Math.abs(base - top);
  const rr = Math.min(r, w / 2, h);
  if (top <= base) {
    // grows up
    return `M${x},${base}V${top + rr}Q${x},${top} ${x + rr},${top}H${x + w - rr}Q${x + w},${top} ${x + w},${top + rr}V${base}Z`;
  }
  // grows down (a negative value)
  return `M${x},${base}V${top - rr}Q${x},${top} ${x + rr},${top}H${x + w - rr}Q${x + w},${top} ${x + w},${top - rr}V${base}Z`;
}
