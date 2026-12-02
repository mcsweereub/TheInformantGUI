import { useState } from "react";
import { TrendChart, type Unit } from "../../../lib/charts";
import { moneyFull } from "../../../lib/encoding";
import { Ext, fmtDate, has, KV, label, money, Notes, num, Section, Stat, Table, year, type P } from "../parts";

// Every figure the accounts can carry, in reading order. Rows with no value in any year are hidden.
const ROWS: [string, string][] = [
  ["turnover", "Turnover"],
  ["gross_profit", "Gross profit"],
  ["operating_profit", "Operating profit"],
  ["profit_before_tax", "Profit before tax"],
  ["profit_loss", "Profit after tax"],
  ["fixed_assets", "Fixed assets"],
  ["current_assets", "Current assets"],
  ["debtors", "Debtors"],
  ["cash", "Cash"],
  ["net_current_assets", "Net current assets"],
  ["total_assets_less_current_liabilities", "Total assets less current liabilities"],
  ["total_assets", "Total assets"],
  ["net_assets", "Net assets"],
  ["equity", "Equity"],
  ["employees", "Employees"],
];

// How each figure is charted. Amounts earned over a year are columns; balances on the last day of
// the year are lines. The note says in plain words what the figure is.
const CHARTS: Record<string, { kind: "column" | "line"; unit: Unit; note: string }> = {
  turnover: { kind: "column", unit: "money", note: "Sales in the year" },
  gross_profit: { kind: "column", unit: "money", note: "Sales minus the direct cost of sales" },
  operating_profit: { kind: "column", unit: "money", note: "Profit from trading, before interest and tax" },
  profit_before_tax: { kind: "column", unit: "money", note: "After interest, before tax" },
  profit_loss: { kind: "column", unit: "money", note: "What was left after all costs and tax" },
  fixed_assets: { kind: "line", unit: "money", note: "Long-term assets at year end" },
  current_assets: { kind: "line", unit: "money", note: "Cash, stock and money owed to it" },
  debtors: { kind: "line", unit: "money", note: "Money owed to the company" },
  cash: { kind: "line", unit: "money", note: "Cash at the bank at year end" },
  net_current_assets: { kind: "line", unit: "money", note: "Short-term assets minus short-term debts" },
  total_assets_less_current_liabilities: { kind: "line", unit: "money", note: "Assets minus short-term debts" },
  total_assets: { kind: "line", unit: "money", note: "Everything it owns" },
  net_assets: { kind: "line", unit: "money", note: "What it owns minus what it owes" },
  equity: { kind: "line", unit: "money", note: "Shareholders' funds" },
  employees: { kind: "line", unit: "count", note: "Average number of staff in the year" },
};
const HEADLINE = ["turnover", "profit_loss", "operating_profit", "net_assets", "cash", "employees"];

export function hasFinancials(p: P) {
  return (
    has(p.financials?.periods) ||
    has(p.capital?.events) ||
    p.charges?.total > 0 ||
    has(p.funding?.rounds) ||
    has(p.funding?.shareholders) ||
    has(p.financials?.principal_activities) ||
    has(p.filings?.compliance?.accounts_next_due)
  );
}

export function Financials({ p }: { p: P }) {
  const f = p.financials ?? {};
  const periods: any[] = f.periods ?? []; // newest first
  const chrono = [...periods].reverse();
  const rows = ROWS.filter(([k]) => periods.some((x) => x[k] != null));
  const charted = ROWS.map(([k]) => k).filter((k) => periods.some((x) => x[k] != null));
  const headline = HEADLINE.filter((k) => charted.includes(k));
  const [allCharts, setAllCharts] = useState(false);
  const shown = allCharts || !headline.length ? charted : headline;
  const comp = p.filings?.compliance ?? {};
  const ch = p.charges ?? {};
  const [exact, setExact] = useState(false);
  const fmt = (k: string, v: number | null | undefined) =>
    v == null ? "—" : k === "employees" ? num(v) : exact ? moneyFull(v) : money(v);

  return (
    <div className="inf-tab-grid">
      {charted.length > 0 && (
        <Section
          title="Trends"
          wide
          sources={f.sources}
          actions={
            charted.length > headline.length && headline.length > 0 ? (
              <button className="inf-link inf-small" onClick={() => setAllCharts(!allCharts)}>
                {allCharts ? "Show the main figures" : `Show all ${charted.length} figures`}
              </button>
            ) : undefined
          }
        >
          <div className="inf-chart-grid-2">
            {shown.map((k) => (
              <FigureChart
                key={k}
                name={ROWS.find((r) => r[0] === k)![1]}
                field={k}
                periods={chrono}
                format={(v) => fmt(k, v)}
              />
            ))}
          </div>
          {periods.length === 1 && (
            <p className="inf-muted inf-small">
              Only one year of accounts has been read so far, so there is no trend yet.
            </p>
          )}
        </Section>
      )}

      {rows.length > 0 && (
        <Section
          title="Accounts by year"
          count={periods.length}
          wide
          actions={
            <label className="inf-toggle-inline">
              <input type="checkbox" checked={exact} onChange={(e) => setExact(e.target.checked)} /> Exact figures
            </label>
          }
        >
          <div className="inf-dtable-wrap">
            <table className="inf-dtable inf-fin">
              <thead>
                <tr>
                  <th>Year ending</th>
                  {periods.map((x) => (
                    <th key={x.period_end} className="num">
                      {fmtDate(x.period_end)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(([k, l]) => (
                  <tr key={k}>
                    <td>{l}</td>
                    {periods.map((x) => (
                      <td key={x.period_end} className={`num ${x[k] < 0 ? "neg" : ""}`}>
                        {fmt(k, x[k])}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr className="inf-fin-meta">
                  <td>Read from</td>
                  {periods.map((x) => (
                    <td key={x.period_end} className="num">
                      {x.source_url ? (
                        <Ext href={x.source_url}>{label(x.method ?? "ixbrl")}</Ext>
                      ) : (
                        label(x.method ?? "ixbrl")
                      )}
                    </td>
                  ))}
                </tr>
                <tr className="inf-fin-meta">
                  <td>Filed</td>
                  {periods.map((x) => (
                    <td key={x.period_end} className="num">
                      {fmtDate(x.filed_on)}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </Section>
      )}

      <Section title="Accounts & deadlines" sources={p.filings?.sources}>
        <KV
          rows={[
            ["Principal activities", f.principal_activities],
            ["Auditor", f.auditor],
            ["Ultimate controlling party", f.ultimate_controlling_party],
            ["Latest accounts type", label(comp.last_accounts_type)],
            ["Accounts made up to", comp.last_accounts_made_up_to && fmtDate(comp.last_accounts_made_up_to)],
            [
              "Next accounts due",
              comp.accounts_next_due && (
                <>
                  {fmtDate(comp.accounts_next_due)}
                  {comp.accounts_overdue && <span className="inf-badge high"> overdue</span>}
                </>
              ),
            ],
            [
              "Next confirmation statement",
              comp.confirmation_statement_next_due && (
                <>
                  {fmtDate(comp.confirmation_statement_next_due)}
                  {comp.confirmation_statement_overdue && <span className="inf-badge high"> overdue</span>}
                </>
              ),
            ],
            ["Latest filing format", f.latest_filing_format && f.latest_filing_format.toUpperCase()],
            ["Accounts document", f.document_url && <Ext href={f.document_url}>Open</Ext>],
          ]}
        />
        <Notes notes={f.notes} />
      </Section>

      {(has(p.funding?.rounds) || has(p.funding?.shareholders)) && (
        <Section title="Funding & shareholders">
          <Table
            rows={p.funding?.rounds ?? []}
            cols={[
              ["Year", (r: any) => r.year],
              ["Round", (r: any) => r.round],
              ["Amount", (r: any) => r.amount],
              ["Investors", (r: any) => r.investors?.join(", ")],
            ]}
          />
          {has(p.funding?.shareholders) && (
            <>
              <h4>Shareholders (organisations)</h4>
              <Table
                rows={p.funding.shareholders}
                cols={[
                  ["Name", (r: any) => r.name],
                  ["Stake", (r: any) => r.stake],
                ]}
              />
            </>
          )}
        </Section>
      )}

      {has(p.capital?.events) && (
        <Section title="Share capital" count={p.capital.events.length} sources={p.capital.sources}>
          <Table
            rows={p.capital.events}
            cols={[
              ["Date", (r: any) => fmtDate(r.event_date ?? r.filed_on)],
              [
                "Event",
                (r: any) => (
                  <>
                    {label(r.kind)}
                    {r.form && <span className="inf-muted inf-small"> {r.form}</span>}
                  </>
                ),
              ],
              [
                "Share capital after",
                (r: any) => (r.share_capital != null ? `${r.currency ?? ""} ${num(r.share_capital)}`.trim() : "—"),
                "num",
              ],
              ["", (r: any) => r.document_url && <Ext href={r.document_url}>Filing</Ext>],
            ]}
          />
          <Notes notes={p.capital.notes} />
        </Section>
      )}

      {ch.total > 0 && (
        <Section title="Charges (secured lending)" count={ch.total} sources={ch.sources}>
          <div className="inf-stats">
            <Stat label="Outstanding" value={ch.outstanding} />
            <Stat label="Satisfied" value={ch.satisfied} />
            {ch.part_satisfied > 0 && <Stat label="Part satisfied" value={ch.part_satisfied} />}
          </div>
          <Table
            rows={ch.items ?? []}
            cols={[
              ["Created", (r: any) => fmtDate(r.created_on)],
              [
                "Status",
                (r: any) => (
                  <span className={`inf-badge ${r.status === "outstanding" ? "warning" : ""}`}>{label(r.status)}</span>
                ),
              ],
              ["Lender", (r: any) => r.lenders?.join(", ")],
              ["Type", (r: any) => r.classification],
              ["Satisfied", (r: any) => r.satisfied_on && fmtDate(r.satisfied_on)],
            ]}
          />
          <Notes notes={ch.notes} />
        </Section>
      )}
    </div>
  );
}

function FigureChart({
  name,
  field,
  periods,
  format,
}: {
  name: string;
  field: string;
  periods: any[]; // oldest first
  format: (v: number) => string;
}) {
  const spec = CHARTS[field] ?? { kind: "line", unit: "money", note: "" };
  const data = periods.map((x) => ({
    label: year(x.period_end),
    detail: `Year ending ${fmtDate(x.period_end)}`,
    value: typeof x[field] === "number" ? x[field] : null,
  }));
  const known = data.filter((d) => d.value != null);
  const last = known.at(-1);
  const prev = known.at(-2);
  const change = last && prev && prev.value !== 0 ? ((last.value! - prev.value!) / Math.abs(prev.value!)) * 100 : null;
  return (
    <figure className="inf-figure">
      <figcaption>
        <span>
          <span className="inf-figure-title">{name}</span>
          <span className="inf-figure-note"> · {spec.note}</span>
        </span>
        {change != null && Number.isFinite(change) && (
          <span className="inf-figure-delta">
            {change < 0 ? "▼" : "▲"} {Math.abs(change).toFixed(0)}% on {prev!.label}
          </span>
        )}
      </figcaption>
      <TrendChart
        data={data}
        kind={spec.kind}
        unit={spec.unit}
        color="var(--sec, var(--inf-p5))"
        format={format}
        label={name}
      />
    </figure>
  );
}
