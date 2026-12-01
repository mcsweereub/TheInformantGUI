import { useState } from "react";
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
const HEADLINE = ["turnover", "profit_loss", "net_assets", "cash", "employees", "current_assets", "equity"];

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
  const headline = HEADLINE.filter((k) => periods.some((x) => x[k] != null)).slice(0, 4);
  const comp = p.filings?.compliance ?? {};
  const ch = p.charges ?? {};
  const [exact, setExact] = useState(false);
  const fmt = (k: string, v: number | null | undefined) =>
    v == null ? "—" : k === "employees" ? num(v) : exact ? moneyFull(v) : money(v);

  return (
    <div className="inf-tab-grid">
      {headline.length > 0 && (
        <Section title="Trend" wide sources={f.sources}>
          <div className="inf-multiples">
            {headline.map((k) => (
              <Spark
                key={k}
                label={ROWS.find((r) => r[0] === k)![1]}
                values={chrono.map((x) => x[k] ?? null)}
                years={chrono.map((x) => year(x.period_end))}
                format={(v) => fmt(k, v)}
              />
            ))}
          </div>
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

function Spark({
  label: l,
  values,
  years,
  format,
}: {
  label: string;
  values: (number | null)[];
  years: string[];
  format: (v?: number | null) => string;
}) {
  const pts = values.map((v, i) => [i, v] as const).filter((p): p is readonly [number, number] => p[1] != null);
  const last = pts.at(-1)?.[1];
  const first = pts[0]?.[1];
  const W = 180,
    H = 44;
  let path = "",
    dots: [number, number, number][] = [];
  if (pts.length > 1) {
    const ys = pts.map((p) => p[1]);
    const min = Math.min(...ys),
      max = Math.max(...ys),
      span = max - min || 1;
    const x = (i: number) => (i / (values.length - 1)) * (W - 10) + 5;
    const y = (v: number) => H - 5 - ((v - min) / span) * (H - 10);
    path = pts.map(([i, v], k) => `${k ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
    dots = pts.map(([i, v]) => [x(i), y(v), v]);
  }
  const change = first && last != null && pts.length > 1 ? ((last - first) / Math.abs(first)) * 100 : null;
  return (
    <figure className="inf-spark">
      <figcaption>{l}</figcaption>
      <div className="inf-spark-value">{format(last)}</div>
      {change != null && Number.isFinite(change) && (
        <div className={`inf-spark-delta ${change < 0 ? "down" : "up"}`}>
          {change < 0 ? "▼" : "▲"} {Math.abs(change).toFixed(0)}% since {years[pts[0][0]]}
        </div>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${l} ${years[0]}–${years.at(-1)}`}>
        {path && <path d={path} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />}
        {dots.map(([cx, cy, v], i) => (
          <circle key={i} cx={cx} cy={cy} r="5" fill="transparent">
            <title>{`${years[pts[i][0]]}: ${format(v)}`}</title>
          </circle>
        ))}
        {dots.length > 0 && <circle cx={dots.at(-1)![0]} cy={dots.at(-1)![1]} r="3" fill="currentColor" />}
      </svg>
      <div className="inf-muted inf-spark-range">
        {years[0]}–{years.at(-1)}
      </div>
    </figure>
  );
}
