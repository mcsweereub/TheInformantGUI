// A theme package: everything an app needs to look a certain way. Apps read the values as
// CSS custom properties (--hub-*), so any app in the hub can share the same package.

export interface ThemeColors {
  bg: string; // page background
  surface: string; // cards, panels
  fg: string; // main text
  muted: string; // secondary text
  line: string; // borders and dividers
  accent: string; // links, selection, primary buttons
  positive: string; // status: good / up
  warning: string; // status: needs attention
  danger: string; // status: failed / down
}

/** Eight categorical colours, used in fixed order for sections, timeline kinds and the network. */
export type Palette = [string, string, string, string, string, string, string, string];

export interface ThemeFonts {
  ui: string; // font id for interface text
  reading: string; // font id for long-form prose (summaries, insights)
  heading: string; // font id for page and section titles
}

export interface ThemePackage {
  id: string;
  name: string;
  mode: "light" | "dark";
  colors: ThemeColors;
  palette: Palette;
  fonts: ThemeFonts;
  radius: number; // px
  density: "comfortable" | "compact";
  builtin?: boolean;
}

export interface ThemeSettings {
  active: string; // package id
  followSystem: boolean; // use `darkId` when the OS is in dark mode
  darkId: string;
  custom: ThemePackage[];
}

export const PALETTE_ROLES = [
  "Overview / company",
  "Insights",
  "Timeline",
  "Financials",
  "People & ownership",
  "Market & web",
  "Public records",
  "Property / extra",
] as const;
