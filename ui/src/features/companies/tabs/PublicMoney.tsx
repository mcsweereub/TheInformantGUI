import { PeriodChart, Sankey, TrendChart, type Period, type SankeyLink, type SankeyNode } from "../../../lib/charts";
import { moneyFull } from "../../../lib/encoding";
import { BarList, Ext, fmtDate, has, label, money, Notes, num, Section, Stat, Table, year, type P } from "../parts";

// Money between the company and the public sphere: contracts it won from public bodies, and
// political donations it (or its group) made. Colours follow the network encoding: contracts in
// the public-body colour, donations in the politics colour.
const CONTRACT = "var(--inf-c-public)";
const POLITICS = "var(--inf-c-party)";
const MAX_RECIPIENTS = 8;

export function hasPublicMoney(p: P) {
  const pd = p.political_donations ?? {};
  return p.public_contracts?.found > 0 || pd.found > 0 || has(pd.group) || has(pd.accounts_statement);
}

export function PublicMoney({ p }: { p: P }) {
  const pc = p.public_contracts ?? {};
  const pd = p.political_donations ?? {};
  return (
    <div className="inf-tab-grid">
      {pc.found > 0 && <Contracts pc={pc} />}
      {(pd.found > 0 || has(pd.group) || pd.accounts_statement) && <Donations pd={pd} name={p.identity?.name} />}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// contracts

function Contracts({ pc }: { pc: any }) {
  const items: any[] = pc.items ?? [];
  const capped = items.length < (pc.found ?? 0);
  const byYear = sumByYear(
    items,
    (c) => c.awarded_on,
    (c) => c.value,
  );
  const periods: Period[] = items
    .filter((c) => c.start && c.end)
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0))
    .slice(0, 12)
    .sort((a, b) => String(a.start).localeCompare(String(b.start)))
    .map((c, i) => ({
      id: `${i}-${c.title}`,
      label: c.buyer ?? c.title,
      start: new Date(c.start),
      end: new Date(c.end),
      note: c.value != null ? money(c.value) : undefined,
      tip: (
        <>
          <strong>{c.value != null ? moneyFull(c.value) : "Value not stated"}</strong>
          <span>{c.title}</span>
          <span>
            {c.buyer} · {fmtDate(c.start)} – {fmtDate(c.end)}
            {c.suppliers > 1 ? ` · shared with ${c.suppliers - 1} other supplier${c.suppliers > 2 ? "s" : ""}` : ""}
          </span>
        </>
      ),
    }));
  const total = items.reduce((s, c) => s + (c.value ?? 0), 0);

  return (
    <Section title="Public sector contracts" count={pc.found} sources={pc.sources} wide>
      <div className="inf-stats">
        <Stat label="Awards found" value={num(pc.found)} />
        {total > 0 && <Stat label="Value of listed awards" value={money(total)} hint={moneyFull(total)} />}
        {pc.sole_supplier_value != null && (
          <Stat
            label="Won alone"
            value={money(pc.sole_supplier_value)}
            hint="Total of awards where it was the only supplier (frameworks excluded)"
          />
        )}
      </div>

      <div className="inf-chart-grid-2">
        {byYear.length > 1 && (
          <figure className="inf-figure">
            <figcaption>
              <span>
                <span className="inf-figure-title">Value awarded by year</span>
                <span className="inf-figure-note">
                  {" "}
                  · by award date{capped ? `, ${items.length} listed awards` : ""}
                </span>
              </span>
            </figcaption>
            <TrendChart
              data={byYear.map(([y, v]) => ({ label: y, detail: `Awarded in ${y}`, value: v }))}
              kind="column"
              unit="money"
              color={CONTRACT}
              format={moneyFull}
              label="Contract value awarded by year"
            />
          </figure>
        )}
        {has(pc.top_buyers) && (
          <figure className="inf-figure">
            <figcaption>
              <span>
                <span className="inf-figure-title">Biggest buyers</span>
                <span className="inf-figure-note"> · number of awards</span>
              </span>
            </figcaption>
            <BarList data={pc.top_buyers} color={CONTRACT} />
          </figure>
        )}
      </div>

      {periods.length > 0 && (
        <figure className="inf-figure">
          <figcaption>
            <span>
              <span className="inf-figure-title">When the largest contracts run</span>
              <span className="inf-figure-note"> · top {periods.length} by value, by buyer</span>
            </span>
            <ul className="inf-keys">
              <li>
                <span className="inf-key-bar" style={{ ["--k" as string]: CONTRACT }} /> Running
              </li>
              <li>
                <span className="inf-key-bar faded" style={{ ["--k" as string]: CONTRACT }} /> Ended
              </li>
            </ul>
          </figcaption>
          <PeriodChart periods={periods} color={CONTRACT} label="Contract periods of the largest contracts" />
        </figure>
      )}

      <h4>All listed awards</h4>
      <Table
        rows={items}
        initial={8}
        cols={[
          ["Awarded", (r: any) => fmtDate(r.awarded_on)],
          ["Contract", (r: any) => <Ext href={r.url}>{r.title}</Ext>],
          ["Buyer", (r: any) => r.buyer],
          ["Runs", (r: any) => (r.start || r.end ? `${fmtDate(r.start)} – ${fmtDate(r.end)}` : "—")],
          ["Value", (r: any) => (r.value != null ? money(r.value) : "—"), "num"],
        ]}
      />
      <Notes notes={pc.notes} />
    </Section>
  );
}

// ---------------------------------------------------------------------------------------------
// donations

function Donations({ pd, name }: { pd: any; name?: string }) {
  const flows = donationFlows(pd, name ?? "This company");
  const items: any[] = [...(pd.items ?? []), ...(pd.group ?? []).flatMap((g: any) => g.items ?? [])];
  const own: any[] = pd.items ?? [];
  const byYear = sumByYear(
    own,
    (d) => d.accepted_on,
    (d) => d.value,
  );
  const capped = own.length < (pd.found ?? 0);
  const people = new Set(items.filter((d) => d.to_individual).map((d) => d.recipient)).size;

  return (
    <Section title="Political donations" count={pd.found} sources={pd.sources} wide>
      {pd.found > 0 && (
        <div className="inf-stats">
          <Stat label="Donations" value={num(pd.found)} />
          <Stat label="Total" value={money(pd.total_value)} hint={moneyFull(pd.total_value)} />
          <Stat label="Period" value={`${year(pd.first_donation)} – ${year(pd.last_donation)}`} />
          {people > 0 && <Stat label="To individual politicians" value={num(people)} />}
        </div>
      )}

      {flows && flows.recipients > 1 && (
        <figure className="inf-figure">
          <figcaption>
            <span>
              <span className="inf-figure-title">Where the money went</span>
              <span className="inf-figure-note">
                {" "}
                · {flows.donors > 1 ? "donor → " : ""}kind of recipient → recipient, band width = amount
              </span>
            </span>
          </figcaption>
          <Sankey
            nodes={flows.nodes}
            links={flows.links}
            format={money}
            linkColor={POLITICS}
            label="Political donations by kind of recipient and recipient"
          />
        </figure>
      )}

      {byYear.length > 1 && (
        <figure className="inf-figure">
          <figcaption>
            <span>
              <span className="inf-figure-title">Donated by year</span>
              <span className="inf-figure-note">
                {" "}
                · by date accepted{capped ? `, from the ${own.length} listed donations` : ""}
              </span>
            </span>
          </figcaption>
          <TrendChart
            data={byYear.map(([y, v]) => ({ label: y, detail: `Accepted in ${y}`, value: v }))}
            kind="column"
            unit="money"
            color={POLITICS}
            format={moneyFull}
            label="Political donations by year"
            height={220}
          />
        </figure>
      )}

      <h4>All listed donations</h4>
      <Table
        rows={own}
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
          ["Kind", (r: any) => r.recipient_type],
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
  );
}

/** Donor -> kind of recipient -> recipient, from the complete per-recipient totals (the item
 *  lists are capped). The largest recipients are shown by name, the rest as "Other recipients". */
function donationFlows(pd: any, name: string) {
  const donors: { id: string; label: string; totals: Record<string, number> }[] = [];
  if (has(pd.by_recipient)) donors.push({ id: "d:self", label: name, totals: pd.by_recipient });
  for (const g of pd.group ?? [])
    if (has(g.by_recipient)) donors.push({ id: `d:${g.company_number}`, label: g.name, totals: g.by_recipient });
  if (!donors.length) return null;

  const kindOf = new Map<string, string>();
  for (const d of [...(pd.items ?? []), ...(pd.group ?? []).flatMap((g: any) => g.items ?? [])])
    if (d.recipient && d.recipient_type && !kindOf.has(d.recipient))
      kindOf.set(d.recipient, tidyKind(d.recipient_type));

  const totals = new Map<string, number>();
  for (const d of donors)
    for (const [r, v] of Object.entries(d.totals)) totals.set(r, (totals.get(r) ?? 0) + Number(v || 0));
  const named = new Set(
    [...totals.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_RECIPIENTS)
      .map(([r]) => r),
  );
  const recipientId = (r: string) => (named.has(r) ? `r:${r}` : "r:other");
  const kindId = (r: string) => `k:${kindOf.get(r) ?? "Other"}`;

  const add = (m: Map<string, number>, key: string, v: number) => m.set(key, (m.get(key) ?? 0) + v);
  const dk = new Map<string, number>();
  const kr = new Map<string, number>();
  for (const d of donors)
    for (const [r, v] of Object.entries(d.totals)) {
      add(dk, `${d.id}|${kindId(r)}`, Number(v || 0));
      add(kr, `${kindId(r)}|${recipientId(r)}`, Number(v || 0));
    }
  const links: SankeyLink[] = [...dk, ...kr].map(([k, value]) => {
    const [source, target] = k.split("|");
    return { source, target, value };
  });

  const sum = (m: Map<string, number>, pred: (k: string) => boolean) =>
    [...m].filter(([k]) => pred(k)).reduce((s, [, v]) => s + v, 0);
  const kinds = [...new Set([...dk.keys()].map((k) => k.split("|")[1]))].sort(
    (a, b) => sum(dk, (k) => k.endsWith(`|${b}`)) - sum(dk, (k) => k.endsWith(`|${a}`)),
  );
  const recipients = [...named].sort((a, b) => totals.get(b)! - totals.get(a)!);
  const otherCount = totals.size - named.size;
  const nodes: SankeyNode[] = [
    ...donors.map((d) => ({ id: d.id, label: d.label, column: 0, color: "var(--inf-c-company)" })),
    ...kinds.map((k) => ({ id: k, label: k.slice(2), column: 1, color: "var(--inf-muted)" })),
    ...recipients.map((r) => ({ id: `r:${r}`, label: r, column: 2, color: POLITICS })),
    ...(otherCount > 0
      ? [
          {
            id: "r:other",
            label: `${otherCount} other recipient${otherCount > 1 ? "s" : ""}`,
            column: 2,
            color: POLITICS,
          },
        ]
      : []),
  ];
  // With a single donor, the first column adds nothing: start at the kinds.
  if (donors.length === 1) {
    return {
      donors: 1,
      recipients: totals.size,
      nodes: nodes.filter((n) => n.column > 0).map((n) => ({ ...n, column: n.column - 1 })),
      links: links.filter((l) => !l.source.startsWith("d:")),
    };
  }
  return { donors: donors.length, recipients: totals.size, nodes, links };
}

const tidyKind = (t: string) => {
  const s = t.trim();
  if (/^(mp|member of parliament)\b/i.test(s) || /\bMP\b/.test(s)) return "MPs";
  if (/regulated (individual|donee)|candidate|mayor|member/i.test(s)) return "Other politicians";
  if (/party/i.test(s)) return "Political parties";
  if (/permitted participant|third party|campaign/i.test(s)) return "Campaigns";
  if (/members association/i.test(s)) return "Members associations";
  return s;
};

/** [year, total] for every year from the first to the last (empty years as 0). */
function sumByYear(items: any[], date: (x: any) => string | null | undefined, value: (x: any) => number | null) {
  const m = new Map<number, number>();
  for (const x of items) {
    const y = Number(String(date(x) ?? "").slice(0, 4));
    const v = value(x);
    if (!y || v == null) continue;
    m.set(y, (m.get(y) ?? 0) + v);
  }
  if (!m.size) return [];
  const ys = [...m.keys()];
  const out: [string, number][] = [];
  for (let y = Math.min(...ys); y <= Math.max(...ys); y++) out.push([String(y), m.get(y) ?? 0]);
  return out;
}
