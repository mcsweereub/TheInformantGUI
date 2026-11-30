import { createContext, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { BUILTIN_THEMES, FONTS } from "./presets";
import type { ThemePackage, ThemeSettings } from "./types";

// Settings are stored under a hub-wide key, so every app in the hub shares one appearance.
export const STORAGE_KEY = "hub.theme.v1";
const DEFAULTS: ThemeSettings = { active: "informant-light", followSystem: true, darkId: "informant-dark", custom: [] };

function load(): ThemeSettings {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    return v && typeof v === "object" ? { ...DEFAULTS, ...v, custom: Array.isArray(v.custom) ? v.custom : [] } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

interface ThemeContextValue {
  settings: ThemeSettings;
  setSettings: (s: ThemeSettings | ((s: ThemeSettings) => ThemeSettings)) => void;
  theme: ThemePackage; // the package in use right now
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
export function themeVars(t: ThemePackage): CSSProperties {
  const c = t.colors;
  const vars: Record<string, string> = {
    "--hub-bg": c.bg, "--hub-surface": c.surface, "--hub-fg": c.fg, "--hub-muted": c.muted, "--hub-line": c.line,
    "--hub-accent": c.accent, "--hub-positive": c.positive, "--hub-warning": c.warning, "--hub-danger": c.danger,
    "--hub-font-ui": FONTS[t.fonts.ui]?.stack ?? FONTS.inter.stack,
    "--hub-font-reading": FONTS[t.fonts.reading]?.stack ?? FONTS["source-serif"].stack,
    "--hub-font-heading": FONTS[t.fonts.heading]?.stack ?? FONTS.inter.stack,
    "--hub-radius": `${t.radius}px`,
    "--hub-space": t.density === "compact" ? "0.78" : "1",
    "color-scheme": t.mode,
  };
  t.palette.forEach((p, i) => { vars[`--hub-p${i}`] = p; });
  return vars as CSSProperties;
}

export function ThemeProvider({ children, override }: { children: (vars: CSSProperties, theme: ThemePackage) => ReactNode; override?: ThemePackage }) {
  const [settings, setSettingsState] = useState<ThemeSettings>(load);
  const [version, setVersion] = useState(0);
  const systemDark = useSystemDark();
  const all = useMemo(() => [...BUILTIN_THEMES, ...settings.custom], [settings.custom]);

  const byId = (id: string) => all.find((t) => t.id === id);
  const chosen = byId(settings.active) ?? BUILTIN_THEMES[0];
  // Following the system only swaps a light choice for the dark one (an explicit dark choice stays).
  const theme = override ?? (settings.followSystem && systemDark && chosen.mode === "light" ? byId(settings.darkId) ?? chosen : chosen);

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
    const on = (e: StorageEvent) => { if (e.key === STORAGE_KEY) setSettingsState(load()); };
    window.addEventListener("storage", on);
    return () => window.removeEventListener("storage", on);
  }, []);

  const value = useMemo(() => ({ settings, setSettings, theme, all, version }), [settings, theme, all, version]); // eslint-disable-line react-hooks/exhaustive-deps
  return <ThemeContext.Provider value={value}>{children(themeVars(theme), theme)}</ThemeContext.Provider>;
}
