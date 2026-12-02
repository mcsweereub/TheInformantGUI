import { useApi, useLoad } from "../../../api/client";
import type { Place } from "../../../api/types";
import { UkMap, type MapPoint } from "../../../lib/charts";
import { BarList, fmtDate, has, KV, label, money, Notes, num, Pills, Section, Stat, Table, type P } from "../parts";

export function hasRecords(p: P) {
  return has(p.lei?.lei) || p.property?.found > 0 || has(p.property?.group) || has(p.domain?.name);
}

export function Records({ p }: { p: P }) {
  const lei = p.lei ?? {};
  const pr = p.property ?? {};
  const dm = p.domain ?? {};

  return (
    <div className="inf-tab-grid">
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
          {pr.found > 0 && has(pr.items) && <PropertyMap number={p.identity?.company_number} />}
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

const PROPERTY = "var(--inf-e-property)";

/** Titles placed by postcode. Freehold = solid dot, leasehold = hollow, both at one place = ringed. */
function PropertyMap({ number }: { number?: string }) {
  const api = useApi();
  const { data, error, loading } = useLoad(() => (number ? api.places(number) : Promise.resolve(null)), [number]);
  if (!number) return null;
  if (loading) return <p className="inf-muted inf-small">Placing the titles on the map…</p>;
  if (error || !data) return <p className="inf-muted inf-small">The map couldn't be drawn: {error}</p>;

  const groups = new Map<string, Place[]>();
  for (const pt of data.points) groups.set(pt.postcode, [...(groups.get(pt.postcode) ?? []), pt]);
  const points: MapPoint[] = [...groups.entries()].map(([pc, xs]) => {
    const free = xs.filter((x) => /free/i.test(x.tenure ?? "")).length;
    const style = free === xs.length ? "fill" : free === 0 ? "ring" : "both";
    return {
      id: pc,
      lat: xs[0].lat,
      lon: xs[0].lon,
      count: xs.length,
      style,
      tip: (
        <>
          <strong>
            {xs.length} title{xs.length > 1 ? "s" : ""} · {pc}
          </strong>
          <ul>
            {xs.slice(0, 5).map((x) => (
              <li key={x.title_number}>
                {x.address ?? x.title_number}
                <br />
                {[x.tenure, x.title_number, x.price_paid != null && money(x.price_paid)].filter(Boolean).join(" · ")}
              </li>
            ))}
            {xs.length > 5 && <li>and {xs.length - 5} more</li>}
          </ul>
        </>
      ),
    };
  });
  const k = (cls: string, text: string) => (
    <li>
      <span className={`inf-key-dot ${cls}`} style={{ ["--k" as string]: PROPERTY }} /> {text}
    </li>
  );
  return (
    <figure className="inf-figure">
      <figcaption>
        <span>
          <span className="inf-figure-title">Where the titles are</span>
          <span className="inf-figure-note">
            {" "}
            · {data.points.length} of {data.titles} placed by postcode
            {data.unplaced > 0 ? " (the others have no postcode, or one that couldn’t be placed)" : ""}
          </span>
        </span>
        <ul className="inf-keys">
          {k("", "Freehold")}
          {k("ring", "Leasehold")}
          {k("both", "Both at one postcode")}
        </ul>
      </figcaption>
      {points.length > 0 ? (
        <UkMap points={points} color={PROPERTY} label={`Map of ${data.points.length} land titles`} />
      ) : (
        <p className="inf-muted inf-small">None of the titles has a postcode that could be placed.</p>
      )}
      {data.error && <p className="inf-muted inf-small">{data.error}</p>}
      <p className="inf-muted inf-small">
        Locations from postcodes.io (ONS open data). Dot size = titles at that postcode.
      </p>
    </figure>
  );
}
