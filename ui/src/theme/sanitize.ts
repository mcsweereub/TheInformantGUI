// Theme packages come from storage shared by every hub app and from imported files, and their
// values end up in CSS custom properties. Only well-formed values pass: colours must be hex,
// fonts must be known ids, numbers are clamped, text is length-limited.
import { isHex } from "./color";
import { FONTS } from "./presets";
import type { Palette, ThemeColors, ThemePackage } from "./types";

const COLOR_KEYS: (keyof ThemeColors)[] = [
  "bg",
  "surface",
  "fg",
  "muted",
  "line",
  "accent",
  "positive",
  "warning",
  "danger",
];

export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60) || "theme";

/** A clean package, or null if the input isn't one. `id` is kept if valid, else made from the name. */
export function sanitizePackage(raw: unknown): ThemePackage | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, any>;
  const name = typeof p.name === "string" ? p.name.trim().slice(0, 60) : "";
  if (!name || !p.colors || typeof p.colors !== "object" || !Array.isArray(p.palette) || p.palette.length !== 8)
    return null;
  const colors = {} as ThemeColors;
  for (const k of COLOR_KEYS) {
    const v = String(p.colors[k] ?? "").trim();
    if (!isHex(v)) return null;
    colors[k] = v.toLowerCase();
  }
  const palette = p.palette.map((c: unknown) =>
    String(c ?? "")
      .trim()
      .toLowerCase(),
  );
  if (!palette.every(isHex)) return null;
  const font = (v: unknown, fallback: string) => (typeof v === "string" && FONTS[v] ? v : fallback);
  const radius = Number(p.radius);
  return {
    id: typeof p.id === "string" && /^[a-z0-9-]{1,80}$/.test(p.id) ? p.id : slug(name),
    name,
    mode: p.mode === "dark" ? "dark" : "light",
    colors,
    palette: palette as Palette,
    fonts: {
      ui: font(p.fonts?.ui, "inter"),
      reading: font(p.fonts?.reading, "source-serif"),
      heading: font(p.fonts?.heading, "inter"),
    },
    radius: Number.isFinite(radius) ? Math.max(0, Math.min(24, Math.round(radius))) : 12,
    density: p.density === "compact" ? "compact" : "comfortable",
  };
}
