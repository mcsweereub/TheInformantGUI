// Typed client for the app's local API. The session token is only ever sent in the X-Hub-Token
// header (never in a URL), including for the progress stream.
import { createContext, useContext, useEffect, useState } from "react";
import type {
  CompanyEntry,
  Comparison,
  ComponentStatus,
  DataIssue,
  GraphData,
  Job,
  ModelChoice,
  ModelList,
  Places,
  ProgressEvent,
  ReadyStatus,
  Snapshot,
} from "./types";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface CompanyResponse {
  profile: any;
  history: any;
  current_schema?: string;
  file: string;
  path?: string;
  output_dir?: string;
  unreadable_sections?: string[];
  issues?: DataIssue[];
}

const enc = encodeURIComponent;

export function createApi(base: string, token?: string) {
  const auth: Record<string, string> = token ? { "X-Hub-Token": token } : {};

  async function request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    const r = await fetch(base + path, {
      method,
      headers: body === undefined ? auth : { ...auth, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "omit",
    });
    if (!r.ok) {
      let code = "error";
      let message = `${r.status} ${r.statusText}`;
      try {
        const j = await r.json();
        const d = j.detail ?? j.error ?? {};
        if (typeof d === "object" && !Array.isArray(d)) {
          code = d.code ?? code;
          message = d.message ?? message;
        } else if (Array.isArray(d)) {
          code = "invalid";
          message = d.map((x: any) => x.msg).join("; ");
        }
      } catch {
        /* not JSON */
      }
      throw new ApiError(r.status, code, message);
    }
    return (r.status === 204 ? undefined : await r.json()) as T;
  }

  const get = <T>(path: string) => request<T>("GET", path);
  const post = <T>(path: string, body?: unknown) => request<T>("POST", path, body ?? {});

  return {
    companies: (q?: string) =>
      get<{ companies: CompanyEntry[]; current_schema?: string; output_dir?: string }>(
        `/api/companies${q ? `?q=${enc(q)}` : ""}`,
      ),
    company: (n: string) => get<CompanyResponse>(`/api/companies/${enc(n)}`),
    raw: (n: string) =>
      get<{ file: string; path: string; bytes: number; json: unknown }>(`/api/companies/${enc(n)}/raw`),
    changes: (n: string, since?: string) =>
      get<{ changes: Comparison | null }>(`/api/companies/${enc(n)}/changes${since ? `?since=${enc(since)}` : ""}`),
    history: (n: string) => get<{ lookups: Snapshot[] }>(`/api/companies/${enc(n)}/history`),
    places: (n: string) => get<Places>(`/api/companies/${enc(n)}/places`),
    reveal: (n: string) => post<void>(`/api/companies/${enc(n)}/reveal`),
    revealOutput: () => post<void>("/api/output/reveal"),
    graph: (focus?: string, hops = 2) =>
      get<GraphData>(focus ? `/api/graph?focus=${enc(focus)}&hops=${hops}` : "/api/graph"),
    status: (m?: ModelChoice | null) =>
      get<ReadyStatus>(m ? `/api/status?backend=${m.backend}&model=${enc(m.model)}` : "/api/status"),
    models: () => get<ModelList>("/api/models"),
    checkModels: () => post<ModelList>("/api/models/check"),
    components: () => get<ComponentStatus>("/api/components"),
    installComponents: () => post<ComponentStatus>("/api/components/install"),
    lookups: () => get<{ lookups: Job[] }>("/api/lookups"),
    lookup: (id: string) => get<Job & { events: ProgressEvent[] }>(`/api/lookups/${enc(id)}`),
    startLookup: (query: string, options: Record<string, unknown>) => post<Job>("/api/lookups", { query, options }),
    answer: (id: string, question_id: string, answer: string | null) =>
      post<Job>(`/api/lookups/${enc(id)}/answer`, { question_id, answer }),
    answerOpenQuestion: (n: string, question_id: string, answer: string) =>
      post<void>(`/api/companies/${enc(n)}/answers`, { question_id, answer }),
    startInsights: (number: string, options: Record<string, unknown>) =>
      post<Job>(`/api/companies/${enc(number)}/insights`, { options }),

    /** Follow a job's progress (server-sent events read with fetch, so the token stays in a header).
     *  Returns a function that stops listening. */
    watchLookup(id: string, onEvent: (e: ProgressEvent) => void, onEnd: (j: Job) => void): () => void {
      const abort = new AbortController();
      (async () => {
        const r = await fetch(`${base}/api/lookups/${enc(id)}/events`, {
          headers: auth,
          signal: abort.signal,
          credentials: "omit",
        });
        if (!r.ok || !r.body) return;
        const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) return;
          buffer += value;
          let cut: number;
          while ((cut = buffer.indexOf("\n\n")) >= 0) {
            const block = buffer.slice(0, cut);
            buffer = buffer.slice(cut + 2);
            let event = "message";
            const data: string[] = [];
            for (const line of block.split("\n")) {
              if (line.startsWith("event:")) event = line.slice(6).trim();
              else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
            }
            if (!data.length) continue; // keep-alive comment
            const payload = JSON.parse(data.join("\n"));
            if (event === "end") {
              onEnd(payload);
              abort.abort();
              return;
            }
            onEvent(payload);
          }
        }
      })().catch(() => {
        /* aborted or connection lost */
      });
      return () => abort.abort();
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
      (e) => live && setState({ error: e instanceof Error ? e.message : String(e), loading: false }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}
