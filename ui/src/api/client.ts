import { createContext, useContext, useEffect, useState } from "react";
import type { CompanyEntry, DataIssue, GraphData, Job, ModelChoice, ModelList, ProgressEvent, ReadyStatus } from "./types";

export function createApi(base: string, token?: string) {
  const headers: Record<string, string> = token ? { "X-Hub-Token": token } : {};

  async function get<T>(path: string): Promise<T> {
    const r = await fetch(base + path, { headers });
    if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`);
    return r.json() as Promise<T>;
  }

  async function post(path: string): Promise<void> {
    const r = await fetch(base + path, { method: "POST", headers });
    if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`);
  }

  return {
    companies: (q?: string) =>
      get<{ companies: CompanyEntry[]; current_schema?: string; output_dir?: string }>(`/api/companies${q ? `?q=${encodeURIComponent(q)}` : ""}`),
    company: (n: string) =>
      get<{ profile: any; history: any; current_schema?: string; file: string; path?: string; output_dir?: string; unreadable_sections?: string[]; issues?: DataIssue[] }>(
        `/api/companies/${encodeURIComponent(n)}`),
    raw: (n: string) => get<{ file: string; path: string; bytes: number; json: unknown }>(`/api/companies/${encodeURIComponent(n)}/raw`),
    reveal: (n: string) => post(`/api/companies/${encodeURIComponent(n)}/reveal`),
    revealOutput: () => post("/api/output/reveal"),
    changes: (n: string) => get<{ changes: any }>(`/api/companies/${encodeURIComponent(n)}/changes`),
    graph: (focus?: string, hops = 2) =>
      get<GraphData>(focus ? `/api/graph?focus=${encodeURIComponent(focus)}&hops=${hops}` : "/api/graph"),
    lookups: () => get<{ lookups: Job[] }>("/api/lookups"),
    lookup: (id: string) => get<Job & { events: ProgressEvent[] }>(`/api/lookups/${id}`),
    status: (m?: ModelChoice | null) =>
      get<ReadyStatus>(m ? `/api/status?backend=${m.backend}&model=${encodeURIComponent(m.model)}` : "/api/status"),
    models: () => get<ModelList>("/api/models"),
    async startInsights(number: string, options: Record<string, unknown>): Promise<Job> {
      const r = await fetch(`${base}/api/companies/${encodeURIComponent(number)}/insights`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ options }),
      });
      if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`);
      return r.json();
    },
    async startLookup(query: string, options: Record<string, unknown>): Promise<Job> {
      const r = await fetch(base + "/api/lookups", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ query, options }),
      });
      if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`);
      return r.json();
    },
    /** Progress stream; EventSource can't send headers, so the token goes in the query. */
    watchLookup(id: string, onEvent: (e: ProgressEvent) => void, onEnd: (j: Job) => void) {
      const q = token ? `?token=${encodeURIComponent(token)}` : "";
      const es = new EventSource(`${base}/api/lookups/${id}/events${q}`);
      es.onmessage = (m) => onEvent(JSON.parse(m.data));
      es.addEventListener("end", (m) => {
        onEnd(JSON.parse((m as MessageEvent).data));
        es.close();
      });
      return () => es.close();
    },
  };
}

export type Api = ReturnType<typeof createApi>;
export const ApiContext = createContext<Api | null>(null);

export function useApi(): Api {
  const api = useContext(ApiContext);
  if (!api) throw new Error("useApi outside InformantModule");
  return api;
}

/** Tiny fetch hook: { data, error, loading, reload }. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    load().then(
      (data) => live && setState({ data, loading: false }),
      (e) => live && setState({ error: String(e), loading: false }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}
