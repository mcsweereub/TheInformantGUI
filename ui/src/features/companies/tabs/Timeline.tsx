import { useMemo, useState } from "react";
import { money } from "../../../lib/encoding";
import { Ext, fmtDate, label, type P } from "../parts";

// Everything dated in the profile on one line. Event types use the validated categorical
// palette in fixed order (light/dark steps in styles.css); each event also carries its type
// as text, so colour is never the only cue.
const KINDS = {
  history: "Milestones",
  filing: "Filings",
  capital: "Capital & charges",
  funding: "Funding",
  news: "News",
  public: "Contracts & donations",
  property: "Property",
} as const;
type Kind = keyof typeof KINDS;

interface Ev {
  date: string;
  kind: Kind;
  text: string;
  detail?: string;
  url?: string | null;
  approx?: boolean;
}

export function timelineEvents(p: P): Ev[] {
  const ev: Ev[] = [];
  const push = (date: string | null | undefined, kind: Kind, text: string, extra: Partial<Ev> = {}) => {
    if (date) ev.push({ date: String(date), kind, text, ...extra });
  };
  const id = p.identity ?? {};
  push(id.incorporated_on, "history", "Incorporated");
  push(id.dissolved_on, "history", "Dissolved");
  for (const n of id.previous_names ?? []) push(n.ceased_on, "history", `Renamed from ${n.name}`);
  for (const m of p.history ?? []) push(m.year ? `${m.year}-01-01` : null, "history", m.event, { approx: true });
  for (const f of p.filings?.recent ?? [])
    push(f.date, "filing", sentenceCase(f.description ?? f.type ?? "Filing"), {
      detail: label(f.category),
      url: f.document_url,
    });
  for (const c of p.capital?.events ?? [])
    push(c.event_date ?? c.filed_on, "capital", `${label(c.kind)} of shares`, {
      detail: c.description ?? c.form,
      url: c.document_url,
    });
  for (const c of p.charges?.items ?? []) {
    push(c.created_on, "capital", `Charge created${c.lenders?.length ? ` (${c.lenders.join(", ")})` : ""}`, {
      detail: c.classification,
    });
    push(c.satisfied_on, "capital", `Charge satisfied${c.lenders?.length ? ` (${c.lenders.join(", ")})` : ""}`);
  }
  for (const r of p.funding?.rounds ?? [])
    push(r.year ? `${r.year}-01-01` : null, "funding", `${r.round ?? "Funding"}${r.amount ? `: ${r.amount}` : ""}`, {
      detail: r.investors?.join(", "),
      approx: true,
    });
  for (const n of p.news?.items ?? [])
    if (n.relevant !== false) push(n.published_at, "news", n.title, { detail: n.publisher, url: n.url });
  for (const c of p.public_contracts?.items ?? [])
    push(c.awarded_on ?? c.start, "public", `Contract: ${c.title}`, {
      detail: [c.buyer, c.value != null ? money(c.value) : null].filter(Boolean).join(" · "),
      url: c.url,
    });
  for (const d of p.political_donations?.items ?? [])
    push(d.accepted_on, "public", `Donation to ${d.recipient}: ${money(d.value)}`, {
      detail: d.donation_type,
      url: d.url,
    });
  for (const t of p.property?.items ?? [])
    push(t.owner_since, "property", `Registered owner of ${t.address ?? t.title_number}`, {
      detail: [label(t.tenure), t.price_paid != null ? money(t.price_paid) : null].filter(Boolean).join(" · "),
    });
  push(p.domain?.first_archived, "history", `Website first archived (${p.domain?.name ?? "domain"})`);
  return ev.sort((a, b) => b.date.localeCompare(a.date));
}

const sentenceCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function Timeline({ p }: { p: P }) {
  const all = useMemo(() => timelineEvents(p), [p]);
  const present = useMemo(() => (Object.keys(KINDS) as Kind[]).filter((k) => all.some((e) => e.kind === k)), [all]);
  const [off, setOff] = useState<Set<Kind>>(new Set());
  const shown = all.filter((e) => !off.has(e.kind));
  const byYear = new Map<string, Ev[]>();
  for (const e of shown) byYear.set(e.date.slice(0, 4), [...(byYear.get(e.date.slice(0, 4)) ?? []), e]);
  const toggle = (k: Kind) =>
    setOff((s) => {
      const n = new Set(s);
      n.has(k) ? n.delete(k) : n.add(k);
      return n;
    });

  if (!all.length) return <p className="inf-muted">Nothing dated in this profile yet.</p>;
  return (
    <div>
      <div className="inf-net-filters">
        <span className="inf-muted inf-small">Show</span>
        {present.map((k) => (
          <button
            key={k}
            className={`inf-chip inf-edge-chip ${off.has(k) ? "off" : ""}`}
            aria-pressed={!off.has(k)}
            onClick={() => toggle(k)}
          >
            <i className={`inf-kind-dot k-${k}`} /> {KINDS[k]}{" "}
            <span className="inf-muted">{all.filter((e) => e.kind === k).length}</span>
          </button>
        ))}
      </div>
      <div className="inf-tl">
        {[...byYear.entries()].map(([y, evs]) => (
          <section key={y} className="inf-tl-year">
            <h3 className="inf-tl-year-label">{y}</h3>
            <ol>
              {evs.map((e, i) => (
                <li key={i} className={`k-${e.kind}`}>
                  <span className="inf-tl-date">{e.approx ? "" : fmtDate(e.date).replace(/ \d{4}$/, "")}</span>
                  <span className="inf-tl-body">
                    <span className="inf-tl-kind">{KINDS[e.kind]}</span>
                    <Ext href={e.url}>{e.text}</Ext>
                    {e.detail && <span className="inf-muted inf-small"> · {e.detail}</span>}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
    </div>
  );
}
