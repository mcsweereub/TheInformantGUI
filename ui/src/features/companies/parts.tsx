// Building blocks shared by the company profile tabs. Every block hides itself when it has
// nothing to show, so tabs only contain what the profile actually holds.
import { useState, type ReactNode } from "react";
import { money, num } from "../../lib/encoding";
import { safeUrl } from "../../lib/safe-url";

export type P = any; // a saved profile: any schema version, so every field is optional

const SOURCE_NAMES: Record<string, string> = {
  companies_house: "Companies House",
  gleif: "GLEIF",
  llm_extraction: "LLM",
  electoral_commission: "Electoral Commission",
  land_registry: "HM Land Registry",
  contracts_finder: "Contracts Finder",
  wikipedia: "Wikipedia",
  wikidata: "Wikidata",
  website: "Website",
  news: "News",
  web_search: "Web search",
  bing: "Bing News",
  gdelt: "GDELT",
  guardian: "The Guardian",
};
export const sourceName = (n: string) => SOURCE_NAMES[n] ?? sentence(n.replaceAll("_", " "));
export const sentence = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const LABELS: Record<string, string> = {
  ixbrl: "iXBRL",
  ocr: "OCR",
  annual_report: "Annual report",
  pdf: "PDF",
  llp: "LLP",
  plc: "PLC",
  ltd: "Ltd",
};
export const label = (s?: string | null) =>
  s ? (LABELS[s] ?? sentence(s.replaceAll("_", " ").replaceAll("-", " "))) : "";

/** Register order "HUDSON, Laura Louise" -> "Laura Louise Hudson" (display only). */
export function personName(n?: string | null): string {
  const m = /^([^,]+),\s*(.+)$/.exec(n ?? "");
  if (!m) return n ?? "";
  const surname =
    m[1] === m[1].toUpperCase() ? m[1].toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (c) => c.toUpperCase()) : m[1];
  return `${m[2]} ${surname}`;
}

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
export function fmtDate(v?: string | null): string {
  if (!v) return "—";
  const d = new Date(v.length === 10 ? `${v}T12:00:00` : v);
  return Number.isNaN(d.getTime()) ? v : DATE.format(d);
}
export const year = (v?: string | null) => (v ? String(v).slice(0, 4) : "");

export const has = (v: unknown): boolean =>
  v != null &&
  v !== "" &&
  v !== 0 &&
  v !== false &&
  !(Array.isArray(v) && v.length === 0) &&
  !(typeof v === "object" && !Array.isArray(v) && Object.keys(v as object).length === 0);

/** A titled block. `sources` shows where the data came from (provenance on every section). */
export function Section({
  title,
  count,
  sources,
  actions,
  children,
  wide,
}: {
  title: string;
  count?: number;
  sources?: { name: string }[];
  actions?: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <section className={`inf-sec ${wide ? "wide" : ""}`}>
      <header className="inf-sec-head">
        <h3>
          {title}
          {count != null && <span className="inf-sec-count">{count}</span>}
        </h3>
        <span className="inf-grow" />
        {sources?.length ? (
          <span className="inf-sources">{[...new Set(sources.map((s) => sourceName(s.name)))].join(" · ")}</span>
        ) : null}
        {actions}
      </header>
      <div className="inf-sec-body">{children}</div>
    </section>
  );
}

/** Label/value pairs; empty values are skipped. */
export function KV({ rows }: { rows: [string, ReactNode][] }) {
  const shown = rows.filter(([, v]) => has(v) && v !== "—");
  if (!shown.length) return null;
  return (
    <dl className="inf-kv inf-kv-grid">
      {shown.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Horizontal bars for counts or amounts by category: one hue, value labelled, hover title. */
export function BarList({
  data,
  format = num,
  max = 8,
  unit,
  color,
}: {
  data: Record<string, number> | [string, number][];
  format?: (v: number) => string;
  max?: number;
  unit?: string;
  /** bar colour (default: the accent) */
  color?: string;
}) {
  const [all, setAll] = useState(false);
  const rows = (Array.isArray(data) ? data : Object.entries(data))
    .filter(([, v]) => typeof v === "number")
    .sort((a, b) => b[1] - a[1]);
  if (!rows.length) return null;
  const top = Math.max(...rows.map((r) => r[1])) || 1;
  const shown = all ? rows : rows.slice(0, max);
  return (
    <div className="inf-bars">
      {shown.map(([k, v]) => (
        <div key={k} className="inf-bar-row" title={`${k}: ${format(v)}${unit ? ` ${unit}` : ""}`}>
          <span className="inf-bar-label">{k}</span>
          <span className="inf-bar-track">
            <span
              className="inf-bar-fill"
              style={{ width: `${Math.max(2, (v / top) * 100)}%`, ...(color ? { background: color } : {}) }}
            />
          </span>
          <span className="inf-bar-value">{format(v)}</span>
        </div>
      ))}
      {rows.length > max && (
        <button className="inf-link inf-small" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${rows.length}`}
        </button>
      )}
    </div>
  );
}

export function Pills({ items }: { items?: (string | null | undefined)[] }) {
  const xs = (items ?? []).filter(Boolean) as string[];
  if (!xs.length) return null;
  return (
    <ul className="inf-pills">
      {xs.map((x) => (
        <li key={x}>{x}</li>
      ))}
    </ul>
  );
}

export function Ext({ href, children }: { href?: string | null; children: ReactNode }) {
  // Scraped links are only rendered when they are plain web/mail links (see lib/safe-url).
  const safe = safeUrl(href);
  return safe ? (
    <a href={safe} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ) : (
    <>{children}</>
  );
}

/** A table that shows the first rows and expands. */
export function Table<T>({
  rows,
  cols,
  initial = 10,
  empty,
}: {
  rows: T[];
  cols: [string, (r: T) => ReactNode, string?][];
  initial?: number;
  empty?: string;
}) {
  const [all, setAll] = useState(false);
  if (!rows?.length) return empty ? <p className="inf-muted inf-small">{empty}</p> : null;
  const shown = all ? rows : rows.slice(0, initial);
  return (
    <div className="inf-dtable-wrap">
      <table className="inf-dtable">
        <thead>
          <tr>
            {cols.map(([h, , cls]) => (
              <th key={h} className={cls}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((r, i) => (
            <tr key={i}>
              {cols.map(([h, f, cls]) => (
                <td key={h} className={cls}>
                  {f(r) ?? "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > initial && (
        <button className="inf-link inf-small inf-table-more" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${rows.length}`}
        </button>
      )}
    </div>
  );
}

export function Notes({ notes }: { notes?: string[] }) {
  if (!notes?.length) return null;
  return (
    <ul className="inf-notes">
      {notes.map((n, i) => (
        <li key={i}>{n}</li>
      ))}
    </ul>
  );
}

export function Stat({ label: l, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="inf-stat" title={hint}>
      <div className="inf-stat-label">{l}</div>
      <div className="inf-stat-value">{value}</div>
    </div>
  );
}

export { money, num };
