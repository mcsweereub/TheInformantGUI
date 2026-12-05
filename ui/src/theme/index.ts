// Theme package: self-contained (no imports from the app), ready to move into the shared
// hub-kit so every app in the hub uses the same appearance settings.
//
// Apps read --hub-* CSS custom properties: --hub-bg, --hub-surface, --hub-fg, --hub-muted,
// --hub-line, --hub-accent, --hub-positive, --hub-warning, --hub-danger, --hub-p0..--hub-p7
// (categorical palette), --hub-font-ui / -reading / -heading, --hub-radius, --hub-space.
import "@fontsource-variable/source-serif-4";
import "./theme.css";

export { contrast, distance, similarPairs } from "./color";
export { BUILTIN_THEMES, DARK_PALETTE, FONTS, LIGHT_PALETTE, SLOT } from "./presets";
export { sanitizePackage } from "./sanitize";
export { hostPackage, useHostTheme } from "./host";
export { STORAGE_KEY, ThemeProvider, themeVars, useTheme } from "./ThemeProvider";
export { ThemeSettingsPanel } from "./ThemeSettingsPanel";
export type { Palette, ThemeColors, ThemeFonts, ThemePackage, ThemeSettings } from "./types";
