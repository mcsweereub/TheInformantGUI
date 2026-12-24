// Shapes from the API. Saved profiles may come from older schemas: treat every field as optional.

export interface CompanyEntry {
  company_number: string;
  name: string;
  status?: string | null;
  incorporated_on?: string | null;
  description?: string | null;
  sectors?: string[];
  turnover?: number | null;
  net_assets?: number | null;
  employees?: number | null;
  ultimate_parent?: string | null;
  flags?: { high: number; warning: number; info: number };
  generated_at?: string;
  schema_version?: string;
  lookups?: number;
  changes_since_previous?: number | null;
}

export interface ModelChoice {
  backend: "claude_code" | "claude" | "ollama";
  model: string;
}

export interface ModelList {
  current: ModelChoice;
  ollama_running: boolean;
  checked_at?: string | null;
  check?: ModelCheck;
  models: (ModelChoice & { notes: string; available: boolean })[];
}

/** What "Check for new models" found. */
export interface ModelCheck {
  claude_code: string[];
  api: string[];
  unavailable: Record<string, string>;
  new: string[];
  api_key: "missing" | "ok" | "rejected" | "unknown";
  cli_version?: string | null;
  notes: string[];
}

/** The other programs lookups use, and how installing them is going. */
export interface ComponentStatus {
  components: {
    id: string;
    name: string;
    purpose: string;
    state: "ok" | "missing" | "needs_you";
    detail: string | null;
    error: string | null;
  }[];
  busy: boolean;
  installing: string | null;
}

export interface Question {
  id: string;
  text: string;
  why?: string | null;
  options: { value: string; label: string; detail?: string | null }[];
  free_text: boolean;
  placeholder?: string | null;
}

export interface ReadyStatus {
  companies_house_key: boolean;
  running: boolean;
  llm: ModelChoice & { ready: boolean; problem: string | null };
}

export type NodeKind = "company" | "organisation" | "public_body" | "party";

export interface GraphNode {
  id: string;
  kind: NodeKind;
  name: string;
  company_number?: string | null;
  country?: string | null;
  status?: string | null;
  saved: boolean;
  hop?: number;
}

export interface GraphEdge {
  source: string;
  target: string;
  type: string;
  directed: boolean;
  evidence: string[];
  data: string[];
  count?: number | null;
  value?: number | null;
}

export interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
  focus?: string;
}

export interface ProgressEvent {
  stage: string;
  status: "started" | "progress" | "done" | "skipped" | "failed";
  message?: string | null;
  data?: { question?: Question | null };
  ts: string;
}

export interface DataIssue {
  severity: "error" | "warning" | "info";
  section: string;
  title: string;
  detail?: string | null;
}

export interface Job {
  id: string;
  kind?: "lookup" | "insights";
  query: string;
  status: "queued" | "running" | "done" | "failed";
  created_at?: string;
  started_at?: string | null;
  finished_at?: string | null;
  result?: {
    company_number?: string;
    name?: string;
    changes?: number | null;
    issues?: DataIssue[];
    errors?: number;
    warnings?: number;
    insights?: number;
    notes?: string[];
  } | null;
  error?: { code: string; message: string } | null;
  question?: Question | null;
  last_event?: ProgressEvent | null;
}

/** One kept copy of a lookup; `id` is its UTC timestamp (e.g. 20261130T193444Z). */
export interface Snapshot {
  id: string;
  at: string;
}

export interface Change {
  section: string;
  kind: "added" | "removed" | "changed";
  summary: string;
  before?: string | null;
  after?: string | null;
}

export interface Comparison {
  company_number?: string | null;
  name: string;
  previous_at: string;
  current_at: string;
  changes: Change[];
  not_compared: string[];
}

export interface Place {
  title_number?: string;
  address?: string;
  postcode: string;
  tenure?: string;
  price_paid?: number | null;
  owner_since?: string | null;
  lat: number;
  lon: number;
}

export interface Places {
  points: Place[];
  titles: number;
  unplaced: number;
  error?: string | null;
}
