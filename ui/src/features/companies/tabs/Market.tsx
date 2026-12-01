import { useState } from "react";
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

export function hasMarket(p: P) {
  return (
    has(p.products) ||
    has(p.customers) ||
    p.public_contracts?.found > 0 ||
    p.hiring?.total > 0 ||
    has(p.news?.items) ||
    has(p.web_mentions?.items) ||
    has(p.website?.pages) ||
    has(p.tech_stack)
  );
}

const sentimentWord = (s?: number | null) =>
  s == null ? null : s > 0.25 ? "positive" : s < -0.25 ? "negative" : "neutral";

export function Market({ p }: { p: P }) {
  const pc = p.public_contracts ?? {};
  const hiring = p.hiring ?? {};
  const w = p.website ?? {};
  const news: any[] = p.news?.items ?? [];
  const relevant = news.filter((n) => n.relevant !== false);
  const [doubtful, setDoubtful] = useState(false);

  return (
    <div className="inf-tab-grid">
      {has(p.products) && (
        <Section title="Products & services" count={p.products.length} wide>
          <div className="inf-cards">
            {p.products.map((x: any, i: number) => (
              <div key={i} className="inf-mini-card">
                <strong>{x.name}</strong>
                {x.category && <span className="inf-muted inf-small">{x.category}</span>}
                {x.description && <p>{x.description}</p>}
              </div>
            ))}
          </div>
        </Section>
      )}

      {has(p.customers) && (
        <Section title="Named customers" count={p.customers.length}>
          <Table
            rows={p.customers}
            cols={[
              ["Customer", (r: any) => r.registered_name ?? r.name],
              ["Mentioned as", (r: any) => r.evidence],
              [
                "On the register",
                (r: any) =>
                  r.company_number ? (
                    <>
                      {r.company_number} <span className="inf-muted inf-small">{r.match}</span>
                    </>
                  ) : (
                    "—"
                  ),
              ],
            ]}
          />
        </Section>
      )}

      {pc.found > 0 && (
        <Section title="Public sector contracts" count={pc.found} sources={pc.sources}>
          <div className="inf-stats">
            <Stat label="Awards" value={num(pc.found)} />
            {pc.sole_supplier_value != null && (
              <Stat
                label="Won alone (value)"
                value={money(pc.sole_supplier_value)}
                hint="Total of awards where it was the only supplier (frameworks excluded)"
              />
            )}
          </div>
          {has(pc.top_buyers) && (
            <>
              <h4>Top buyers (awards)</h4>
              <BarList data={pc.top_buyers} />
            </>
          )}
          <Table
            rows={pc.items ?? []}
            initial={8}
            cols={[
              ["Awarded", (r: any) => fmtDate(r.awarded_on)],
              ["Contract", (r: any) => <Ext href={r.url}>{r.title}</Ext>],
              ["Buyer", (r: any) => r.buyer],
              ["Value", (r: any) => (r.value != null ? money(r.value) : "—"), "num"],
            ]}
          />
          <Notes notes={pc.notes} />
        </Section>
      )}

      {hiring.total > 0 && (
        <Section
          title="Hiring"
          count={hiring.total}
          sources={hiring.sources}
          actions={hiring.board_url && <Ext href={hiring.board_url}>Job board</Ext>}
        >
          {has(hiring.departments) && (
            <>
              <h4>Open roles by department</h4>
              <BarList data={hiring.departments} />
            </>
          )}
          {has(hiring.locations) && (
            <>
              <h4>By location</h4>
              <BarList data={hiring.locations} max={6} />
            </>
          )}
          <Table
            rows={hiring.open_roles ?? []}
            initial={8}
            cols={[
              ["Role", (r: any) => <Ext href={r.url}>{r.title}</Ext>],
              ["Department", (r: any) => r.department],
              ["Location", (r: any) => r.location],
            ]}
          />
        </Section>
      )}

      {news.length > 0 && (
        <Section
          title="News"
          count={relevant.length}
          sources={p.news?.sources}
          wide
          actions={
            news.length > relevant.length && (
              <button className="inf-link inf-small" onClick={() => setDoubtful(!doubtful)}>
                {doubtful ? "Hide" : "Show"} {news.length - relevant.length} doubtful
              </button>
            )
          }
        >
          <ul className="inf-news">
            {(doubtful ? news : relevant).map((n, i) => {
              const s = sentimentWord(n.sentiment);
              return (
                <li key={i} className={n.relevant === false ? "doubtful" : ""}>
                  <div className="inf-news-meta">
                    <span>{fmtDate(n.published_at)}</span>
                    {n.publisher && <span>{n.publisher}</span>}
                    {n.topic && <span className="inf-badge">{label(n.topic)}</span>}
                    {s && (
                      <span className={`inf-sentiment ${s}`}>
                        {s === "positive" ? "▲" : s === "negative" ? "▼" : "●"} {s}
                      </span>
                    )}
                  </div>
                  <Ext href={n.url}>{n.title}</Ext>
                  {n.summary && <p className="inf-muted inf-small inf-clamp3">{n.summary}</p>}
                </li>
              );
            })}
          </ul>
          {p.news?.searched_for?.length > 0 && (
            <p className="inf-muted inf-small">
              Searched for {p.news.searched_for.join(", ")}
              {p.news.window_days ? ` over ${p.news.window_days} days` : ""}.
            </p>
          )}
        </Section>
      )}

      {has(p.web_mentions?.items) && (
        <Section title="Web mentions" count={p.web_mentions.items.length} sources={p.web_mentions.sources}>
          <ul className="inf-news">
            {p.web_mentions.items.map((m: any, i: number) => (
              <li key={i}>
                <Ext href={m.url}>{m.title}</Ext>
                {m.snippet && <p className="inf-muted inf-small inf-clamp3">{m.snippet}</p>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {(has(w.pages) || has(p.tech_stack) || has(w.posts) || w.shop) && (
        <Section title="Website" sources={w.sources}>
          <KV
            rows={[
              ["Address", w.url && <Ext href={w.url}>{w.url.replace(/^https?:\/\//, "").replace(/\/$/, "")}</Ext>],
              ["Title", w.title],
              ["Read with", w.llm_model],
              ["Analytics IDs", w.analytics_ids?.join(", ")],
            ]}
          />
          {has(p.tech_stack) && (
            <>
              <h4>Technology</h4>
              <Pills items={p.tech_stack} />
            </>
          )}
          {has(w.pages) && (
            <>
              <h4>Pages read</h4>
              <Table
                rows={w.pages}
                initial={8}
                cols={[
                  ["Page", (r: any) => <Ext href={r.url}>{r.title || r.url}</Ext>],
                  ["Kind", (r: any) => label(r.kind)],
                  ["Text", (r: any) => `${num(r.text_chars)} chars${r.rendered ? " · rendered" : ""}`, "num"],
                ]}
              />
            </>
          )}
          {has(w.posts) && (
            <>
              <h4>Latest posts</h4>
              <ul className="inf-plain">
                {w.posts.slice(0, 6).map((x: any, i: number) => (
                  <li key={i}>
                    <span className="inf-muted inf-small">{fmtDate(x.published_on)}</span>{" "}
                    <Ext href={x.url}>{x.title}</Ext>
                  </li>
                ))}
              </ul>
            </>
          )}
          {w.shop && (
            <KV
              rows={[
                ["Shop products", num(w.shop.products_listed)],
                ["Price range", w.shop.price_min != null ? `${w.shop.price_min} – ${w.shop.price_max}` : null],
              ]}
            />
          )}
          <Notes notes={w.notes} />
        </Section>
      )}
    </div>
  );
}
