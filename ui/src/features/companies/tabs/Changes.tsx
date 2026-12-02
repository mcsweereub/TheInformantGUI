import { useState } from "react";
import { useApi, useLoad } from "../../../api/client";
import type { Change } from "../../../api/types";
import { label, Section, Stat } from "../parts";

// What changed between two kept lookups. Grouped by section; each row says in words whether it
// was added, removed or changed (the coloured dot only repeats that), and changed values show
// before -> after.
const KIND: Record<Change["kind"], { word: string; color: string }> = {
  added: { word: "New", color: "var(--inf-new)" },
  removed: { word: "Gone", color: "var(--inf-warning)" },
  changed: { word: "Changed", color: "var(--inf-accent)" },
};

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

export function Changes({ number }: { number: string }) {
  const api = useApi();
  const history = useLoad(() => api.history(number), [number]);
  const [since, setSince] = useState<string>();
  const changes = useLoad(() => api.changes(number, since), [number, since]);
  const lookups = history.data?.lookups ?? [];
  const earlier = lookups.slice(0, -1).reverse(); // newest first, excluding the latest
  const c = changes.data?.changes;

  const groups = new Map<string, Change[]>();
  for (const ch of c?.changes ?? []) groups.set(ch.section, [...(groups.get(ch.section) ?? []), ch]);
  const count = (k: Change["kind"]) => (c?.changes ?? []).filter((x) => x.kind === k).length;

  return (
    <div className="inf-tab-grid">
      <Section
        title="Changes between lookups"
        wide
        count={c?.changes.length}
        actions={
          earlier.length > 1 ? (
            <label className="inf-small inf-muted">
              Compare the latest with{" "}
              <select
                className="inf-select-inline"
                value={since ?? earlier[0].id}
                onChange={(e) => setSince(e.target.value === earlier[0].id ? undefined : e.target.value)}
              >
                {earlier.map((s, i) => (
                  <option key={s.id} value={s.id}>
                    {when(s.at)}
                    {i === 0 ? " (previous)" : ""}
                  </option>
                ))}
              </select>
            </label>
          ) : undefined
        }
      >
        {changes.error && <p className="inf-error">{changes.error}</p>}
        {!c && !changes.loading && (
          <p className="inf-muted">
            Only one lookup of this company has been kept so far. Recheck it later to see what changes.
          </p>
        )}
        {c && (
          <>
            <p className="inf-muted inf-small">
              From the lookup of {when(c.previous_at)} to the latest, {when(c.current_at)}. {lookups.length} lookups
              kept.
            </p>
            {c.changes.length > 0 && (
              <div className="inf-stats">
                <Stat label="New" value={count("added")} />
                <Stat label="Changed" value={count("changed")} />
                <Stat label="Gone" value={count("removed")} />
              </div>
            )}
            {c.changes.length === 0 ? (
              <p>Nothing that matters changed between these two lookups.</p>
            ) : (
              <div className="inf-change-groups">
                {[...groups.entries()].map(([section, rows]) => (
                  <div key={section}>
                    <h4>
                      {label(section)} <span className="inf-muted inf-small">{rows.length}</span>
                    </h4>
                    <ul className="inf-change-rows">
                      {rows.map((r, i) => (
                        <li key={i}>
                          <span className="inf-change-kind" style={{ ["--k" as string]: KIND[r.kind].color }}>
                            {KIND[r.kind].word}
                          </span>
                          <div>
                            {r.kind === "changed" && r.before != null && r.after != null ? (
                              <>
                                <div>{sentence(r.summary.split(":")[0])}</div>
                                <div className="inf-change-diff">
                                  <del>{r.before}</del>
                                  <span aria-hidden>→</span>
                                  <ins>{r.after}</ins>
                                </div>
                              </>
                            ) : (
                              sentence(r.summary)
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
            {c.not_compared.length > 0 && (
              <p className="inf-muted inf-small">
                Not compared (only one of the two lookups checked them): {c.not_compared.map(label).join(", ")}.
              </p>
            )}
          </>
        )}
      </Section>
    </div>
  );
}

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
