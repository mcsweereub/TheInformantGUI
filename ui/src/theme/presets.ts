import type { Palette, ThemePackage } from "./types";

// Categorical palettes in fixed order (validated with the dataviz palette validator against
// the light #ffffff and dark #191b1f surfaces): blue, orange, aqua, yellow, magenta, green,
// violet, red.
export const LIGHT_PALETTE: Palette = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
export const DARK_PALETTE: Palette = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];

export const FONTS: Record<string, { label: string; stack: string }> = {
  inter: { label: "Inter", stack: '"Inter Variable", "Segoe UI", system-ui, sans-serif' },
  "source-serif": { label: "Source Serif 4", stack: '"Source Serif 4 Variable", Georgia, "Times New Roman", serif' },
  segoe: { label: "Segoe UI (Windows)", stack: '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif' },
  georgia: { label: "Georgia", stack: 'Georgia, "Times New Roman", serif' },
  system: { label: "System default", stack: "system-ui, sans-serif" },
};

export const BUILTIN_THEMES: ThemePackage[] = [
  {
    id: "informant-light", name: "Informant Light", mode: "light", builtin: true,
    colors: { bg: "#f6f7f9", surface: "#ffffff", fg: "#14171c", muted: "#5f6672", line: "#e3e6ea", accent: "#3b5bdb", positive: "#2b9a66", warning: "#b7740b", danger: "#d93036" },
    palette: LIGHT_PALETTE, fonts: { ui: "inter", reading: "source-serif", heading: "inter" }, radius: 12, density: "comfortable",
  },
  {
    id: "informant-dark", name: "Informant Dark", mode: "dark", builtin: true,
    colors: { bg: "#111316", surface: "#191b1f", fg: "#eceef1", muted: "#9ba1aa", line: "#2a2e34", accent: "#7c97ff", positive: "#3dbb7a", warning: "#e0a43a", danger: "#f0625f" },
    palette: DARK_PALETTE, fonts: { ui: "inter", reading: "source-serif", heading: "inter" }, radius: 12, density: "comfortable",
  },
  {
    id: "paper", name: "Paper", mode: "light", builtin: true,
    colors: { bg: "#f5f0e6", surface: "#fffcf6", fg: "#2a241c", muted: "#6f6455", line: "#e4d9c6", accent: "#a8492a", positive: "#3d7a3a", warning: "#9a6a0c", danger: "#b3261e" },
    palette: LIGHT_PALETTE, fonts: { ui: "inter", reading: "source-serif", heading: "source-serif" }, radius: 10, density: "comfortable",
  },
  {
    id: "slate", name: "Slate", mode: "dark", builtin: true,
    colors: { bg: "#0e131a", surface: "#161d26", fg: "#e6edf3", muted: "#8d99a6", line: "#253140", accent: "#4fb3d9", positive: "#3fb950", warning: "#d29922", danger: "#f85149" },
    palette: DARK_PALETTE, fonts: { ui: "inter", reading: "source-serif", heading: "inter" }, radius: 10, density: "comfortable",
  },
  {
    id: "contrast", name: "High contrast", mode: "light", builtin: true,
    colors: { bg: "#ffffff", surface: "#ffffff", fg: "#000000", muted: "#333840", line: "#7a808a", accent: "#0039a6", positive: "#006b1f", warning: "#7a4f00", danger: "#b00020" },
    palette: ["#1f5fb8", "#c4501a", "#00806a", "#a87300", "#c2457a", "#006b12", "#5536c9", "#c22a2b"],
    fonts: { ui: "inter", reading: "inter", heading: "inter" }, radius: 6, density: "comfortable",
  },
];

/** Which palette slot each part of the app uses (fixed, so a colour always means the same thing). */
export const SLOT = {
  overview: 0, people: 1, timeline: 2, records: 3, market: 4, financials: 5, insights: 6, extra: 7,
} as const;
