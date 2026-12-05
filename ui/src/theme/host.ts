// The host hub's theme. MyHub opens module pages in a WebView and injects its appearance before
// the page draws: CSS properties on <html> (--hub-bg, --hub-surface, --hub-surface-alt, --hub-line,
// --hub-text, --hub-subtext, --hub-accent, --hub-radius, --hub-font, ...), `window.__hubTheme`
// ({mode, vars}) and a "hubtheme" event on window when the user changes it. When it is there the
// app follows it, so every module looks like the hub around it.
//
// The values come from outside the app, so they are validated (hex colours only, a known font id,
// a clamped radius via sanitizePackage) before reaching CSS.
import { useEffect, useState } from "react";
import { BUILTIN_THEMES } from "./presets";
import { sanitizePackage } from "./sanitize";
import type { ThemePackage } from "./types";

interface HostTheme {
  mode?: unknown;
  vars?: Record<string, unknown>;
}

declare global {
  interface Window {
    __hubTheme?: HostTheme;
  }
}

/** A hub font stack as one of our font ids: the hub passes a family name (default "Segoe UI"). */
function fontId(stack: unknown): string {
  const first = typeof stack === "string" ? stack.split(",")[0].replace(/["']/g, "").trim().toLowerCase() : "";
  if (first.startsWith("segoe")) return "segoe";
  if (first.startsWith("inter")) return "inter";
  if (first.startsWith("georgia")) return "georgia";
  return first ? "system" : "inter";
}

/** The hub's theme as a package, or null when the page isn't hosted (or the values are unusable).
 *  Colours, font and radius come from the hub; it has no status colours or categorical palette,
 *  so those come from the Informant preset of the same mode (validated against these surfaces). */
export function hostPackage(t: HostTheme | undefined): ThemePackage | null {
  const v = t?.vars;
  if (!v || typeof v !== "object") return null;
  const mode = t?.mode === "light" ? "light" : "dark";
  const base = BUILTIN_THEMES.find((b) => b.id === (mode === "light" ? "informant-light" : "informant-dark"))!;
  const ui = fontId(v["--hub-font"]);
  return sanitizePackage({
    id: "hub-host",
    name: "Hub theme",
    mode,
    colors: {
      ...base.colors,
      bg: v["--hub-bg"],
      surface: v["--hub-surface"],
      fg: v["--hub-text"],
      muted: v["--hub-subtext"],
      line: v["--hub-line"],
      accent: v["--hub-accent"],
    },
    palette: base.palette,
    fonts: { ui, reading: base.fonts.reading, heading: ui },
    radius: parseFloat(String(v["--hub-radius"] ?? "")),
    density: base.density,
  });
}

/** The host hub's theme, kept current through its "hubtheme" event. */
export function useHostTheme(): ThemePackage | null {
  const [pkg, setPkg] = useState(() => (typeof window === "undefined" ? null : hostPackage(window.__hubTheme)));
  useEffect(() => {
    const on = (e: Event) => setPkg(hostPackage((e as CustomEvent<HostTheme>).detail ?? window.__hubTheme));
    window.addEventListener("hubtheme", on);
    return () => window.removeEventListener("hubtheme", on);
  }, []);
  return pkg;
}
