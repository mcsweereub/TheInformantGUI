import { useEffect, useMemo, useRef, useState } from "react";
import { useApi, useLoad } from "../../api/client";
import type { ModelCheck, ModelChoice, ModelList } from "../../api/types";
import { MissingParts } from "./MissingParts";

export interface LookupOptionsValue {
  web: boolean;
  llm: boolean;
  web_search: boolean;
  ask: boolean;
  model: ModelChoice | null;
}

export const DEFAULT_OPTIONS: LookupOptionsValue = { web: true, llm: true, web_search: false, ask: true, model: null };

/** What the API's research_company receives. */
export function toRequestOptions(v: LookupOptionsValue): Record<string, unknown> {
  return {
    web: v.web,
    llm: v.llm,
    web_search: v.web_search,
    ask: v.ask,
    ...(v.llm && v.model ? { model: v.model } : {}),
  };
}

/** Model picker + source toggles + readiness warnings, shared by New lookup and Recheck. */
export function LookupOptions({
  value,
  onChange,
}: {
  value: LookupOptionsValue;
  onChange: (v: LookupOptionsValue) => void;
}) {
  const api = useApi();
  const { models, check, checking, found, error } = useModels();
  const set = (patch: Partial<LookupOptionsValue>) => onChange({ ...value, ...patch });

  // Start from the model TheInformant is configured with (its .env).
  useEffect(() => {
    if (!value.model && models) set({ model: models.current });
  }, [models]); // eslint-disable-line react-hooks/exhaustive-deps

  const status = useLoad(
    () => api.status(value.llm ? value.model : null),
    [value.llm, value.model?.backend, value.model?.model],
  );
  const problems = [
    status.data &&
      !status.data.companies_house_key &&
      "COMPANIES_HOUSE_API_KEY isn't set in TheInformant's .env, so lookups will fail.",
    value.llm && status.data?.llm.problem,
  ].filter(Boolean) as string[];

  return (
    <div className="inf-options">
      <div className="inf-field">
        <span className="inf-field-label">Model</span>
        <ModelPicker list={models} value={value.model} disabled={!value.llm} onChange={(model) => set({ model })} />
      </div>
      <button className="inf-model-check" disabled={checking} onClick={check}>
        {checking ? "Checking…" : "Check for new models"}
      </button>
      <div className="inf-toggles">
        <Toggle
          label="LLM"
          hint="Extract summary, products, history and more with the model"
          checked={value.llm}
          onChange={(llm) => set({ llm })}
        />
        <Toggle
          label="Website"
          hint="Find and read the company's website"
          checked={value.web}
          onChange={(web) => set({ web })}
        />
        <Toggle
          label="Web search"
          hint="Tavily search (uses your limited free allowance)"
          checked={value.web_search}
          onChange={(web_search) => set({ web_search })}
        />
        <Toggle
          label="Ask me"
          hint="Ask when something can't be settled: which company, its website, points its own pages leave unclear. Carries on by itself after 5 minutes."
          checked={value.ask}
          onChange={(ask) => set({ ask })}
        />
      </div>
      <ModelCheckResult found={found} error={error} onUse={(model) => set({ llm: true, model })} />
      <MissingParts />
      {problems.map((p) => (
        <p key={p} className="inf-notice">
          {p}
        </p>
      ))}
    </div>
  );
}

/** The model list, and a check for models released since. */
export function useModels() {
  const api = useApi();
  const first = useLoad(() => api.models(), []);
  const [updated, setUpdated] = useState<ModelList>();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string>();
  const check = async () => {
    setChecking(true);
    setError(undefined);
    try {
      setUpdated(await api.checkModels());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setChecking(false);
    }
  };
  return { models: updated ?? first.data, check, checking, found: updated?.check, error };
}

function ModelCheckResult({
  found,
  error,
  onUse,
}: {
  found?: ModelCheck;
  error?: string;
  onUse: (m: ModelChoice) => void;
}) {
  if (error) return <p className="inf-error">The check didn't work: {error}</p>;
  if (!found) return null;
  const learned = found.claude_code.length + found.api.length > 0;
  return (
    <div className="inf-model-found" role="status">
      {found.new.length > 0 ? (
        <p>
          New:{" "}
          {found.new.map((m) => (
            <span key={m}>
              <strong>{m}</strong>{" "}
              <button
                className="inf-link"
                onClick={() => onUse({ backend: found.claude_code.includes(m) ? "claude_code" : "claude", model: m })}
              >
                Use it
              </button>{" "}
            </span>
          ))}
        </p>
      ) : (
        learned && <p>No new models. The newest on your plan: {found.claude_code.join(", ") || "not checked"}.</p>
      )}
      {found.api_key === "rejected" && (
        <p className="inf-muted">
          Your ANTHROPIC_API_KEY was rejected by Anthropic. Nothing here needs it: choose a Claude Code model.
        </p>
      )}
      {found.notes.map((n) => (
        <p key={n} className="inf-muted">
          {n}.
        </p>
      ))}
    </div>
  );
}

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="inf-toggle" title={hint}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="inf-toggle-track" aria-hidden />
      {label}
    </label>
  );
}

/** Tag colour: both Claude routes share the Claude style. */
const tagClass = (backend: string) => (backend === "ollama" ? "ollama" : "claude");

/** Searchable combobox over Claude (via Claude Code or the API) + installed Ollama models. */
export function ModelPicker({
  list,
  value,
  disabled,
  onChange,
}: {
  list?: ModelList;
  value: ModelChoice | null;
  disabled: boolean;
  onChange: (m: ModelChoice) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hi, setHi] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  const items = useMemo(() => {
    const all = list?.models ?? [];
    const needle = q.trim().toLowerCase();
    return needle ? all.filter((m) => `${m.model} ${m.backend} ${m.notes}`.toLowerCase().includes(needle)) : all;
  }, [list, q]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const pick = (i: number) => {
    const m = items[i];
    if (!m || !m.available) return;
    onChange({ backend: m.backend, model: m.model });
    setOpen(false);
    setQ("");
  };

  const current = list?.models.find((m) => m.backend === value?.backend && m.model === value?.model);

  return (
    <div className={`inf-combo ${disabled ? "disabled" : ""}`} ref={box}>
      <input
        role="combobox"
        aria-expanded={open}
        disabled={disabled}
        placeholder={value ? value.model : "Loading models…"}
        value={open ? q : value ? value.model : ""}
        onFocus={() => {
          setOpen(true);
          setHi(0);
        }}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setHi(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setHi((h) => Math.min(h + 1, items.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHi((h) => Math.max(h - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            pick(hi);
          } else if (e.key === "Escape") setOpen(false);
        }}
      />
      {!open && value && (
        <span className={`inf-combo-tag ${tagClass(value.backend)}`}>
          {value.backend === "ollama"
            ? "local · free"
            : value.backend === "claude_code"
              ? "Claude Code · your plan"
              : "Claude API · paid"}
        </span>
      )}
      {open && (
        <ul className="inf-combo-list" role="listbox">
          {list && !list.ollama_running && (
            <li className="inf-combo-note">Ollama isn't running, so local models aren't listed.</li>
          )}
          {items.map((m, i) => (
            <li
              key={`${m.backend}:${m.model}`}
              role="option"
              aria-selected={m === current}
              className={`${i === hi ? "hi" : ""} ${m.available ? "" : "off"}`}
              onMouseEnter={() => setHi(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(i);
              }}
            >
              <span className={`inf-combo-tag ${tagClass(m.backend)}`}>
                {m.backend === "ollama" ? "local" : m.backend === "claude_code" ? "Claude Code" : "Claude API"}
              </span>
              <span className="inf-combo-name">{m.model}</span>
              <span className="inf-combo-notes">
                {m.available
                  ? m.notes
                  : m.backend === "claude_code"
                    ? "Claude Code not found"
                    : "needs a working API key"}
              </span>
            </li>
          ))}
          {items.length === 0 && <li className="inf-combo-note">No model matches “{q}”.</li>}
        </ul>
      )}
    </div>
  );
}
