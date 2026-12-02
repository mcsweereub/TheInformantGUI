import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { useApi, useLoad } from "../../api/client";
import { displayName, money, num } from "../../lib/encoding";
import { StatusDot } from "./CompanyList";
import { Changes } from "./tabs/Changes";
import { Financials, hasFinancials } from "./tabs/Financials";
import { JsonView } from "./tabs/JsonView";
import { hasMarket, Market } from "./tabs/Market";
import { InsightsTab } from "./tabs/Insights";
import { Issues } from "./tabs/Issues";
import { Overview } from "./tabs/Overview";
import { Ext, fmtDate, label } from "./parts";
import { hasPeople, People } from "./tabs/People";
import { hasPublicMoney, PublicMoney } from "./tabs/PublicMoney";
import { hasRecords, Records } from "./tabs/Records";
import { Sources } from "./tabs/Sources";
import { Timeline, timelineEvents } from "./tabs/Timeline";

// Layout: identity and a few headline facts first (chunking), the story next (Overview), then
// one tab per kind of detail. Tabs only appear when the profile holds data for them.

type Tab =
  | "overview"
  | "insights"
  | "timeline"
  | "changes"
  | "financials"
  | "public"
  | "people"
  | "market"
  | "records"
  | "issues"
  | "sources"
  | "json";

// Each tab has its own colour from the theme palette (fixed slots, see theme/presets SLOT), so a
// section is recognisable by colour as well as by name. Data issues use the danger colour.
const TAB_COLOR: Record<Tab, string> = {
  overview: "var(--inf-p0)",
  insights: "var(--inf-p6)",
  timeline: "var(--inf-p2)",
  changes: "var(--inf-p2)",
  public: "var(--inf-p7)",
  financials: "var(--inf-p5)",
  people: "var(--inf-p1)",
  market: "var(--inf-p4)",
  records: "var(--inf-p3)",
  issues: "var(--inf-high)",
  sources: "var(--inf-muted)",
  json: "var(--inf-muted)",
};

export function CompanyPage({
  number,
  onNetwork,
  onOpen,
  onPin,
  pinned,
  onRecheck,
}: {
  number: string;
  onNetwork: () => void;
  onOpen?: (n: string) => void;
  onPin?: (number: string, name: string) => void;
  pinned?: boolean;
  onRecheck?: () => void;
}) {
  const api = useApi();
  const { data, error, loading, reload } = useLoad(() => api.company(number), [number]);
  const changes = useLoad(() => api.changes(number), [number]);
  const [tab, setTab] = useState<Tab>("overview");
  const [msg, setMsg] = useState<string>();
  useEffect(() => setTab("overview"), [number]);

  if (error)
    return (
      <div className="inf-page">
        <p className="inf-error">{error}</p>
      </div>
    );
  if (loading || !data)
    return (
      <div className="inf-page">
        <p className="inf-muted">Loading…</p>
      </div>
    );
  const p = data.profile;
  const id = p.identity ?? {};
  const latest = p.financials?.periods?.[0];
  const chain: any[] = [...(p.ownership?.parents ?? [])].sort((a, b) => a.level - b.level);
  const corporatePsc = (p.people?.significant_control ?? []).find(
    (x: any) => !x.ceased_on && String(x.kind ?? "").includes("corporate"),
  );
  const owner: string | undefined = (chain.find((x) => x.is_ultimate) ?? chain.at(-1))?.name ?? corporatePsc?.name;
  const flags: any[] = p.risk?.flags ?? [];
  const issues = data.issues ?? [];
  const errors = issues.filter((i) => i.severity === "error");
  const warningCount = issues.filter((i) => i.severity === "warning").length;
  const changeList: any[] = changes.data?.changes?.changes ?? [];
  const lookups: number = data.history?.lookups ?? 0;
  const sector =
    (p.classification?.sectors ?? []).slice(0, 2).join(", ") ||
    p.classification?.sic_codes?.[0]?.description ||
    (p.classification?.sic_codes?.[0] ? `SIC ${p.classification.sic_codes[0].code}` : "—");

  const reveal = async () => {
    try {
      await api.reveal(number);
      setMsg(undefined);
    } catch (e) {
      setMsg(String(e));
    }
  };

  const tabs: [Tab, string, boolean, number?][] = [
    ["overview", "Overview", true],
    ["insights", "Generated insights", true, p.insights?.items?.length || undefined],
    ["timeline", "Timeline", true, timelineEvents(p).length],
    ["changes", "Changes", lookups > 1, changeList.length || undefined],
    ["financials", "Financials", hasFinancials(p), p.financials?.periods?.length || undefined],
    ["public", "Public money", hasPublicMoney(p)],
    ["people", "People & ownership", hasPeople(p)],
    ["market", "Market & web", hasMarket(p)],
    ["records", "Public records", hasRecords(p)],
    ["issues", "Data issues", true, issues.filter((i) => i.severity !== "info").length || undefined],
    ["sources", "Sources", true],
    ["json", "Original JSON", true],
  ];

  return (
    <article className="inf-page inf-card">
      <header className="inf-card-head">
        <div className="inf-grow">
          <h1>
            {displayName(id.name)} <StatusDot status={id.status} />
          </h1>
          <div className="inf-muted inf-card-sub">
            {[
              id.company_number,
              id.company_type?.toUpperCase(),
              id.incorporated_on && `incorporated ${fmtDate(id.incorporated_on)}`,
              label(id.status),
            ]
              .filter(Boolean)
              .join(" · ")}
            {id.website && (
              <>
                {" "}
                · <Ext href={id.website}>{id.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}</Ext>
              </>
            )}
          </div>
        </div>
        <div className="inf-row">
          {onPin &&
            (pinned ? (
              <span className="inf-badge accent" title="This company has its own tab at the top">
                In a tab
              </span>
            ) : (
              <button
                onClick={() => onPin(number, displayName(id.name))}
                title="Keep this company in a tab at the top of the app"
              >
                Open in tab
              </button>
            ))}
          <button onClick={() => setTab("json")}>Original JSON</button>
          <button onClick={onNetwork}>Show in network</button>
        </div>
      </header>

      <div className="inf-filebar">
        <span className="inf-muted inf-small">Saved</span>
        <code className="inf-path" title={data.path}>
          {data.path ?? data.file}
        </code>
        <span className="inf-muted inf-small">
          · researched {fmtDate(p.generated_at)}
          {data.history?.lookups
            ? ` · ${data.history.lookups} lookup${data.history.lookups === 1 ? "" : "s"} kept`
            : ""}
        </span>
        <span className="inf-grow" />
        <button className="inf-link inf-small" onClick={reveal}>
          Show in folder
        </button>
      </div>
      {msg && <p className="inf-error inf-small">{msg}</p>}

      <dl className="inf-headline">
        <Fact label="Sector">{sector}</Fact>
        <Fact label="Owner">{owner ? displayName(owner) : "None recorded"}</Fact>
        <Fact label="Turnover">{money(latest?.turnover)}</Fact>
        <Fact label="Employees">{num(latest?.employees ?? p.wikipedia?.employees)}</Fact>
        <Fact label="Risk flags">
          {flags.length ? (
            <>
              <span className={flags.some((f) => f.severity === "high") ? "inf-text-high" : ""}>
                {flags.filter((f) => f.severity === "high").length} high
              </span>{" "}
              / {flags.length}
            </>
          ) : (
            "None"
          )}
        </Fact>
      </dl>

      {errors.length > 0 ? (
        <div className="inf-alert error" role="alert">
          <strong>{errors.length === 1 ? "A step failed" : `${errors.length} steps failed`} during this lookup:</strong>{" "}
          {errors
            .slice(0, 3)
            .map((e) => e.title)
            .join("; ")}
          {errors.length > 3 ? "; …" : ""}.{" "}
          <button className="inf-link" onClick={() => setTab("issues")}>
            See all data issues
          </button>
        </div>
      ) : (
        warningCount > 0 && (
          <div className="inf-alert warning">
            {warningCount} warning{warningCount === 1 ? "" : "s"} about this data.{" "}
            <button className="inf-link" onClick={() => setTab("issues")}>
              See data issues
            </button>
          </div>
        )
      )}
      {flags.length > 0 && (
        <ul className="inf-flags inf-flags-top">
          {flags.map((f, i) => (
            <li key={i} className={f.severity}>
              <strong>{label(f.severity)}:</strong> {f.message}
              {f.evidence && <span className="inf-muted inf-small"> · {f.evidence}</span>}
            </li>
          ))}
        </ul>
      )}

      <nav className="inf-tabs" role="tablist">
        {tabs
          .filter(([, , show]) => show)
          .map(([t, l, , count]) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              className={tab === t ? "on" : ""}
              onClick={() => setTab(t)}
              style={{ "--sec": TAB_COLOR[t] } as CSSProperties}
            >
              <i className="inf-tab-dot" aria-hidden />
              {l}
              {count ? (
                <span className={`inf-tab-count ${t === "issues" && errors.length ? "error" : ""}`}>{count}</span>
              ) : null}
            </button>
          ))}
      </nav>

      <div className="inf-tab-panel" role="tabpanel" style={{ "--sec": TAB_COLOR[tab] } as CSSProperties}>
        {tab === "overview" && <Overview p={p} changes={changeList} onAllChanges={() => setTab("changes")} />}
        {tab === "changes" && <Changes number={number} />}
        {tab === "public" && <PublicMoney p={p} />}
        {tab === "insights" && <InsightsTab number={number} p={p} onSaved={reload} />}
        {tab === "issues" && <Issues issues={issues} onRecheck={onRecheck} />}
        {tab === "timeline" && <Timeline p={p} />}
        {tab === "financials" && <Financials p={p} />}
        {tab === "people" && <People p={p} onOpen={(n) => onOpen?.(n)} />}
        {tab === "market" && <Market p={p} />}
        {tab === "records" && <Records p={p} />}
        {tab === "sources" && <Sources p={p} />}
        {tab === "json" && <JsonView number={number} onReveal={reveal} />}
      </div>
    </article>
  );
}

function Fact({ label: l, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{l}</dt>
      <dd>{children}</dd>
    </div>
  );
}
