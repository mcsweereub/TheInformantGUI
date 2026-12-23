// The company in a few words, worked out from the saved figures and risk flags (no LLM), so it is
// always there and always matches the numbers below it. Any field may be missing.
import { displayName, money, num } from "../../lib/encoding";
import { label, year, type P } from "./parts";

export interface YearChange {
  value: number;
  previous?: number;
  /** Year of the value and of the one before it, e.g. "2025". */
  at: string;
  before?: string;
  /** Fraction, e.g. 0.12; undefined when there is nothing to compare with. */
  ratio?: number;
}

/** The newest known value of a figure, and how it moved from the one before. */
export function latestChange(p: P, field: string): YearChange | null {
  const known = ((p.financials?.periods ?? []) as any[]).filter((x) => typeof x[field] === "number"); // newest first
  if (!known.length) return null;
  const [a, b] = known;
  return {
    value: a[field],
    previous: b?.[field],
    at: year(a.period_end),
    before: b && year(b.period_end),
    ratio: b && b[field] !== 0 ? (a[field] - b[field]) / Math.abs(b[field]) : undefined,
  };
}

export const flagRank = (s: string) => ({ high: 0, warning: 1 })[s] ?? 2;

export function headline(p: P): string {
  const id = p.identity ?? {};
  if (id.dissolved_on) return `Dissolved in ${year(id.dissolved_on)}`;
  if (id.status && id.status !== "active") return label(id.status);

  const moved = latestChange(p, "turnover")?.ratio ?? latestChange(p, "employees")?.ratio;
  const pace =
    moved == null
      ? null
      : moved >= 0.15
        ? "Growing fast"
        : moved >= 0.03
          ? "Growing"
          : moved <= -0.15
            ? "Shrinking fast"
            : moved <= -0.03
              ? "Shrinking"
              : "Holding steady";
  const codes = new Set<string>((p.risk?.flags ?? []).map((f: any) => f.code));
  const result = latestChange(p, "profit_loss") ?? latestChange(p, "profit_before_tax");
  const worry = codes.has("strike_off_notice")
    ? "it may be struck off"
    : codes.has("insolvency_history")
      ? "it has been insolvent before"
      : codes.has("accounts_overdue")
        ? "its accounts are overdue"
        : result && result.value < 0
          ? "it's making a loss"
          : codes.has("negative_net_assets")
            ? "it owes more than it owns"
            : codes.has("accounts_filed_late")
              ? "it files late"
              : null;
  if (pace && worry) return `${pace}, ${moved! < -0.03 ? "and" : "but"} ${worry}`;
  if (worry) return worry.charAt(0).toUpperCase() + worry.slice(1);
  if (pace) return result && result.value > 0 ? `${pace} and profitable` : pace;
  return id.incorporated_on
    ? `On the register since ${year(id.incorporated_on)}`
    : displayName(id.name ?? "This company");
}

/** One sentence on the newest accounts, in plain words. */
export function figuresSentence(p: P): string | null {
  const t = latestChange(p, "turnover");
  const r = latestChange(p, "profit_loss") ?? latestChange(p, "profit_before_tax");
  const e = latestChange(p, "employees");
  const parts: string[] = [];
  if (t) {
    const pct = t.ratio == null ? 0 : Math.round(Math.abs(t.ratio) * 100);
    parts.push(
      t.ratio == null
        ? `Turnover was ${money(t.value)} in ${t.at}`
        : pct === 0
          ? `Turnover was level at ${money(t.value)} in ${t.at}`
          : `Turnover ${t.ratio > 0 ? "rose" : "fell"} ${pct}% to ${money(t.value)} in ${t.at}`,
    );
  }
  if (r) parts.push(`${parts.length ? "it" : "It"} ${r.value < 0 ? "lost" : "made"} ${money(Math.abs(r.value))}`);
  if (!parts.length && e) parts.push(`It had ${num(e.value)} staff in ${e.at}`);
  return parts.length ? `${parts.join(" and ")}.` : null;
}

/** The first sentence or two of a description, for the headline card. */
export function brief(text: string, max = 260): string {
  const t = text.trim().replace(/\s+/g, " ");
  if (t.length <= max) return t;
  const end = t.slice(0, max).match(/^.*[.!?](?=\s)/)?.[0];
  return end && end.length > 60 ? end : `${t.slice(0, max).replace(/\s+\S*$/, "")}…`;
}
