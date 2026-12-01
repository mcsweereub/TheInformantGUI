import { useMemo, useState } from "react";
import { useApi, useLoad } from "../../../api/client";

/** The saved file exactly as written: a collapsible tree, a search, and a raw text view. */
export function JsonView({ number, onReveal }: { number: string; onReveal: () => void }) {
  const api = useApi();
  const { data, error, loading } = useLoad(() => api.raw(number), [number]);
  const [mode, setMode] = useState<"tree" | "text">("tree");
  const [q, setQ] = useState("");
  const [depth, setDepth] = useState(1);
  const [copied, setCopied] = useState(false);
  const text = useMemo(() => (data ? JSON.stringify(data.json, null, 2) : ""), [data]);

  if (error) return <p className="inf-error">{error}</p>;
  if (loading || !data) return <p className="inf-muted">Loading the saved file…</p>;

  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="inf-json">
      <div className="inf-json-bar">
        <code className="inf-path" title={data.path}>
          {data.path}
        </code>
        <span className="inf-muted inf-small">{(data.bytes / 1024).toFixed(1)} KB</span>
        <span className="inf-grow" />
        <button onClick={onReveal}>Show in folder</button>
        <button onClick={copy}>{copied ? "Copied" : "Copy JSON"}</button>
      </div>
      <div className="inf-json-bar">
        <div className="inf-segmented">
          <button className={mode === "tree" ? "on" : ""} onClick={() => setMode("tree")}>
            Tree
          </button>
          <button className={mode === "text" ? "on" : ""} onClick={() => setMode("text")}>
            Text
          </button>
        </div>
        {mode === "tree" && (
          <>
            <input
              className="inf-input inf-json-search"
              placeholder="Find a key or value"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <button onClick={() => setDepth(99)}>Expand all</button>
            <button onClick={() => setDepth(1)}>Collapse</button>
          </>
        )}
      </div>
      <div className="inf-json-body">
        {mode === "text" ? (
          <pre className="inf-json-text">{text}</pre>
        ) : (
          <Node k={null} v={data.json} depth={0} open={depth} q={q.trim().toLowerCase()} key={`${depth}-${q}`} />
        )}
      </div>
    </div>
  );
}

const matches = (v: unknown, q: string): boolean => {
  if (!q) return true;
  if (v == null || typeof v !== "object") return String(v).toLowerCase().includes(q);
  return Object.entries(v as object).some(([k, x]) => k.toLowerCase().includes(q) || matches(x, q));
};

function Node({ k, v, depth, open, q }: { k: string | null; v: unknown; depth: number; open: number; q: string }) {
  const isObj = v != null && typeof v === "object";
  const [expanded, setExpanded] = useState(depth < open || (!!q && isObj && matches(v, q)));
  if (q && !(k?.toLowerCase().includes(q) || matches(v, q))) return null;
  const keyEl = k != null && <span className={`inf-jk ${q && k.toLowerCase().includes(q) ? "hit" : ""}`}>{k}</span>;

  if (!isObj) {
    const cls = v === null ? "null" : typeof v;
    const shown = typeof v === "string" ? `"${v}"` : String(v);
    return (
      <div className="inf-jrow" style={{ paddingLeft: depth * 16 }}>
        {keyEl}
        {keyEl && <span className="inf-jp">: </span>}
        <span className={`inf-jv ${cls} ${q && shown.toLowerCase().includes(q) ? "hit" : ""}`}>{shown}</span>
      </div>
    );
  }
  const entries = Object.entries(v as object);
  const arr = Array.isArray(v);
  const summary = arr ? `[${entries.length}]` : `{${entries.length}}`;
  return (
    <div>
      <div className="inf-jrow inf-jtoggle" style={{ paddingLeft: depth * 16 }} onClick={() => setExpanded(!expanded)}>
        <span className="inf-jcaret">{entries.length ? (expanded ? "▾" : "▸") : " "}</span>
        {keyEl ?? <span className="inf-jk">profile</span>}
        <span className="inf-muted inf-small"> {summary}</span>
      </div>
      {expanded &&
        entries.map(([ck, cv]) => <Node key={ck} k={arr ? `${ck}` : ck} v={cv} depth={depth + 1} open={open} q={q} />)}
    </div>
  );
}
