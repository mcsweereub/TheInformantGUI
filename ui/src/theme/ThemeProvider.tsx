import { createContext, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useHostTheme } from "./host";
import { BUILTIN_THEMES, FONTS } from "./presets";
import { sanitizePackage } from "./sanitize";
import type { ThemePackage, ThemeSettings } from "./types";

// Settings are stored under a hub-wide key, so every app in the hub shares one appearance.
export const STORAGE_KEY = "hub.theme.v1";
const DEFAULTS: ThemeSettings = { active: "informant-light", followSystem: true, darkId: "informant-dark", custom: [] };

/** Stored settings, validated: the key is shared by every hub app, so nothing is trusted as-is. */
function load(): ThemeSettings {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (!v || typeof v !== "object") return DEFAULTS;
    const id = (x: unknown, fallback: string) => (typeof x === "string" && /^[a-z0-9-]{1,80}$/.test(x) ? x : fallback);
    const custom = (Array.isArray(v.custom) ? v.custom : [])
      .slice(0, 50)
      .map(sanitizePackage)
      .filter((t: ThemePackage | null): t is ThemePackage => !!t && !BUILTIN_THEMES.some((b) => b.id === t.id));
    return {
      active: id(v.active, DEFAULTS.active),
      darkId: id(v.darkId, DEFAULTS.darkId),
      followSystem: v.followSystem !== false,
      custom,
    };
  } catch {
    return DEFAULTS;
  }
}

interface ThemeContextValue {
  settings: ThemeSettings;
  setSettings: (s: ThemeSettings | ((s: ThemeSettings) => ThemeSettings)) => void;
  theme: ThemePackage; // the package in use right now
  hosted: boolean; // the host hub's theme is in use (its settings win over the stored ones)
  all: ThemePackage[]; // built-in + custom
  version: number; // bumps on every change (canvas renderers re-read colours)
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function useTheme(): ThemeContextValue {
  const v = useContext(ThemeContext);
  if (!v) throw new Error("useTheme outside ThemeProvider");
  return v;
}

function useSystemDark(): boolean {
  const q = typeof window !== "undefined" ? window.matchMedia?.("(prefers-color-scheme: dark)") : undefined;
  const [dark, setDark] = useState(!!q?.matches);
  useEffect(() => {
    if (!q) return;
    const on = (e: MediaQueryListEvent) => setDark(e.matches);
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, [q]);
  return dark;
}

/** The package as CSS custom properties. Apps map their own tokens onto these. */
export function themeVars(t: ThemePackage, hosted = false): CSSProperties {
  const c = t.colors;
  const vars: Record<string, string> = {
    "--hub-bg": c.bg,
    "--hub-surface": c.surface,
    "--hub-fg": c.fg,
    "--hub-muted": c.muted,
    "--hub-line": c.line,
    "--hub-accent": c.accent,
    "--hub-positive": c.positive,
    "--hub-warning": c.warning,
    "--hub-danger": c.danger,
    "--hub-font-ui": FONTS[t.fonts.ui]?.stack ?? FONTS.inter.stack,
    "--hub-font-reading": FONTS[t.fonts.reading]?.stack ?? FONTS["source-serif"].stack,
    "--hub-font-heading": FONTS[t.fonts.heading]?.stack ?? FONTS.inter.stack,
    "--hub-radius": `${t.radius}px`,
    "--hub-space": t.density === "compact" ? "0.78" : "1",
    "color-scheme": t.mode,
  };
  if (hosted) {
    // The hub has already set its own fonts on the page: take them from there, headings included.
    vars["--hub-font-ui"] = vars["--hub-font-reading"] = "var(--hub-font)";
    delete vars["--hub-font-heading"];
  }
  t.palette.forEach((p, i) => {
    vars[`--hub-p${i}`] = p;
  });
  return vars as CSSProperties;
}

export function ThemeProvider({
  children,
  override,
}: {
  children: (vars: CSSProperties, theme: ThemePackage) => ReactNode;
  override?: ThemePackage;
}) {
  const [settings, setSettingsState] = useState<ThemeSettings>(load);
  const [version, setVersion] = useState(0);
  const systemDark = useSystemDark();
  const host = useHostTheme();
  const all = useMemo(() => [...BUILTIN_THEMES, ...settings.custom], [settings.custom]);

  const byId = (id: string) => all.find((t) => t.id === id);
  const chosen = byId(settings.active) ?? BUILTIN_THEMES[0];
  // A hub that hands over a package (module export) or injects its theme (MyHub) decides the look.
  // Otherwise: following the system only swaps a light choice for the dark one (an explicit dark
  // choice stays).
  const theme =
    override ??
    host ??
    (settings.followSystem && systemDark && chosen.mode === "light" ? (byId(settings.darkId) ?? chosen) : chosen);

  const setSettings: ThemeContextValue["setSettings"] = (s) => {
    setSettingsState((prev) => {
      const next = typeof s === "function" ? s(prev) : s;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  };
  useEffect(() => setVersion((v) => v + 1), [theme]);

  // Another app (or window) changed the shared settings.
  useEffect(() => {
    const on = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setSettingsState(load());
    };
    window.addEventListener("storage", on);
    return () => window.removeEventListener("storage", on);
  }, []);

  const hosted = !override && !!host;
  const value = useMemo(
    () => ({ settings, setSettings, theme, hosted, all, version }),
    [settings, theme, hosted, all, version], // eslint-disable-line react-hooks/exhaustive-deps
  );
  return <ThemeContext.Provider value={value}>{children(themeVars(theme, hosted), theme)}</ThemeContext.Provider>;
}
