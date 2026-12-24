import { useEffect, useState } from "react";
import { useApi, useLoad } from "../../../api/client";
import type { Job, ModelChoice } from "../../../api/types";
import { JobProgress } from "../../lookup/LookupPanel";
import { ModelPicker } from "../../lookup/LookupOptions";
import { fmtDate, label, type P } from "../parts";

const TOPIC_ORDER = [
  "overview",
  "financials",
  "ownership",
  "relationships",
  "risk",
  "market",
  "distinctive",
  "public_records",
  "data_quality",
];
const TONE = { positive: ["▲", "Positive"], neutral: ["●", "Neutral"], concern: ["▼", "Concern"] } as const;

/** Insights written by the LLM on request and saved into the profile's JSON. */
export function InsightsTab({ number, p, onSaved }: { number: string; p: P; onSaved: () => void }) {
  const api = useApi();
  const models = useLoad(() => api.models(), []);
  const [model, setModel] = useState<ModelChoice | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [err, setErr] = useState<string>();
  const ins = p.insights ?? {};
  const has = !!(ins.summary || ins.items?.length);
  const stale = has && ins.based_on && p.generated_at && ins.based_on < p.generated_at;
  const busy = job?.status === "queued" || job?.status === "running";

  useEffect(() => {
    if (!model && models.data) setModel(models.data.current);
  }, [models.data]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pick up an insights job for this company that is already queued or running.
  useEffect(() => {
    api.lookups().then(
      (r) => {
        const running = r.lookups.find(
          (j) => j.kind === "insights" && j.query === number && (j.status === "queued" || j.status === "running"),
        );
        if (running) setJob(running);
      },
      () => {},
    );
  }, [api, number]);

  const generate = async () => {
    setErr(undefined);
    try {
      setJob(await api.startInsights(number, model ? { model } : {}));
    } catch (e) {
      setErr(String(e));
    }
  };
  const update = (j: Job) => {
    setJob(j);
    if (j.status === "done") onSaved();
  };

  const controls = (
    <div className="inf-row inf-insight-controls">
      <ModelPicker list={models.data} value={model} disabled={busy} onChange={setModel} />
      <button className="inf-primary" disabled={busy || !model} onClick={generate}>
        {has ? "Regenerate insights" : "Generate insights"}
      </button>
    </div>
  );

  return (
    <div className="inf-insights">
      {!has && !busy && (
        <div className="inf-sec inf-pad inf-insight-empty">
          <h3>Generated insights</h3>
          <p className="inf-muted">
            The LLM reads everything in this profile (accounts, ownership, contracts, donations, property, news and data
            issues) and writes a short summary, observations and questions worth checking. The result is saved into the
            company's JSON file.
          </p>
          <p className="inf-muted inf-small">
            One model call. Usually about a minute with Claude, a few with a local model; you can keep browsing
            meanwhile. Individuals are never named, and figures that aren't in the data are thrown out.
          </p>
          {controls}
        </div>
      )}
      {err && <p className="inf-error">{err}</p>}
      {job && (busy || job.status === "failed") && <JobProgress job={job} onUpdate={update} onOpen={() => {}} />}

      {has && (
        <>
          <div className="inf-insight-meta">
            <span className="inf-muted inf-small">
              Written {fmtDate(ins.generated_at)}
              {ins.model ? ` by ${ins.model}` : ""}, from the lookup of {fmtDate(ins.based_on)}.
            </span>
            {stale && <span className="inf-badge warning">Older than the latest lookup</span>}
            <span className="inf-grow" />
            {!busy && controls}
          </div>
          {ins.summary && (
            <section className="inf-sec wide inf-insight-summary">
              <div className="inf-sec-body">
                <p className="inf-lede">{ins.summary}</p>
              </div>
            </section>
          )}
          <div className="inf-insight-grid">
            {[...(ins.items ?? [])]
              .sort((a: any, b: any) => TOPIC_ORDER.indexOf(a.topic) - TOPIC_ORDER.indexOf(b.topic))
              .map((it: any, i: number) => {
                const [icon, word] = TONE[it.tone as keyof typeof TONE] ?? TONE.neutral;
                return (
                  <article key={i} className={`inf-insight ${it.tone}`}>
                    <header>
                      <span className="inf-insight-topic">{label(it.topic)}</span>
                      <span className={`inf-insight-tone ${it.tone}`}>
                        {icon} {word}
                      </span>
                    </header>
                    <h4>{it.title}</h4>
                    <p>{it.detail}</p>
                  </article>
                );
              })}
          </div>
          {ins.questions?.length > 0 && (
            <section className="inf-sec inf-insight-questions">
              <header className="inf-sec-head">
                <h3>Worth checking next</h3>
              </header>
              <ol className="inf-sec-body">
                {ins.questions.map((q: string, i: number) => (
                  <li key={i}>{q}</li>
                ))}
              </ol>
            </section>
          )}
          {ins.notes?.length > 0 && (
            <p className="inf-muted inf-small">Checks on the answer: {ins.notes.join("; ")}.</p>
          )}
        </>
      )}
    </div>
  );
}
