import { displayName } from "../../../lib/encoding";
import { Ext, fmtDate, has, KV, label, money, num, Pills, Section, type P } from "../parts";

/** Why a profile may be thin: surfaced up front instead of leaving blank sections. */
export function profileWarnings(p: P, meta: { current_schema?: string; unreadable_sections?: string[] }): string[] {
  const out: string[] = [];
  const notes: string[] = p.website?.notes ?? [];
  const llmFail = notes.find((n) => /LLM request failed|LLM .*(failed|timed out|error)/i.test(n));
  if (llmFail) {
    const reason = /credit balance is too low/i.test(llmFail)
      ? "your Anthropic credit balance is too low"
      : /timed? ?out/i.test(llmFail)
        ? "the model timed out"
        : "the model returned an error";
    out.push(
      `The LLM step failed (${reason}), so there is no AI summary, products, history or key facts. Re-run with another model (e.g. local qwen3:4b) from Recheck.`,
    );
  } else if (p.website?.url && !p.website?.llm_model && !p.history?.length && !p.products?.length) {
    out.push("This lookup ran without the LLM, so there is no AI summary, products, history or key facts.");
  }
  if (meta.current_schema && p.schema_version !== meta.current_schema)
    out.push(
      `Saved by an older version of TheInformant (schema ${p.schema_version}; current ${meta.current_schema}). Re-run it to fill in newer sections.`,
    );
  if (meta.unreadable_sections?.length)
    out.push(
      `Some saved sections use an old format the app can't read (${meta.unreadable_sections.join(", ")}). They're still in the original JSON.`,
    );
  if (!p.financials?.periods?.length && p.financials?.latest_filing_format === "pdf")
    out.push("The latest accounts are PDF-only and no figures were read from them (PDF accounts were off or failed).");
  return out;
}

/** The best plain-English description available, with where it came from. */
function about(p: P): { text: string; from: string }[] {
  const seen = new Set<string>();
  const out: { text: string; from: string }[] = [];
  const add = (text: string | null | undefined, from: string) => {
    const t = text?.trim();
    if (!t) return;
    const key = t.toLowerCase().slice(0, 80);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ text: t, from });
  };
  // identity.description is the LLM's summary when the LLM ran, otherwise the website's own blurb.
  add(
    p.identity?.description,
    p.website?.llm_model ? `AI summary of the website (${p.website.llm_model})` : "From the company's website",
  );
  add(p.wikipedia?.summary, "Wikipedia");
  add(p.financials?.principal_activities, "Principal activities, from the filed accounts");
  add(p.website?.structured?.description, "The company's website (structured data)");
  add(p.website?.meta_description, "The company's website");
  add(p.wikipedia?.description, "Wikidata");
  return out;
}

export function Overview({ p, changes, onAllChanges }: { p: P; changes: any[]; onAllChanges?: () => void }) {
  const id = p.identity ?? {};
  const w = p.website ?? {};
  const wiki = p.wikipedia ?? {};
  const office = (p.locations ?? []).find((l: any) => l.kind === "registered_office") ?? p.locations?.[0];
  const descriptions = about(p);
  const socials = Object.entries(w.social_links ?? {}) as [string, string][];

  return (
    <div className="inf-tab-grid">
      {changes.length > 0 && (
        <Section
          title="Since the previous lookup"
          count={changes.length}
          wide
          actions={
            onAllChanges && (
              <button className="inf-link inf-small" onClick={onAllChanges}>
                {changes.length > 10 ? `See all ${changes.length} changes` : "Compare lookups"}
              </button>
            )
          }
        >
          <ul className="inf-change-list">
            {changes.slice(0, 10).map((c, i) => (
              <li key={i}>
                <span
                  className={`inf-badge ${c.kind === "removed" ? "warning" : c.kind === "added" ? "new" : "accent"}`}
                >
                  {label(c.kind)}
                </span>{" "}
                <span className="inf-muted">{label(c.section)}</span> {c.summary}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="About" wide sources={p.classification?.sources}>
        {descriptions.length ? (
          <div className="inf-about">
            <p className="inf-lede">{descriptions[0].text}</p>
            <p className="inf-about-from">{descriptions[0].from}</p>
            {descriptions.slice(1).map((d) => (
              <blockquote key={d.from} className="inf-about-more">
                <p>{d.text}</p>
                <footer>{d.from}</footer>
              </blockquote>
            ))}
          </div>
        ) : (
          <p className="inf-muted">No description was found. Re-run the lookup with the website and LLM enabled.</p>
        )}
        <KV
          rows={[
            ["Business model", w.business_model],
            ["Target markets", w.target_markets?.join(", ")],
            ["Sectors", p.classification?.sectors?.join(", ")],
            ["Industries", wiki.industries?.join(", ")],
            [
              "SIC codes",
              (p.classification?.sic_codes ?? [])
                .map((s: any) => `${s.code}${s.description ? ` ${s.description}` : ""}`)
                .join("; "),
            ],
          ]}
        />
        <Pills items={p.classification?.tags} />
      </Section>

      {p.key_facts?.length > 0 && (
        <Section title="Key facts" count={p.key_facts.length}>
          <ul className="inf-facts">
            {p.key_facts.map((k: any, i: number) => (
              <li key={i}>{k.text}</li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="At a glance" sources={id.sources}>
        <KV
          rows={[
            ["Status", label(id.status)],
            ["Company type", id.company_type?.toUpperCase()],
            ["Incorporated", id.incorporated_on && fmtDate(id.incorporated_on)],
            ["Dissolved", id.dissolved_on && fmtDate(id.dissolved_on)],
            ["Jurisdiction", label(id.jurisdiction)],
            ["Founded", wiki.founded ?? w.structured?.founding_date],
            ["Headquarters", wiki.headquarters ?? p.lei?.headquarters],
            [
              "Registered office",
              office &&
                [...(office.address_lines ?? []), office.locality, office.postal_code].filter(Boolean).join(", "),
            ],
            [
              "Employees",
              wiki.employees
                ? `${num(wiki.employees)}${wiki.employees_as_of ? ` (${wiki.employees_as_of})` : ""}`
                : p.financials?.periods?.[0]?.employees && num(p.financials.periods[0].employees),
            ],
            [
              "Latest turnover",
              p.financials?.periods?.[0]?.turnover != null && money(p.financials.periods[0].turnover),
            ],
            ["Stock listings", wiki.stock_listings?.join(", ")],
            ["Parent (per website / Wikidata)", w.structured?.parent_organisation ?? wiki.parent_organisation],
            ["LEI", p.lei?.lei],
            ["VAT number", w.structured?.vat_id],
            ["Charges on record", id.has_charges ? "Yes" : null],
            ["Insolvency history", id.has_insolvency_history ? "Yes" : null],
          ]}
        />
        {id.previous_names?.length > 0 && (
          <>
            <h4>Previous names</h4>
            <ul className="inf-plain">
              {id.previous_names.map((n: any, i: number) => (
                <li key={i}>
                  {displayName(n.name)}{" "}
                  <span className="inf-muted inf-small">
                    {fmtDate(n.effective_from)} to {fmtDate(n.ceased_on)}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </Section>

      {(has(w.url) || has(w.emails) || has(w.phones) || socials.length > 0) && (
        <Section title="Contact & web presence" sources={w.sources}>
          <KV
            rows={[
              ["Website", w.url && <Ext href={w.url}>{w.url.replace(/^https?:\/\//, "").replace(/\/$/, "")}</Ext>],
              [
                "Found via",
                w.discovered_via && `${label(w.discovered_via)}${w.confidence ? ` · ${w.confidence} confidence` : ""}`,
              ],
              ["Email", w.emails?.join(", ")],
              ["Phone", w.phones?.join(", ")],
            ]}
          />
          {socials.length > 0 && (
            <ul className="inf-pills">
              {socials.map(([k, v]) => (
                <li key={k}>
                  <Ext href={v}>{label(k)}</Ext>
                </li>
              ))}
            </ul>
          )}
          {w.verification?.length > 0 && (
            <p className="inf-muted inf-small">Why this site is theirs: {w.verification.join("; ")}</p>
          )}
        </Section>
      )}

      {p.history?.length > 0 && (
        <Section title="Story so far" count={p.history.length} wide>
          <ol className="inf-timeline">
            {p.history.map((m: any, i: number) => (
              <li key={i}>
                <span className="inf-year">{m.year}</span>
                {m.event}
              </li>
            ))}
          </ol>
        </Section>
      )}
    </div>
  );
}
