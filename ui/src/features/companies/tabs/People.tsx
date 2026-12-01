import { useState } from "react";
import { displayName } from "../../../lib/encoding";
import { fmtDate, has, KV, label, Notes, personName, Section, Table, type P } from "../parts";

// Registry data only, kept minimal (TheInformant's ground rules): names, roles and dates.

export function hasPeople(p: P) {
  return (
    has(p.people?.officers) ||
    has(p.people?.significant_control) ||
    has(p.ownership?.parents) ||
    has(p.related_companies?.companies) ||
    has(p.lei?.direct_parent) ||
    has(p.lei?.subsidiaries)
  );
}

const natures = (xs?: string[]) =>
  (xs ?? []).map((n) => label(n).replace(/ (\d+) to (\d+) percent/, " $1–$2%")).join("; ");

export function People({ p, onOpen }: { p: P; onOpen: (n: string) => void }) {
  const officers: any[] = p.people?.officers ?? [];
  const current = officers.filter((o) => !o.resigned_on);
  const former = officers
    .filter((o) => o.resigned_on)
    .sort((a, b) => (b.resigned_on ?? "").localeCompare(a.resigned_on ?? ""));
  const [showFormer, setShowFormer] = useState(false);
  const chain: any[] = [...(p.ownership?.parents ?? [])].sort((a, b) => b.level - a.level); // top first
  const pscs: any[] = p.people?.significant_control ?? [];
  const lei = p.lei ?? {};
  const name = displayName(p.identity?.name ?? "");

  return (
    <div className="inf-tab-grid">
      {(chain.length > 0 || pscs.some((x) => String(x.kind).includes("corporate"))) && (
        <Section title="Ownership chain" sources={p.ownership?.sources}>
          <ol className="inf-chain-v">
            {chain.map((o, i) => (
              <li key={i}>
                <div className="inf-chain-name">
                  {o.company_number ? (
                    <button className="inf-link" onClick={() => onOpen(o.company_number)}>
                      {displayName(o.name)}
                    </button>
                  ) : (
                    displayName(o.name)
                  )}
                  {o.is_ultimate && <span className="inf-badge accent">ultimate parent</span>}
                </div>
                <div className="inf-muted inf-small">
                  {[o.company_number, o.legal_form, o.country_registered, natures(o.natures_of_control)]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              </li>
            ))}
            {!chain.length &&
              pscs
                .filter((x) => !x.ceased_on && String(x.kind).includes("corporate"))
                .map((x, i) => (
                  <li key={i}>
                    <div className="inf-chain-name">{displayName(x.name)}</div>
                    <div className="inf-muted inf-small">{natures(x.natures_of_control)}</div>
                  </li>
                ))}
            <li className="self">
              <div className="inf-chain-name">
                <strong>{name}</strong>
              </div>
            </li>
          </ol>
          <Notes notes={p.ownership?.notes} />
        </Section>
      )}

      {pscs.length > 0 && (
        <Section title="Persons with significant control" count={pscs.length} sources={p.people?.sources}>
          <Table
            rows={pscs}
            cols={[
              [
                "Name",
                (r: any) => (
                  <>
                    {displayName(r.name)}
                    {r.ceased_on && <span className="inf-badge"> ceased</span>}
                  </>
                ),
              ],
              ["Type", (r: any) => label(r.kind)],
              ["Control", (r: any) => natures(r.natures_of_control)],
              ["Notified", (r: any) => fmtDate(r.notified_on)],
            ]}
          />
        </Section>
      )}

      {officers.length > 0 && (
        <Section
          title="Officers"
          count={current.length}
          sources={p.people?.sources}
          actions={
            former.length > 0 && (
              <button className="inf-link inf-small" onClick={() => setShowFormer(!showFormer)}>
                {showFormer ? "Hide" : "Show"} {former.length} former
              </button>
            )
          }
        >
          <Table
            rows={current}
            initial={15}
            cols={[
              ["Name", (r: any) => personName(r.name)],
              ["Role", (r: any) => label(r.role)],
              ["Appointed", (r: any) => fmtDate(r.appointed_on)],
            ]}
          />
          {showFormer && (
            <>
              <h4>Former officers</h4>
              <Table
                rows={former}
                cols={[
                  ["Name", (r: any) => personName(r.name)],
                  ["Role", (r: any) => label(r.role)],
                  ["Served", (r: any) => `${fmtDate(r.appointed_on)} – ${fmtDate(r.resigned_on)}`],
                ]}
              />
            </>
          )}
        </Section>
      )}

      {has(p.related_companies?.companies) && (
        <Section
          title="Companies sharing officers"
          count={p.related_companies.companies.length}
          sources={p.related_companies.sources}
        >
          <Table
            rows={p.related_companies.companies}
            cols={[
              [
                "Company",
                (r: any) => (
                  <>
                    {displayName(r.name)} <span className="inf-muted inf-small">{r.company_number}</span>
                  </>
                ),
              ],
              ["Status", (r: any) => label(r.status)],
              ["Shared officers", (r: any) => r.shared_officers?.map(personName).join(", ")],
            ]}
          />
          <Notes notes={p.related_companies.notes} />
        </Section>
      )}

      {(lei.direct_parent || lei.ultimate_parent || has(lei.subsidiaries)) && (
        <Section title="Group (LEI register)" sources={lei.sources}>
          <KV
            rows={[
              [
                "Direct parent",
                lei.direct_parent &&
                  `${lei.direct_parent.name}${lei.direct_parent.country ? ` (${lei.direct_parent.country})` : ""}`,
              ],
              [
                "Ultimate parent",
                lei.ultimate_parent &&
                  `${lei.ultimate_parent.name}${lei.ultimate_parent.country ? ` (${lei.ultimate_parent.country})` : ""}`,
              ],
              ["No parent reported because", label(lei.parent_exception)],
              ["Subsidiaries", lei.subsidiaries_total || null],
            ]}
          />
          <Table
            rows={lei.subsidiaries ?? []}
            cols={[
              ["Subsidiary", (r: any) => r.name],
              ["Country", (r: any) => r.country],
              ["Company no.", (r: any) => r.company_number],
            ]}
          />
        </Section>
      )}
    </div>
  );
}
