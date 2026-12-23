import { useState } from "react";
import { useApi, useLoad } from "../../api/client";
import { displayName, money, num } from "../../lib/encoding";
import type { CompanyEntry } from "../../api/types";

type SortKey = "name" | "turnover" | "employees" | "generated_at";

export function CompanyList({ onOpen }: { onOpen: (number: string) => void }) {
  const api = useApi();
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<SortKey>("name");
  const { data, error, loading } = useLoad(() => api.companies(q || undefined), [q]);

  const rows = [...(data?.companies ?? [])].sort((a, b) => compare(a, b, sort));

  return (
    <section className="inf-page">
      <header className="inf-page-head">
        <h1>
          Companies <span className="inf-muted inf-h-count">{data ? rows.length : ""}</span>
        </h1>
        {data?.output_dir && (
          <div className="inf-filebar">
            <span className="inf-muted inf-small">Profiles are saved in</span>
            <code className="inf-path">{data.output_dir}</code>
            <span className="inf-grow" />
            <button className="inf-link inf-small" onClick={() => api.revealOutput().catch(() => {})}>
              Open folder
            </button>
          </div>
        )}
      </header>
      <div className="inf-row inf-block">
        <input
          className="inf-input inf-grow"
          placeholder="Search name, number, sector or parent"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          autoFocus
        />
        <label className="inf-row inf-small inf-muted">
          Sort
          <select className="inf-input" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="name">Name</option>
            <option value="turnover">Turnover</option>
            <option value="employees">Employees</option>
            <option value="generated_at">Last researched</option>
          </select>
        </label>
      </div>
      {error && <p className="inf-error">{error}</p>}
      {loading && !data && <p className="inf-muted">Loading…</p>}
      <div className="inf-grid">
        {rows.map((c) => (
          <button key={c.company_number} className="inf-tile" onClick={() => onOpen(c.company_number)}>
            <div className="inf-tile-head">
              <strong>{displayName(c.name)}</strong>
              <StatusDot status={c.status} />
            </div>
            <div className="inf-muted">
              {c.company_number}
              {c.sectors?.length ? ` · ${c.sectors.slice(0, 2).join(", ")}` : ""}
            </div>
            {c.description && <p className="inf-clamp">{c.description}</p>}
            <dl className="inf-kpis">
              <div>
                <dt>Turnover</dt>
                <dd>{money(c.turnover)}</dd>
              </div>
              <div>
                <dt>Net assets</dt>
                <dd>{money(c.net_assets)}</dd>
              </div>
              <div>
                <dt>Staff</dt>
                <dd>{num(c.employees)}</dd>
              </div>
            </dl>
            <div className="inf-badges">
              {!!c.flags?.high && <span className="inf-badge high">{c.flags.high} high risk</span>}
              {!!c.flags?.warning && <span className="inf-badge warning">{c.flags.warning} warning</span>}
              {!!c.changes_since_previous && <span className="inf-badge new">{c.changes_since_previous} changes</span>}
            </div>
          </button>
        ))}
      </div>
      {data && rows.length === 0 && <p className="inf-muted">No saved companies match.</p>}
    </section>
  );
}

export function StatusDot({ status }: { status?: string | null }) {
  return <span className={`inf-dot ${status === "active" ? "ok" : "off"}`} title={status ?? "unknown"} />;
}

function compare(a: CompanyEntry, b: CompanyEntry, key: SortKey): number {
  if (key === "name") return a.name.localeCompare(b.name);
  if (key === "generated_at") return (b.generated_at ?? "").localeCompare(a.generated_at ?? "");
  return (b[key] ?? -Infinity) - (a[key] ?? -Infinity);
}
