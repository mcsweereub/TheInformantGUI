import { useEffect, useState } from "react";
import { useApi, useLoad } from "../../api/client";
import { displayName, money } from "../../lib/encoding";
import { Front, type FrontLink } from "./Front";
import { Changes } from "./tabs/Changes";
import { Financials, hasFinancials } from "./tabs/Financials";
import { JsonView } from "./tabs/JsonView";
import { hasMarket, Market } from "./tabs/Market";
import { InsightsTab } from "./tabs/Insights";
import { Issues } from "./tabs/Issues";
import { about, Overview } from "./tabs/Overview";
import { Ext, fmtDate, label } from "./parts";
import { hasPeople, People } from "./tabs/People";
import { hasPublicMoney, PublicMoney } from "./tabs/PublicMoney";
import { hasRecords, Records } from "./tabs/Records";
import { Sources } from "./tabs/Sources";
import { Timeline, timelineEvents } from "./tabs/Timeline";

// Layout: who it is, one tab per kind of detail, then the tab. The overview opens with the front
// page (Front.tsx): what to know first. Tabs only appear when the profile holds data for them.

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

/** "ltd" and "plc" are written in capitals; longer types ("limited-partnership") as words. */
const typeText = (t?: string | null) => (t && t.length <= 4 ? t.toUpperCase() : label(t));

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
  const chain: any[] = [...(p.ownership?.parents ?? [])].sort((a, b) => a.level - b.level);
  const corporatePsc = (p.people?.significant_control ?? []).find(
    (x: any) => !x.ceased_on && String(x.kind ?? "").includes("corporate"),
  );
  const owner: string | undefined = (chain.find((x) => x.is_ultimate) ?? chain.at(-1))?.name ?? corporatePsc?.name;
  const issues = data.issues ?? [];
  const errors = issues.filter((i) => i.severity === "error");
  const warningCount = issues.filter((i) => i.severity === "warning").length;
  const changeList: any[] = changes.data?.changes?.changes ?? [];
  const lookups: number = data.history?.lookups ?? 0;
  const sector =
    (p.classification?.sectors ?? []).slice(0, 2).join(", ") ||
    p.classification?.sic_codes?.[0]?.description ||
    (p.classification?.sic_codes?.[0] ? `SIC ${p.classification.sic_codes[0].code}` : undefined);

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

  const count = (n: number | undefined, one: string, many = `${one}s`) => (n ? `${n} ${n === 1 ? one : many}` : null);
  const list = (...xs: (string | null | undefined)[]) => xs.filter(Boolean).join(", ") || undefined;
  const inside: Partial<Record<Tab, string>> = {
    insights: count(p.insights?.items?.length, "insight") ?? "none written yet",
    timeline: count(timelineEvents(p).length, "event") ?? undefined,
    changes: count(changeList.length, "change") ?? "none since the last lookup",
    financials: list(count(p.financials?.periods?.length, "year"), count(p.charges?.total, "charge")),
    public: list(
      count(p.public_contracts?.found, "contract"),
      p.public_contracts?.total_value ? money(p.public_contracts.total_value) : null,
      count(p.political_donations?.found, "donation"),
    ),
    people: list(
      count((p.people?.officers ?? []).filter((o: any) => !o.resigned_on).length, "current officer"),
      count(chain.length, "parent"),
    ),
    market: list(count(p.products?.length, "product"), count(p.news?.items?.length, "news story", "news stories")),
    records: list(count(p.property?.found, "property", "properties"), p.domain?.name),
    issues: count(errors.length + warningCount, "problem") ?? "no problems",
  };
  const links: FrontLink[] = tabs
    .filter(([t, , show]) => show && t !== "overview")
    .map(([t, title]) => ({ key: t, title, about: inside[t], open: () => setTab(t) }));

  return (
    <article className="inf-page inf-card">
      <header className="inf-card-head">
        <div className="inf-grow">
          <h1>
            {displayName(id.name)}{" "}
            {id.status && (
              <span className={`inf-level ${id.status === "active" ? "good" : "high"}`}>{label(id.status)}</span>
            )}
          </h1>
          <div className="inf-muted inf-card-sub">
            {[
              id.company_number,
              typeText(id.company_type),
              id.incorporated_on && `incorporated ${fmtDate(id.incorporated_on)}`,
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
          <button onClick={onNetwork}>Show in network</button>
          {onRecheck && <button onClick={onRecheck}>Look up again</button>}
        </div>
      </header>

      <nav className="inf-tabs" role="tablist" aria-label="About this company">
        {tabs
          .filter(([, , show]) => show)
          .map(([t, l, , count]) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              className={tab === t ? "on" : ""}
              onClick={() => setTab(t)}
            >
              {l}
              {count ? (
                <span className={`inf-tab-count ${t === "issues" && errors.length ? "error" : ""}`}>{count}</span>
              ) : null}
            </button>
          ))}
      </nav>

      <div className="inf-tab-panel" role="tabpanel">
        {tab === "overview" && (
          <>
            <Front
              p={p}
              description={about(p)[0]?.text}
              owner={owner}
              sector={sector}
              failed={errors.map((e) => e.title)}
              warnings={warningCount}
              links={links}
              onIssues={() => setTab("issues")}
              onFinancials={() => setTab("financials")}
              onTimeline={() => setTab("timeline")}
            />
            <Overview
              number={number}
              p={p}
              changes={changeList}
              onAllChanges={() => setTab("changes")}
              onSaved={reload}
            />
          </>
        )}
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
    </article>
  );
}
