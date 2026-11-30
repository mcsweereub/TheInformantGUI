import { useEffect, useState } from "react";
import { useApi, useLoad } from "../api";
import type { Job, ProgressEvent } from "../types";
import { DEFAULT_OPTIONS, LookupOptions, toRequestOptions, type LookupOptionsValue } from "./LookupOptions";

// Friendly names, in the pipeline's usual order. Stages not listed here still show (by their
// raw name) in the order they arrive, so new sources in TheInformant appear without a UI change.
export const STAGE_LABELS: Record<string, string> = {
  resolve: "Find company",
  companies_house: "Companies House",
  registry_details: "Accounts & ownership",
  lei: "LEI register",
  wikipedia: "Wikipedia",
  website_discovery: "Find website",
  crawl: "Read website",
  jobs: "Job board",
  feeds: "Site feeds",
  extract: "Extract facts",
  web_search: "Web search",
  contracts: "Public contracts",
  donations: "Political donations",
  domain: "Domain & DNS",
  property: "Land Registry",
  news: "News",
  llm: "LLM",
  accounts_pdf: "PDF accounts",
  customers: "Customers",
  customer_research: "Customer research",
  save: "Save",
};

export function LookupPanel({ onOpen }: { onOpen: (number: string) => void }) {
  const api = useApi();
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<LookupOptionsValue>(DEFAULT_OPTIONS);
  const [active, setActive] = useState<Job | null>(null);
  const [err, setErr] = useState<string>();
  const history = useLoad(() => api.lookups(), [active?.status]);

  // Coming back to this page while a lookup runs: pick it up again.
  useEffect(() => {
    if (active) return;
    const running = history.data?.lookups.find((j) => j.status === "running" || j.status === "queued");
    if (running) setActive(running);
  }, [history.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const busy = active?.status === "running" || active?.status === "queued";
  const start = async () => {
    setErr(undefined);
    try {
      setActive(await api.startLookup(query.trim(), toRequestOptions(options)));
    } catch (e) {
      setErr(String(e));
    }
  };

  return (
    <section className="inf-page inf-narrow">
      <header className="inf-page-head">
        <h1>New lookup</h1>
        <p className="inf-muted">Research a UK company by name or number. With the local LLM a full run takes several minutes; you can keep browsing meanwhile.</p>
      </header>

      <div className="inf-panel">
        <div className="inf-row">
          <input className="inf-input inf-grow" placeholder="Company name or number, e.g. 09461711" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Enter" && query.trim() && !busy && start()} autoFocus />
          <button className="inf-primary" disabled={!query.trim() || busy} onClick={start}>Start lookup</button>
        </div>
        <LookupOptions value={options} onChange={setOptions} />
        {err && <p className="inf-error">{err}</p>}
      </div>

      {active && <JobProgress job={active} onUpdate={setActive} onOpen={onOpen} />}

      {!!history.data?.lookups.length && (
        <section className="inf-block">
          <h2>This session</h2>
          <ul className="inf-list">
            {history.data.lookups.map((j) => (
              <li key={j.id}>
                <span className={`inf-badge ${j.status === "failed" ? "high" : j.status === "done" ? "new" : ""}`}>{j.status}</span>
                <span className="inf-grow">{j.result?.name ?? j.query}</span>
                {j.result?.company_number && <button className="inf-link" onClick={() => onOpen(j.result!.company_number!)}>Open</button>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}

/** Live stages of one lookup (replayed from the start when attaching). */
export function JobProgress({ job, onUpdate, onOpen }: { job: Job; onUpdate: (j: Job) => void; onOpen: (n: string) => void }) {
  const api = useApi();
  const [events, setEvents] = useState<ProgressEvent[]>([]);
  const busy = job.status === "running" || job.status === "queued";
  const now = useNow(busy);

  useEffect(() => {
    if (!busy) return;
    setEvents([]); // the stream replays every event from the start
    return api.watchLookup(job.id, (e) => setEvents((xs) => [...xs, e]), onUpdate);
  }, [job.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const stages = new Map<string, ProgressEvent>();
  for (const e of events) stages.set(e.stage, e);
  const elapsed = job.started_at ? duration(new Date(job.finished_at ?? now).getTime() - new Date(job.started_at).getTime()) : null;

  return (
    <div className="inf-panel inf-job">
      <div className="inf-row">
        <strong className="inf-grow">{job.result?.name ?? job.query}</strong>
        <span className="inf-muted">{job.status}{elapsed ? ` · ${elapsed}` : ""}</span>
      </div>
      {stages.size > 0 && (
        <ol className="inf-stages">
          {[...stages.values()].map((e) => (
            <li key={e.stage} className={e.status} title={e.message ?? ""}>{STAGE_LABELS[e.stage] ?? e.stage.replaceAll("_", " ")}</li>
          ))}
          {busy && <li className="pending">…</li>}
        </ol>
      )}
      <p className="inf-muted inf-small">{events.at(-1)?.message ?? (job.status === "queued" ? "Waiting for the previous lookup to finish" : "")}</p>
      {job.status === "done" && job.result?.company_number && (
        <button onClick={() => onOpen(job.result!.company_number!)}>
          Open {job.result.name}{job.result.changes ? ` · ${job.result.changes} changes since last time` : ""}
        </button>
      )}
      {job.status === "failed" && <p className="inf-error">{job.error?.message}</p>}
    </div>
  );
}

function useNow(ticking: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [ticking]);
  return now;
}

export function duration(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
}
