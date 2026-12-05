import { useRef, useState } from "react";
import { contrast, contrastLabel, isHex, similarPairs } from "./color";
import { BUILTIN_THEMES, FONTS } from "./presets";
import { sanitizePackage, slug } from "./sanitize";
import { useTheme } from "./ThemeProvider";
import { PALETTE_ROLES, type ThemeColors, type ThemePackage } from "./types";

const COLOR_FIELDS: [keyof ThemeColors, string, string][] = [
  ["bg", "Background", "Behind everything"],
  ["surface", "Surface", "Cards and panels"],
  ["fg", "Text", "Main text"],
  ["muted", "Secondary text", "Labels and hints"],
  ["line", "Lines", "Borders and dividers"],
  ["accent", "Accent", "Links, selection, buttons"],
  ["positive", "Positive", "Good / up"],
  ["warning", "Warning", "Needs attention"],
  ["danger", "Danger", "Failed / down"],
];

/** Appearance settings: pick a theme package, edit colours/fonts, import and export packages. */
export function ThemeSettingsPanel({ onClose }: { onClose: () => void }) {
  const { settings, setSettings, theme, hosted, all } = useTheme();
  const [msg, setMsg] = useState<string>();
  const file = useRef<HTMLInputElement>(null);
  const active = all.find((t) => t.id === settings.active) ?? BUILTIN_THEMES[0];
  const editable = !active.builtin;

  const select = (id: string) => setSettings((s) => ({ ...s, active: id }));
  const save = (pkg: ThemePackage) =>
    setSettings((s) => ({ ...s, custom: s.custom.map((t) => (t.id === pkg.id ? pkg : t)) }));

  /** Editing a built-in package makes an editable copy first. */
  const edit = (change: (t: ThemePackage) => ThemePackage) => {
    if (editable) return save(change(active));
    const base = {
      ...active,
      colors: { ...active.colors },
      palette: [...active.palette] as ThemePackage["palette"],
      fonts: { ...active.fonts },
    };
    let id = `${active.id}-custom`;
    for (let n = 2; all.some((t) => t.id === id); n++) id = `${active.id}-custom-${n}`;
    const copy = change({ ...base, id, name: `${active.name} (custom)`, builtin: false });
    setSettings((s) => ({ ...s, custom: [...s.custom, copy], active: copy.id }));
    setMsg(`Made an editable copy: ${copy.name}`);
  };

  const remove = (id: string) =>
    setSettings((s) => ({
      ...s,
      custom: s.custom.filter((t) => t.id !== id),
      active: s.active === id ? "informant-light" : s.active,
    }));

  const exportPkg = () => {
    const { builtin: _b, ...pkg } = active;
    const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${slug(active.name)}.theme.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importPkg = async (f: File) => {
    try {
      if (f.size > 64 * 1024) throw new Error("file is too large for a theme package");
      const clean = sanitizePackage(JSON.parse(await f.text()));
      if (!clean) throw new Error("not a theme package (needs a name, 9 hex colours and an 8-colour palette)");
      let id = slug(clean.name);
      for (let n = 2; all.some((t) => t.id === id); n++) id = `${slug(clean.name)}-${n}`;
      const pkg = { ...clean, id };
      setSettings((s) => ({ ...s, custom: [...s.custom, pkg], active: pkg.id }));
      setMsg(`Added ${pkg.name}`);
    } catch (e) {
      setMsg(`Couldn't import: ${e instanceof Error ? e.message : e}`);
    }
  };

  const textChecks: [string, string, string, boolean?][] = [
    ["Text on background", active.colors.fg, active.colors.bg],
    ["Text on surface", active.colors.fg, active.colors.surface],
    ["Secondary text", active.colors.muted, active.colors.surface],
    ["Accent on surface", active.colors.accent, active.colors.surface, true],
  ];
  const alike = similarPairs(active.palette);

  return (
    <div className="inf-settings-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="inf-settings" role="dialog" aria-label="Appearance settings">
        <header className="inf-settings-head">
          <h2>Appearance</h2>
          <span className="inf-grow" />
          <button className="inf-icon-btn" onClick={onClose} aria-label="Close settings">
            ×
          </button>
        </header>

        {hosted && (
          <section>
            <p className="inf-small">
              Colours, font and corners follow the hub's theme: change them in the hub's settings. The choices below
              apply when the app runs on its own.
            </p>
          </section>
        )}

        <section>
          <h4>Theme packages</h4>
          <div className="inf-theme-grid">
            {all.map((t) => (
              <button
                key={t.id}
                className={`inf-theme-card ${t.id === settings.active ? "on" : ""}`}
                onClick={() => select(t.id)}
                style={{
                  background: t.colors.bg,
                  color: t.colors.fg,
                  borderColor: t.id === settings.active ? t.colors.accent : t.colors.line,
                }}
              >
                <span className="inf-theme-swatches">
                  <i style={{ background: t.colors.surface, borderColor: t.colors.line }} />
                  <i style={{ background: t.colors.accent }} />
                  {t.palette.slice(0, 5).map((p, i) => (
                    <i key={i} style={{ background: p }} />
                  ))}
                </span>
                <span className="inf-theme-name">{t.name}</span>
                <span className="inf-theme-meta" style={{ color: t.colors.muted }}>
                  {t.mode}
                  {t.builtin ? "" : " · custom"}
                </span>
              </button>
            ))}
          </div>
          <div className="inf-row inf-settings-actions">
            <button onClick={() => file.current?.click()}>Import package…</button>
            <button onClick={exportPkg}>Export “{active.name}”</button>
            {editable && (
              <button className="inf-danger-btn" onClick={() => remove(active.id)}>
                Delete
              </button>
            )}
            <input
              ref={file}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) importPkg(f);
                e.target.value = "";
              }}
            />
          </div>
          {msg && <p className="inf-muted inf-small">{msg}</p>}
        </section>

        <section>
          <label className="inf-check-row">
            <input
              type="checkbox"
              checked={settings.followSystem}
              onChange={(e) => setSettings((s) => ({ ...s, followSystem: e.target.checked }))}
            />
            Use a dark theme when Windows is in dark mode
          </label>
          {settings.followSystem && (
            <select
              className="inf-input"
              value={settings.darkId}
              onChange={(e) => setSettings((s) => ({ ...s, darkId: e.target.value }))}
            >
              {all
                .filter((t) => t.mode === "dark")
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
            </select>
          )}
          {theme.id !== active.id && (
            <p className="inf-muted inf-small">Showing {theme.name} because Windows is in dark mode.</p>
          )}
        </section>

        <section>
          <div className="inf-row">
            <h4 className="inf-grow">Colours</h4>
            {!editable && <span className="inf-muted inf-small">Editing makes a copy</span>}
          </div>
          <div className="inf-color-grid">
            {COLOR_FIELDS.map(([k, l, hint]) => (
              <ColorField
                key={k}
                label={l}
                hint={hint}
                value={active.colors[k]}
                onChange={(v) => edit((t) => ({ ...t, colors: { ...t.colors, [k]: v } }))}
              />
            ))}
          </div>
          <div className="inf-contrast">
            {textChecks.map(([l, fg, bg, large]) => {
              const r = contrast(fg, bg);
              const c = contrastLabel(r, large);
              return (
                <div key={l} className={c.ok ? "" : "bad"}>
                  <span>{l}</span>
                  <span>
                    {r.toFixed(1)}:1 <b>{c.label}</b>
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <section>
          <h4>Section palette</h4>
          <p className="inf-muted inf-small">
            Each colour always marks the same thing: a section of the company page, a timeline type, a kind of link in
            the network.
          </p>
          <div className="inf-color-grid">
            {active.palette.map((p, i) => (
              <ColorField
                key={i}
                label={`${i + 1}. ${PALETTE_ROLES[i]}`}
                value={p}
                onChange={(v) =>
                  edit((t) => {
                    const pal = [...t.palette] as ThemePackage["palette"];
                    pal[i] = v;
                    return { ...t, palette: pal };
                  })
                }
              />
            ))}
          </div>
          {alike.length > 0 && (
            <p className="inf-alert warning inf-small">
              Colours that look alike: {alike.map(([a, b, d]) => `${a + 1} & ${b + 1} (${d})`).join(", ")}. Pick more
              different hues so sections stay distinguishable.
            </p>
          )}
        </section>

        <section>
          <h4>Type & spacing</h4>
          <div className="inf-color-grid">
            {(["heading", "reading", "ui"] as const).map((k) => (
              <label key={k} className="inf-field">
                <span className="inf-field-label">
                  {k === "ui" ? "Interface" : k === "reading" ? "Reading (summaries, insights)" : "Headings"}
                </span>
                <select
                  className="inf-input"
                  value={active.fonts[k]}
                  onChange={(e) => edit((t) => ({ ...t, fonts: { ...t.fonts, [k]: e.target.value } }))}
                  style={{ fontFamily: FONTS[active.fonts[k]]?.stack }}
                >
                  {Object.entries(FONTS).map(([id, f]) => (
                    <option key={id} value={id} style={{ fontFamily: f.stack }}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <label className="inf-field">
              <span className="inf-field-label">Spacing</span>
              <select
                className="inf-input"
                value={active.density}
                onChange={(e) => edit((t) => ({ ...t, density: e.target.value as ThemePackage["density"] }))}
              >
                <option value="comfortable">Comfortable</option>
                <option value="compact">Compact</option>
              </select>
            </label>
            <label className="inf-field">
              <span className="inf-field-label">Corner radius · {active.radius}px</span>
              <input
                type="range"
                className="inf-range"
                min={0}
                max={20}
                value={active.radius}
                onChange={(e) => edit((t) => ({ ...t, radius: +e.target.value }))}
              />
            </label>
            <label className="inf-field">
              <span className="inf-field-label">Mode</span>
              <select
                className="inf-input"
                value={active.mode}
                onChange={(e) => edit((t) => ({ ...t, mode: e.target.value as ThemePackage["mode"] }))}
              >
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </label>
          </div>
          {editable && (
            <label className="inf-field inf-block">
              <span className="inf-field-label">Package name</span>
              <input
                className="inf-input"
                value={active.name}
                onChange={(e) => save({ ...active, name: e.target.value })}
              />
            </label>
          )}
        </section>
      </aside>
    </div>
  );
}

function ColorField({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const [text, setText] = useState(value);
  const [focused, setFocused] = useState(false);
  const shown = focused ? text : value;
  return (
    <label className="inf-color-field" title={hint}>
      <input
        type="color"
        value={isHex(value) && value.length === 7 ? value : "#000000"}
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="inf-color-text">
        <span className="inf-color-label">{label}</span>
        <input
          className="inf-color-hex"
          value={shown}
          spellCheck={false}
          onFocus={() => {
            setText(value);
            setFocused(true);
          }}
          onBlur={() => setFocused(false)}
          onChange={(e) => {
            setText(e.target.value);
            if (isHex(e.target.value)) onChange(e.target.value);
          }}
        />
      </span>
    </label>
  );
}
