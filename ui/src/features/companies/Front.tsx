// The top of a company's overview: what to know first. One headline card, what is worth checking,
// four figures, how it got here, and a way into each of the other tabs with what is inside it.
import { TrendLine } from "../../lib/charts";
import { displayName, money, num } from "../../lib/encoding";
import { brief, figuresSentence, flagRank, headline, latestChange } from "./headline";
import { fmtDate, label, sourceName, year, type P } from "./parts";

export interface FrontLink {
  key: string;
  title: string;
  about?: string;
  open: () => void;
}

const FIGURES: [field: string, title: string, fallback?: [string, string]][] = [
  ["turnover", "Turnover", ["net_assets", "Net assets"]],
  ["profit_loss", "Profit after tax", ["profit_before_tax", "Profit before tax"]],
  ["employees", "Employees"],
  ["cash", "Cash", ["current_assets", "Current assets"]],
];

export function Front({
  p,
  description,
  owner,
  sector,
  failed,
  warnings,
  links,
  onIssues,
  onFinancials,
  onTimeline,
}: {
  p: P;
  description?: string;
  owner?: string;
  sector?: string;
  failed: string[]; // steps of the lookup that failed
  warnings: number;
  links: FrontLink[];
  onIssues: () => void;
  onFinancials: () => void;
  onTimeline: () => void;
}) {
  const flags: any[] = [...(p.risk?.flags ?? [])].sort((a, b) => flagRank(a.severity) - flagRank(b.severity));
  const sentence = figuresSentence(p);
  const story: any[] = p.history ?? [];
  const facts: any[] = p.key_facts ?? [];
  const figures = FIGURES.map(([f, t, alt]) => {
    const main = latestChange(p, f);
    return main || !alt
      ? { field: f, title: t, now: main }
      : { field: alt[0], title: alt[1], now: latestChange(p, alt[0]) };
  }).filter((x) => x.now);

  return (
    <div className="inf-front">
      <div className="inf-front-wide">
        <section className="inf-panel inf-focal">
          <h2 className="inf-front-title">{headline(p)}</h2>
          {(description || sentence) && (
            <p className="inf-front-text">
              {description && brief(description)} {sentence}
            </p>
          )}
          <dl className="inf-front-foot">
            <div>
              <dt>Owned by</dt>
              <dd>{owner ? displayName(owner) : "nobody recorded"}</dd>
            </div>
            {sector && (
              <div>
                <dt>Sector</dt>
                <dd>{sector}</dd>
              </div>
            )}
            <div>
              <dt>Checked</dt>
              <dd>{fmtDate(p.generated_at)}</dd>
            </div>
          </dl>
        </section>

        <section className="inf-panel">
          <h2>Worth checking</h2>
          {flags.length || failed.length || warnings ? (
            <ul className="inf-rows">
              {failed.length > 0 && (
                <li>
                  <Level severity="high" text="Failed" />
                  <span className="inf-grow">
                    {failed.length === 1 ? "A step" : `${failed.length} steps`} of this lookup failed:{" "}
                    {failed.slice(0, 2).join("; ")}
                    {failed.length > 2 ? "; …" : ""}.{" "}
                    <button className="inf-link" onClick={onIssues}>
                      See data issues
                    </button>
                  </span>
                </li>
              )}
              {flags.map((f, i) => (
                <li key={i}>
                  <Level
                    severity={f.severity}
                    text={{ high: "High", warning: "Medium" }[f.severity as string] ?? "Note"}
                  />
                  <span className="inf-grow">
                    {f.message}
                    {f.evidence && <span className="inf-muted inf-small inf-row-note">{f.evidence}</span>}
                  </span>
                </li>
              ))}
              {!failed.length && warnings > 0 && (
                <li>
                  <Level severity="info" text="Data" />
                  <span className="inf-grow">
                    {warnings} warning{warnings === 1 ? "" : "s"} about this data.{" "}
                    <button className="inf-link" onClick={onIssues}>
                      See data issues
                    </button>
                  </span>
                </li>
              )}
            </ul>
          ) : (
            <p className="inf-muted">Nothing stood out in the public records.</p>
          )}
        </section>
      </div>

      {figures.length > 0 && (
        <div className="inf-front-four">
          {figures.map(({ field, title, now }) => (
            <Figure key={field} p={p} field={field} title={title} now={now!} onOpen={onFinancials} />
          ))}
        </div>
      )}

      <div className="inf-front-wide">
        {(story.length > 0 || facts.length > 0) && (
          <div className="inf-front-column">
            {story.length > 0 && (
              <section className="inf-panel">
                <header className="inf-front-head">
                  <h2>How it got here</h2>
                  <span className="inf-sources">
                    {[...new Set(story.flatMap((m) => (m.sources ?? []).map((s: any) => sourceName(s.name))))].join(
                      ", ",
                    )}
                  </span>
                </header>
                <ol className="inf-rows">
                  {story.map((m, i) => (
                    <li key={i}>
                      <b className="inf-front-year">{m.year}</b>
                      <span className="inf-grow">{m.event}</span>
                    </li>
                  ))}
                </ol>
                <button className="inf-link" onClick={onTimeline}>
                  Everything with a date
                </button>
              </section>
            )}
            {facts.length > 0 && (
              <section className="inf-panel">
                <h2>Key facts</h2>
                <ul className="inf-rows">
                  {facts.map((k, i) => (
                    <li key={i}>{k.text}</li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
        <section className={`inf-panel ${story.length || facts.length ? "" : "inf-front-span"}`}>
          <h2>More</h2>
          <ul className="inf-rows inf-more">
            {links.map((l) => (
              <li key={l.key}>
                <button onClick={l.open}>
                  <span>{l.title}</span>
                  {l.about && <span className="inf-muted inf-small">{l.about}</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

function Level({ severity, text }: { severity: string; text: string }) {
  return <span className={`inf-level ${severity}`}>{text}</span>;
}

function Figure({
  p,
  field,
  title,
  now,
  onOpen,
}: {
  p: P;
  field: string;
  title: string;
  now: NonNullable<ReturnType<typeof latestChange>>;
  onOpen: () => void;
}) {
  const format = field === "employees" ? num : money;
  const points = [...((p.financials?.periods ?? []) as any[])]
    .reverse()
    .filter((x) => typeof x[field] === "number")
    .map((x) => ({ label: year(x.period_end), value: x[field] as number }));
  const pct = now.ratio == null ? null : Math.round(Math.abs(now.ratio) * 100);
  const way = now.ratio == null || pct === 0 ? "level" : now.ratio > 0 ? "up" : "down";
  return (
    <button className="inf-panel inf-figure-card" onClick={onOpen} title={`${title}: open Financials`}>
      <span className="inf-muted">{title}</span>
      <span className="inf-figure-value">{format(now.value)}</span>
      <span className={`inf-figure-move ${way}`}>
        {pct == null
          ? `in ${now.at}`
          : now.value < 0 || now.previous! < 0 // a percentage of a loss means nothing
            ? `${format(now.previous)} in ${now.before}`
            : way === "level"
              ? `Level with ${now.before}`
              : `${way === "up" ? "▲" : "▼"} ${pct}% on ${now.before}`}
      </span>
      {points.length > 1 && <TrendLine points={points} label={label(title)} format={format} />}
    </button>
  );
}
