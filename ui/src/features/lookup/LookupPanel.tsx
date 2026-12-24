import { useEffect, useState } from "react";
import { useApi, useLoad } from "../../api/client";
import type { Job, ProgressEvent } from "../../api/types";
import { DEFAULT_OPTIONS, LookupOptions, toRequestOptions, type LookupOptionsValue } from "./LookupOptions";
import { QuestionCard } from "./QuestionCard";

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
  insights: "Insights",
  question: "Your answers",
  save: "Save",
};

export function LookupPanel({ onOpen }: { onOpen: (number: string) => void }) {
  const api = useApi();
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<LookupOptionsValue>(DEFAULT_OPTIONS);
  const [active, setActive] = useState<Job | null>(null);
  const [err, setErr] = useState<string>();
  const history = useLoad(() => api.lookups(), [active?.status]);

  // Coming back to this page: pick up a running lookup, or show one that finished in the last
  // 15 minutes (so a failure that happened while you were elsewhere isn't missed).
  useEffect(() => {
    if (active || !history.data) return;
    const lookups = history.data.lookups.filter((j) => (j.kind ?? "lookup") === "lookup");
    const recent = (j: Job) => !!j.finished_at && Date.now() - new Date(j.finished_at).getTime() < 15 * 60_000;
    const pick = lookups.find((j) => j.status === "running" || j.status === "queued") ?? lookups.find(recent);
    if (pick) setActive(pick);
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
        <p className="inf-muted">
          Research a UK company by name or number. A full run takes a few minutes; you can keep browsing meanwhile. If
          something can't be settled, it asks you here.
        </p>
      </header>

      <div className="inf-panel">
        <div className="inf-row">
          <input
            className="inf-input inf-grow"
            placeholder="Company name or number, e.g. 09461711"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && query.trim() && !busy && start()}
            autoFocus
          />
          <button className="inf-primary" disabled={!query.trim() || busy} onClick={start}>
            Start lookup
          </button>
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
                {j.status === "done" && (j.result?.errors ?? 0) > 0 ? (
                  <span className="inf-badge high">done · {j.result!.errors} failed</span>
                ) : (
                  <span className={`inf-badge ${j.status === "failed" ? "high" : j.status === "done" ? "new" : ""}`}>
                    {j.status}
                  </span>
                )}
                <span className="inf-grow">
                  {j.kind === "insights" ? "Insights: " : ""}
                  {j.result?.name ?? j.query}
                </span>
                {j.result?.company_number && (
                  <button className="inf-link" onClick={() => onOpen(j.result!.company_number!)}>
                    Open
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}

/** Live stages of one lookup (replayed from the start when attaching). */
export function JobProgress({
  job,
  onUpdate,
  onOpen,
}: {
  job: Job;
  onUpdate: (j: Job) => void;
  onOpen: (n: string) => void;
}) {
  const api = useApi();
  const [events, setEvents] = useState<ProgressEvent[]>([]);
  const busy = job.status === "running" || job.status === "queued";
  const now = useNow(busy);

  useEffect(() => {
    if (!busy) {
      // Already finished: load its recorded stages once.
      let live = true;
      api.lookup(job.id).then(
        (j) => {
          if (live) {
            setEvents(j.events ?? []);
            onUpdate(j);
          }
        },
        () => {},
      );
      return () => {
        live = false;
      };
    }
    setEvents([]); // the stream replays every event from the start
    return api.watchLookup(job.id, (e) => setEvents((xs) => [...xs, e]), onUpdate);
  }, [job.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const stages = new Map<string, ProgressEvent>();
  for (const e of events) stages.set(e.stage, e);
  const failedSteps = [...stages.values()].filter((e) => e.status === "failed");
  const lastQuestion = events.filter((e) => e.stage === "question").at(-1);
  const question = busy && lastQuestion?.status === "started" ? lastQuestion.data?.question : null;
  const elapsed = job.started_at
    ? duration(new Date(job.finished_at ?? now).getTime() - new Date(job.started_at).getTime())
    : null;
  const resultErrors = (job.result?.issues ?? []).filter((i) => i.severity === "error");
  const resultWarnings = (job.result?.issues ?? []).filter((i) => i.severity === "warning");
  const problems = job.status === "failed" || failedSteps.length > 0 || resultErrors.length > 0;
  const title =
    job.kind === "insights" ? `Insights for ${job.result?.name ?? job.query}` : (job.result?.name ?? job.query);
  const statusText =
    job.status === "failed"
      ? "Failed"
      : job.status === "done"
        ? problems
          ? "Finished with problems"
          : "Finished"
        : job.status === "queued"
          ? "Queued"
          : question
            ? "Waiting for you"
            : "Running";

  return (
    <div className={`inf-panel inf-job ${problems ? "has-problems" : ""}`}>
      <div className="inf-row">
        <strong className="inf-grow">{title}</strong>
        <span className={`inf-job-status ${problems ? "bad" : job.status}`}>
          {statusText}
          {elapsed ? ` · ${elapsed}` : ""}
        </span>
      </div>
      {question && (
        <QuestionCard
          key={question.id}
          question={question}
          title="A question for you"
          onAnswer={async (answer) => {
            await api.answer(job.id, question.id, answer);
          }}
        />
      )}
      {stages.size > 0 && (
        <ol className="inf-stages">
          {[...stages.values()].map((e) => (
            <li key={e.stage} className={e.status} title={e.message ?? ""}>
              {e.status === "failed" && <span aria-hidden>✕ </span>}
              {STAGE_LABELS[e.stage] ?? e.stage.replaceAll("_", " ")}
            </li>
          ))}
          {busy && <li className="pending">…</li>}
        </ol>
      )}
      {!question && (
        <p className="inf-muted inf-small">
          {events.at(-1)?.message ?? (job.status === "queued" ? "Waiting for the previous job to finish" : "")}
        </p>
      )}

      {(failedSteps.length > 0 || job.status === "failed") && (
        <div className="inf-alert error" role="alert">
          <strong>
            {job.status === "failed"
              ? "This job failed."
              : `${failedSteps.length} step${failedSteps.length === 1 ? "" : "s"} failed${busy ? " so far" : ""}:`}
          </strong>
          <ul>
            {failedSteps.map((e) => (
              <li key={e.stage}>
                <strong>{STAGE_LABELS[e.stage] ?? e.stage}</strong>: {e.message ?? "no reason given"}
              </li>
            ))}
            {job.status === "failed" && <li>{job.error?.message}</li>}
          </ul>
        </div>
      )}
      {job.status === "done" && resultErrors.length > failedSteps.length && (
        <div className="inf-alert error">
          <strong>Problems found in the saved data:</strong>
          <ul>
            {resultErrors.map((i, n) => (
              <li key={n}>{i.title}</li>
            ))}
          </ul>
        </div>
      )}
      {job.status === "done" && resultWarnings.length > 0 && (
        <details className="inf-job-warnings">
          <summary>
            {resultWarnings.length} warning{resultWarnings.length === 1 ? "" : "s"}
          </summary>
          <ul>
            {resultWarnings.map((i, n) => (
              <li key={n}>{i.title}</li>
            ))}
          </ul>
        </details>
      )}

      {job.status === "done" && job.result?.company_number && (
        <button onClick={() => onOpen(job.result!.company_number!)}>
          Open {job.result.name}
          {job.result.changes ? ` · ${job.result.changes} changes since last time` : ""}
        </button>
      )}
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
