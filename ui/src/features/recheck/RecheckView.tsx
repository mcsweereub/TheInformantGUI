import { useEffect, useMemo, useState } from "react";
import { displayName } from "../../lib/encoding";
import { useApi, useLoad } from "../../api/client";
import type { CompanyEntry, Job } from "../../api/types";
import { JobProgress } from "../lookup/LookupPanel";
import { DEFAULT_OPTIONS, LookupOptions, toRequestOptions, type LookupOptionsValue } from "../lookup/LookupOptions";

const DAY = 86_400_000;
const STALE_DAYS = 30;

/** Re-run lookups for chosen saved companies; they queue and run one at a time. */
export function RecheckView({ onOpen }: { onOpen: (number: string) => void }) {
  const api = useApi();
  const list = useLoad(() => api.companies(), []);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [options, setOptions] = useState<LookupOptionsValue>(DEFAULT_OPTIONS);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [err, setErr] = useState<string>();

  const current = list.data?.current_schema;
  const companies = useMemo(
    () => [...(list.data?.companies ?? [])].sort((a, b) => (a.generated_at ?? "").localeCompare(b.generated_at ?? "")),
    [list.data],
  );
  const outdated = (c: CompanyEntry) => !!current && c.schema_version !== current;
  const stale = (c: CompanyEntry) =>
    !c.generated_at || Date.now() - new Date(c.generated_at).getTime() > STALE_DAYS * DAY;

  // Follow the session's lookups so progress survives switching tabs.
  useEffect(() => {
    let live = true;
    const tick = () =>
      api.lookups().then(
        (r) => live && setJobs(r.lookups),
        () => {},
      );
    tick();
    const t = setInterval(tick, 3000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [api]);

  const pending = jobs.filter((j) => j.status === "queued" || j.status === "running");
  const runningJob = jobs.find((j) => j.status === "running");
  const toggle = (n: string) =>
    setSelected((s) => {
      const x = new Set(s);
      x.has(n) ? x.delete(n) : x.add(n);
      return x;
    });
  const selectWhere = (f: (c: CompanyEntry) => boolean) =>
    setSelected(new Set(companies.filter(f).map((c) => c.company_number)));

  const run = async () => {
    setErr(undefined);
    try {
      for (const number of companies.map((c) => c.company_number).filter((n) => selected.has(n))) {
        await api.startLookup(number, toRequestOptions(options));
      }
      setSelected(new Set());
      setJobs((await api.lookups()).lookups);
    } catch (e) {
      setErr(String(e));
    }
  };

  return (
    <section className="inf-page">
      <header className="inf-page-head">
        <h1>Recheck</h1>
        <p className="inf-muted">
          Refresh saved profiles to pick up new filings, ownership and news. TheInformant keeps the previous version, so
          each company card shows what changed.
        </p>
      </header>

      <div className="inf-panel">
        <LookupOptions value={options} onChange={setOptions} />
      </div>

      <div className="inf-row inf-block">
        <span className="inf-muted inf-small">Select</span>
        <button className="inf-chip" onClick={() => selectWhere(() => true)}>
          All
        </button>
        <button className="inf-chip" onClick={() => selectWhere(outdated)}>
          Outdated schema
        </button>
        <button className="inf-chip" onClick={() => selectWhere(stale)}>
          Older than {STALE_DAYS} days
        </button>
        <button className="inf-chip" onClick={() => setSelected(new Set())}>
          None
        </button>
        <span className="inf-grow" />
        <button className="inf-primary" disabled={!selected.size} onClick={run}>
          Recheck {selected.size || ""} {selected.size === 1 ? "company" : "companies"}
        </button>
      </div>
      {err && <p className="inf-error">{err}</p>}

      <div className="inf-table-wrap">
        <table className="inf-table">
          <thead>
            <tr>
              <th className="inf-check">
                <input
                  type="checkbox"
                  aria-label="Select all"
                  checked={!!companies.length && selected.size === companies.length}
                  onChange={(e) => selectWhere(() => e.target.checked)}
                />
              </th>
              <th>Company</th>
              <th>Last researched</th>
              <th>Lookups</th>
              <th>Profile</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {companies.map((c) => {
              const job = jobs.find(
                (j) => j.query === c.company_number && (j.status === "queued" || j.status === "running"),
              );
              return (
                <tr
                  key={c.company_number}
                  className={selected.has(c.company_number) ? "sel" : ""}
                  onClick={() => toggle(c.company_number)}
                >
                  <td className="inf-check">
                    <input
                      type="checkbox"
                      checked={selected.has(c.company_number)}
                      onChange={() => toggle(c.company_number)}
                      onClick={(e) => e.stopPropagation()}
                    />
                  </td>
                  <td>
                    <button
                      className="inf-link"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpen(c.company_number);
                      }}
                    >
                      {displayName(c.name)}
                    </button>
                    <div className="inf-muted inf-small">{c.company_number}</div>
                  </td>
                  <td>
                    {ago(c.generated_at)}
                    <div className="inf-muted inf-small">{c.generated_at?.slice(0, 10) ?? "—"}</div>
                  </td>
                  <td>{c.lookups ?? "—"}</td>
                  <td>
                    {outdated(c) ? (
                      <span className="inf-badge warning">schema {c.schema_version ?? "old"}</span>
                    ) : (
                      <span className="inf-badge new">current</span>
                    )}
                  </td>
                  <td>
                    {job ? (
                      <span className="inf-badge accent inf-pulse">{job.status}</span>
                    ) : c.changes_since_previous ? (
                      <span className="inf-muted inf-small">{c.changes_since_previous} changes last time</span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {list.data && !companies.length && <p className="inf-muted inf-pad">No saved companies yet.</p>}
      </div>

      {pending.length > 0 && (
        <section className="inf-block">
          <h2>Queue · {pending.length} left</h2>
          {runningJob && <JobProgress key={runningJob.id} job={runningJob} onUpdate={() => {}} onOpen={onOpen} />}
        </section>
      )}
    </section>
  );
}

function ago(iso?: string) {
  if (!iso) return "never";
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / DAY);
  return days <= 0
    ? "today"
    : days === 1
      ? "yesterday"
      : days < 60
        ? `${days} days ago`
        : `${Math.round(days / 30)} months ago`;
}
