import { useState, type ReactNode } from "react";
import { useApi, useLoad } from "../api";
import { money, num } from "../encoding";
import { StatusDot } from "./CompanyList";

// Layout follows "story first, detail on demand": a handful of headline facts (chunking),
// the narrative summary + timeline, then collapsible sections. Every number gets a picture
// (sparkline) next to it (dual coding), and every section shows where it came from.

// In order of preference; only figures the company actually reports are drawn (small
// companies filing "total exemption" accounts have no turnover or profit).
const FIGURES = [
  ["turnover", "Turnover"],
  ["profit_loss", "Profit after tax"],
  ["net_assets", "Net assets"],
  ["cash", "Cash"],
  ["employees", "Employees"],
  ["current_assets", "Current assets"],
  ["equity", "Equity"],
] as const;
const MAX_FIGURES = 4;

export function CompanyCard({ number, onNetwork }: { number: string; onNetwork: () => void }) {
  const api = useApi();
  const { data, error, loading } = useLoad(() => api.company(number), [number]);
  const changes = useLoad(() => api.changes(number), [number]);

  if (error) return <p className="inf-error">{error}</p>;
  if (loading || !data) return <p className="inf-muted">Loading…</p>;
  const p = data.profile;
  const id = p.identity ?? {};
  const periods: any[] = [...(p.financials?.periods ?? [])].reverse(); // oldest first for charts
  const latest = periods.at(-1);
  const chain: any[] = [...(p.ownership?.parents ?? [])].sort((a, b) => a.level - b.level);
  // Same fallback as TheInformant's graph: with no PSC chain, current corporate PSCs are owners.
  const corporatePsc = (p.people?.significant_control ?? []).find((x: any) => !x.ceased_on && String(x.kind ?? "").includes("corporate"));
  const parentName: string | undefined = (chain.find((x) => x.is_ultimate) ?? chain.at(-1))?.name ?? corporatePsc?.name;
  const officers: any[] = (p.people?.officers ?? []).filter((o: any) => !o.resigned_on);
  const filings: any[] = p.filings?.recent ?? [];
  const outdated = !!data.current_schema && p.schema_version !== data.current_schema;
  const flags: any[] = p.risk?.flags ?? [];
  const changeList: any[] = changes.data?.changes?.changes ?? [];

  return (
    <article className="inf-page inf-card">
      <header className="inf-card-head">
        <div>
          <h1>{id.name} <StatusDot status={id.status} /></h1>
          <div className="inf-muted">
            {id.company_number} · {id.company_type ?? "company"} · incorporated {id.incorporated_on ?? "—"}
            {id.website && <> · <a href={id.website} target="_blank" rel="noreferrer">{id.website.replace(/^https?:\/\//, "")}</a></>}
          </div>
        </div>
        <button onClick={onNetwork}>Show in network</button>
      </header>

      {/* 1. Headline facts: deliberately few */}
      <dl className="inf-headline">
        <Fact label="Sector">{(p.classification?.sectors ?? []).slice(0, 2).join(", ") || sic(p.classification?.sic_codes?.[0])}</Fact>
        <Fact label="Owner">{parentName ?? "None recorded"}</Fact>
        <Fact label="Turnover">{money(latest?.turnover)}</Fact>
        <Fact label="Employees">{num(latest?.employees)}</Fact>
        <Fact label="Risk flags">{flags.length ? `${flags.filter((f) => f.severity === "high").length} high / ${flags.length}` : "None"}</Fact>
      </dl>

      {outdated && (
        <aside className="inf-notice">
          Saved by an older version of TheInformant (schema {p.schema_version}; current {data.current_schema}), so some
          sections may be missing. Run a new lookup to bring it up to date.
        </aside>
      )}
      {!periods.length && p.financials?.latest_filing_format === "pdf" && (
        <aside className="inf-notice">The latest accounts are PDF-only, and no figures were read from them (PDF accounts were off or failed for this lookup).</aside>
      )}

      {changeList.length > 0 && (
        <aside className="inf-changes">
          <strong>Since the previous lookup</strong>
          <ul>{changeList.slice(0, 6).map((c, i) => <li key={i}>{c.summary}</li>)}</ul>
        </aside>
      )}

      {/* 2. The story */}
      {(id.description || p.website?.meta_description) && <p className="inf-lede">{id.description ?? p.website.meta_description}</p>}
      {p.history?.length > 0 && (
        <ol className="inf-timeline">
          {p.history.map((m: any, i: number) => (
            <li key={i}><span className="inf-year">{m.year}</span>{m.event}</li>
          ))}
        </ol>
      )}

      {/* 3. Detail on demand */}
      {periods.length > 0 && (
        <Section title="Financials" sources={p.financials?.sources} open>
          <div className="inf-multiples">
            {FIGURES.filter(([key]) => periods.some((x) => x[key] != null)).slice(0, MAX_FIGURES).map(([key, label]) => (
              <Spark key={key} label={label} values={periods.map((x) => x[key] ?? null)} years={periods.map((x) => String(x.period_end).slice(0, 4))} format={key === "employees" ? num : money} />
            ))}
          </div>
          <p className="inf-muted">Figures read via: {[...new Set(periods.map((x) => x.method ?? "ixbrl"))].join(", ")}</p>
        </Section>
      )}

      {flags.length > 0 && (
        <Section title={`Risk (${flags.length})`} sources={p.risk?.sources}>
          <ul className="inf-flags">
            {flags.map((f, i) => (
              <li key={i} className={f.severity}><strong>{f.message}</strong>{f.evidence && <div className="inf-muted">{f.evidence}</div>}</li>
            ))}
          </ul>
        </Section>
      )}

      {p.key_facts?.length > 0 && (
        <Section title="Key facts">
          <ul>{p.key_facts.map((k: any, i: number) => <li key={i}>{k.text}</li>)}</ul>
        </Section>
      )}

      {(p.ownership?.parents?.length ?? 0) > 0 && (
        <Section title="Ownership chain" sources={p.ownership?.sources}>
          <ol className="inf-chain">
            {[...p.ownership.parents].reverse().map((o: any, i: number) => (
              <li key={i}>{o.name}{o.company_number ? ` (${o.company_number})` : ""}</li>
            ))}
            <li><strong>{id.name}</strong></li>
          </ol>
        </Section>
      )}
      {p.products?.length > 0 && (
        <Section title={`Products (${p.products.length})`}>
          <ul className="inf-pills">{p.products.map((x: any, i: number) => <li key={i} title={x.description ?? ""}>{x.name}</li>)}</ul>
        </Section>
      )}

      {filings.length > 0 && (
        <Section title={`Recent filings (${filings.length})`} sources={p.filings?.sources}>
          <ol className="inf-timeline compact">
            {filings.slice(0, 15).map((f, i) => (
              <li key={i}><span className="inf-year">{f.date ?? "—"}</span>{f.description ?? f.type}{f.category && <span className="inf-muted"> · {f.category}</span>}</li>
            ))}
          </ol>
        </Section>
      )}

      {officers.length > 0 && (
        <Section title={`Current officers (${officers.length})`} sources={p.people?.sources}>
          {/* Registry data only, name and role (TheInformant's ground rules). */}
          <ul>{officers.map((o, i) => <li key={i}>{o.name} <span className="inf-muted">· {o.role}{o.appointed_on ? ` since ${String(o.appointed_on).slice(0, 4)}` : ""}</span></li>)}</ul>
        </Section>
      )}

      {(p.tech_stack?.length > 0 || p.locations?.length > 0) && (
        <Section title="Footprint" sources={p.website?.sources}>
          {p.tech_stack?.length > 0 && <><h4>Website technology</h4><ul className="inf-pills">{p.tech_stack.map((t: string) => <li key={t}>{t}</li>)}</ul></>}
          {p.locations?.length > 0 && <><h4>Locations</h4><ul>{p.locations.map((l: any, i: number) => <li key={i}>{[...(l.address_lines ?? []), l.locality, l.postal_code].filter(Boolean).join(", ")} <span className="inf-muted">· {String(l.kind).replace("_", " ")}</span></li>)}</ul></>}
        </Section>
      )}
    </article>
  );
}

const SOURCE_NAMES: Record<string, string> = { companies_house: "Companies House", gleif: "GLEIF", llm_extraction: "LLM", electoral_commission: "Electoral Commission", land_registry: "HM Land Registry", contracts_finder: "Contracts Finder", wikipedia: "Wikipedia", wikidata: "Wikidata", website: "Website" };
const sourceName = (n: string) => SOURCE_NAMES[n] ?? n.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());

const sic = (s?: { code: string; description?: string | null }) => (s ? s.description ?? `SIC ${s.code}` : "—");

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt>{label}</dt><dd>{children}</dd></div>;
}

function Section({ title, sources, open = false, children }: { title: string; sources?: any[]; open?: boolean; children: ReactNode }) {
  const [isOpen, setOpen] = useState(open);
  return (
    <section className="inf-section">
      <button className="inf-section-head" onClick={() => setOpen(!isOpen)} aria-expanded={isOpen}>
        <span>{isOpen ? "▾" : "▸"} {title}</span>
        {sources?.length ? <span className="inf-sources">{[...new Set(sources.map((s) => sourceName(s.name)))].join(" · ")}</span> : null}
      </button>
      {isOpen && <div className="inf-section-body">{children}</div>}
    </section>
  );
}

function Spark({ label, values, years, format }: { label: string; values: (number | null)[]; years: string[]; format: (v?: number | null) => string }) {
  const pts = values.map((v, i) => [i, v] as const).filter((p): p is readonly [number, number] => p[1] != null);
  const last = pts.at(-1)?.[1];
  const W = 160, H = 40;
  let path = "";
  if (pts.length > 1) {
    const ys = pts.map((p) => p[1]);
    const min = Math.min(...ys), max = Math.max(...ys), span = max - min || 1;
    const x = (i: number) => (i / (values.length - 1)) * (W - 8) + 4;
    const y = (v: number) => H - 4 - ((v - min) / span) * (H - 8);
    path = pts.map(([i, v], k) => `${k ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  }
  return (
    <figure className="inf-spark">
      <figcaption>{label}</figcaption>
      <div className="inf-spark-value">{format(last)}</div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label} ${years[0]}–${years.at(-1)}`}>
        {path && <path d={path} fill="none" stroke="currentColor" strokeWidth="2" />}
      </svg>
      <div className="inf-muted inf-spark-range">{years[0]}–{years.at(-1)}</div>
    </figure>
  );
}
