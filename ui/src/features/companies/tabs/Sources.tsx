import { Ext, fmtDate, label, Section, sourceName, type P } from "../parts";

/** Walk the profile for every `sources` list and every `notes` list, with the section they're in. */
function collect(p: P) {
  const sources = new Map<string, { name: string; url?: string; retrieved_at?: string; sections: Set<string> }>();
  const notes: { section: string; text: string }[] = [];
  const walk = (v: any, section: string) => {
    if (Array.isArray(v)) {
      v.forEach((x) => walk(x, section));
      return;
    }
    if (!v || typeof v !== "object") return;
    for (const [k, x] of Object.entries(v)) {
      if (k === "sources" && Array.isArray(x)) {
        for (const s of x as any[]) {
          const key = `${s.name}|${s.url ?? ""}`;
          const cur = sources.get(key) ?? {
            name: s.name,
            url: s.url,
            retrieved_at: s.retrieved_at,
            sections: new Set<string>(),
          };
          cur.sections.add(section);
          sources.set(key, cur);
        }
      } else if (k === "notes" && Array.isArray(x)) {
        for (const t of x as string[]) notes.push({ section, text: t });
      } else if (k !== "references") walk(x, section);
    }
  };
  for (const [section, v] of Object.entries(p)) walk(v, section);
  return { sources: [...sources.values()], notes };
}

export function Sources({ p }: { p: P }) {
  const { sources, notes } = collect(p);
  const byName = new Map<string, typeof sources>();
  for (const s of sources) byName.set(s.name, [...(byName.get(s.name) ?? []), s]);
  const refs: any[] = p.wikipedia?.references ?? [];

  return (
    <div className="inf-tab-grid">
      <Section title="Where this profile came from" count={sources.length} wide>
        <p className="inf-muted inf-small">
          Researched {fmtDate(p.generated_at)} for the query “{p.query}”. Schema {p.schema_version}.
        </p>
        {[...byName.entries()].map(([name, list]) => (
          <div key={name} className="inf-src-group">
            <h4>
              {sourceName(name)} <span className="inf-muted">({list.length})</span>
            </h4>
            <ul className="inf-plain">
              {list.map((s, i) => (
                <li key={i}>
                  {s.url ? (
                    <Ext href={s.url}>{s.url.replace(/^https?:\/\//, "")}</Ext>
                  ) : (
                    <span className="inf-muted">no link</span>
                  )}
                  <span className="inf-muted inf-small">
                    {" "}
                    · {[...s.sections].map(label).join(", ")}
                    {s.retrieved_at ? ` · ${fmtDate(s.retrieved_at)}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Section>

      {notes.length > 0 && (
        <Section title="Notes from the lookup" count={notes.length} wide>
          <p className="inf-muted inf-small">What TheInformant skipped, couldn't read or wants you to know.</p>
          <ul className="inf-notes">
            {notes.map((n, i) => (
              <li key={i}>
                <span className="inf-badge">{label(n.section)}</span> {n.text}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {refs.length > 0 && (
        <Section title="Wikipedia references" count={refs.length} wide>
          <ol className="inf-refs">
            {refs.map((r, i) => (
              <li key={i}>
                {r.url ? <Ext href={r.url}>{r.title ?? r.text}</Ext> : r.text}
                {r.title && r.text !== r.title && <span className="inf-muted inf-small"> {r.text}</span>}
              </li>
            ))}
          </ol>
        </Section>
      )}
    </div>
  );
}
