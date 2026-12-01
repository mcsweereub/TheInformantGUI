import { moneyFull } from "../../../lib/encoding";
import {
  BarList,
  Ext,
  fmtDate,
  has,
  KV,
  label,
  money,
  Notes,
  num,
  Pills,
  Section,
  Stat,
  Table,
  type P,
} from "../parts";

export function hasRecords(p: P) {
  return (
    has(p.lei?.lei) ||
    p.political_donations?.found > 0 ||
    has(p.political_donations?.group) ||
    has(p.political_donations?.accounts_statement) ||
    p.property?.found > 0 ||
    has(p.property?.group) ||
    has(p.domain?.name)
  );
}

export function Records({ p }: { p: P }) {
  const lei = p.lei ?? {};
  const pd = p.political_donations ?? {};
  const pr = p.property ?? {};
  const dm = p.domain ?? {};

  return (
    <div className="inf-tab-grid">
      {(pd.found > 0 || has(pd.group) || pd.accounts_statement) && (
        <Section title="Political donations" count={pd.found} sources={pd.sources} wide>
          {pd.found > 0 && (
            <div className="inf-stats">
              <Stat label="Donations" value={num(pd.found)} />
              <Stat label="Total" value={money(pd.total_value)} hint={moneyFull(pd.total_value)} />
              <Stat label="Period" value={`${fmtDate(pd.first_donation)} – ${fmtDate(pd.last_donation)}`} />
            </div>
          )}
          {has(pd.by_recipient) && (
            <>
              <h4>By recipient</h4>
              <BarList data={pd.by_recipient} format={(v) => money(v)} />
            </>
          )}
          <Table
            rows={pd.items ?? []}
            initial={8}
            cols={[
              ["Accepted", (r: any) => fmtDate(r.accepted_on)],
              [
                "Recipient",
                (r: any) => (
                  <>
                    {r.recipient}
                    {r.accounting_unit && <span className="inf-muted inf-small"> · {r.accounting_unit}</span>}
                  </>
                ),
              ],
              ["Type", (r: any) => [r.donation_type, r.nature].filter(Boolean).join(" · ")],
              ["Value", (r: any) => money(r.value), "num"],
            ]}
          />
          {has(pd.group) && (
            <>
              <h4>Group companies</h4>
              <Table
                rows={pd.group}
                cols={[
                  ["Company", (r: any) => `${r.name} (${label(r.relation)})`],
                  ["Donations", (r: any) => num(r.found), "num"],
                  ["Total", (r: any) => money(r.total_value), "num"],
                ]}
              />
            </>
          )}
          {pd.accounts_statement && (
            <blockquote className="inf-about-more">
              <p>{pd.accounts_statement}</p>
              <footer>
                Statement in the accounts{" "}
                {pd.accounts_statement_url && <Ext href={pd.accounts_statement_url}>(source)</Ext>}
              </footer>
            </blockquote>
          )}
          <Notes notes={pd.notes} />
        </Section>
      )}

      {(pr.found > 0 || has(pr.group)) && (
        <Section title="Property (HM Land Registry)" count={pr.found} sources={pr.sources} wide>
          {pr.found > 0 && (
            <div className="inf-stats">
              <Stat label="Titles" value={num(pr.found)} />
              <Stat label="Freehold" value={num(pr.freehold)} />
              <Stat label="Leasehold" value={num(pr.leasehold)} />
              {pr.total_price_paid != null && (
                <Stat
                  label="Recorded prices"
                  value={money(pr.total_price_paid)}
                  hint={`${pr.priced_titles} titles have a price`}
                />
              )}
              {pr.first_acquired && (
                <Stat label="Acquired" value={`${fmtDate(pr.first_acquired)} – ${fmtDate(pr.last_acquired)}`} />
              )}
            </div>
          )}
          {has(pr.regions) && (
            <>
              <h4>Titles by region</h4>
              <BarList data={pr.regions} />
            </>
          )}
          <Table
            rows={pr.items ?? []}
            initial={8}
            cols={[
              ["Title", (r: any) => r.title_number],
              [
                "Address",
                (r: any) => (
                  <>
                    {r.address}
                    {r.postcode && <span className="inf-muted inf-small"> {r.postcode}</span>}
                    {r.multiple_addresses && <span className="inf-muted inf-small"> (+more)</span>}
                  </>
                ),
              ],
              ["Tenure", (r: any) => r.tenure],
              ["Owner since", (r: any) => fmtDate(r.owner_since)],
              ["Price paid", (r: any) => (r.price_paid != null ? money(r.price_paid) : "—"), "num"],
            ]}
          />
          {has(pr.group) && (
            <>
              <h4>Group companies' property</h4>
              <Table
                rows={pr.group}
                cols={[
                  ["Company", (r: any) => `${r.name} (${label(r.relation)}${r.country ? `, ${r.country}` : ""})`],
                  ["Titles", (r: any) => num(r.titles), "num"],
                  ["Freehold / leasehold", (r: any) => `${r.freehold} / ${r.leasehold}`, "num"],
                ]}
              />
            </>
          )}
          <p className="inf-muted inf-small">
            {[pr.dataset && `Data: ${pr.dataset}`, pr.data_as_of && `as of ${fmtDate(pr.data_as_of)}`]
              .filter(Boolean)
              .join(" ")}
          </p>
          <Notes notes={pr.notes} />
        </Section>
      )}

      {lei.lei && (
        <Section title="Legal Entity Identifier" sources={lei.sources}>
          <KV
            rows={[
              ["LEI", lei.lei],
              ["Legal name", lei.legal_name],
              ["Other names", lei.other_names?.join(", ")],
              ["Entity status", label(lei.entity_status?.toLowerCase())],
              ["Registration", label(lei.registration_status?.toLowerCase())],
              ["First registered", lei.first_registered && fmtDate(lei.first_registered)],
              ["Next renewal", lei.next_renewal && fmtDate(lei.next_renewal)],
              ["Headquarters", lei.headquarters],
              ["Securities (ISIN)", lei.isins?.join(", ")],
              ["BIC", lei.bic?.join(", ")],
            ]}
          />
          <Notes notes={lei.notes} />
        </Section>
      )}

      {dm.name && (
        <Section title="Domain & email setup" sources={dm.sources}>
          <KV
            rows={[
              ["Domain", dm.name],
              ["Email provider", dm.email_provider],
              [
                "Archived on the web",
                dm.first_archived && `${fmtDate(dm.first_archived)} – ${fmtDate(dm.last_archived)}`,
              ],
            ]}
          />
          {has(dm.email_services) && (
            <>
              <h4>Allowed to send its email</h4>
              <Pills items={dm.email_services} />
            </>
          )}
          {has(dm.verified_services) && (
            <>
              <h4>Verified services</h4>
              <Pills items={dm.verified_services} />
            </>
          )}
          {has(dm.email_security) && (
            <>
              <h4>Email security</h4>
              <Pills items={dm.email_security} />
            </>
          )}
          {has(dm.subdomains) && (
            <>
              <h4>Subdomains</h4>
              <Pills items={dm.subdomains.slice(0, 30)} />
            </>
          )}
          {has(dm.other_domains) && (
            <>
              <h4>Other domains on its certificates</h4>
              <Pills items={dm.other_domains.slice(0, 30)} />
            </>
          )}
          <Notes notes={dm.notes} />
        </Section>
      )}
    </div>
  );
}
