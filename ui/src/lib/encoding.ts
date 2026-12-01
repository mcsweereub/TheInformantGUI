// One visual vocabulary for every view (graph, legend, cards, timelines). Learning principle:
// a consistent encoding means colours are learned once and then read without effort.
// Values are CSS variables so light/dark themes (and later the hub's tokens) can swap them.

import type { NodeKind } from "../api/types";

export const NODE_KINDS: Record<NodeKind, { label: string; color: string; shape: string }> = {
  company: { label: "UK company", color: "var(--inf-c-company)", shape: "round-rectangle" },
  organisation: { label: "Other organisation", color: "var(--inf-c-org)", shape: "ellipse" },
  public_body: { label: "Public body", color: "var(--inf-c-public)", shape: "hexagon" },
  party: { label: "Political party or recipient", color: "var(--inf-c-party)", shape: "diamond" },
};

/** How a relationship is drawn. Every type differs in colour, dash pattern or arrow, so no two
 *  look alike; colour still groups them by meaning (control / money / shared footprint). */
export interface EdgeStyle {
  label: string; // sentence case, as shown in legends
  meaning: string; // plain-English reading of "A → B"
  color: string;
  group: "Control" | "Money" | "Shared" | "Other";
  dash: number[] | null; // null = solid; [dash, gap, ...] otherwise
  arrow: "triangle" | "vee" | "none";
}

export const EDGE_TYPES: Record<string, EdgeStyle> = {
  owns: {
    label: "Owns",
    meaning: "A holds shares or control in B",
    color: "var(--inf-e-control)",
    group: "Control",
    dash: null,
    arrow: "triangle",
  },
  ultimate_parent_of: {
    label: "Ultimate parent of",
    meaning: "A is at the top of B's ownership chain",
    color: "var(--inf-e-control)",
    group: "Control",
    dash: [10, 5],
    arrow: "triangle",
  },
  invests_in: {
    label: "Invests in",
    meaning: "A is an investor or shareholder in B",
    color: "var(--inf-e-money)",
    group: "Money",
    dash: null,
    arrow: "triangle",
  },
  supplies: {
    label: "Supplies",
    meaning: "A sells to B (customer or public contract)",
    color: "var(--inf-e-trade)",
    group: "Money",
    dash: null,
    arrow: "vee",
  },
  donated_to: {
    label: "Donated to",
    meaning: "A made political donations to B",
    color: "var(--inf-e-politics)",
    group: "Money",
    dash: null,
    arrow: "triangle",
  },
  shares_officers: {
    label: "Shares officers with",
    meaning: "The same people are officers of both",
    color: "var(--inf-e-officers)",
    group: "Shared",
    dash: [6, 4],
    arrow: "none",
  },
  co_owns_property_with: {
    label: "Co-owns property with",
    meaning: "Both are registered on the same land titles",
    color: "var(--inf-e-property)",
    group: "Shared",
    dash: [2, 4],
    arrow: "none",
  },
  shares_analytics_with: {
    label: "Shares analytics ID with",
    meaning: "Their websites use the same tracking ID (often the same owner)",
    color: "var(--inf-e-shared)",
    group: "Shared",
    dash: [9, 3, 2, 3],
    arrow: "none",
  },
};

export const edgeInfo = (type: string): EdgeStyle =>
  EDGE_TYPES[type] ?? {
    label: sentence(type.replaceAll("_", " ")),
    meaning: "",
    color: "var(--inf-e-shared)",
    group: "Other",
    dash: [4, 4],
    arrow: "none",
  };

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// Companies House stores names in capitals ("MONZO BANK LIMITED"); other sources use mixed case.
// Shown side by side that looks inconsistent, so all-caps names are displayed in title case,
// keeping legal suffixes and common acronyms as they're normally written.
const KEEP_UPPER = new Set([
  "PLC",
  "LLP",
  "LP",
  "UK",
  "GB",
  "USA",
  "US",
  "EU",
  "UAE",
  "CIC",
  "LLC",
  "NHS",
  "BBC",
  "ITV",
  "HSBC",
  "BP",
  "IBM",
  "SE",
  "AG",
  "SA",
  "NV",
  "BV",
  "AB",
  "ASA",
  "II",
  "III",
  "IV",
]);
const KEEP_LOWER = new Set(["and", "of", "the", "for", "in", "on", "at", "to", "de", "du", "la", "le", "van", "von"]);

export function displayName(name: string): string {
  if (!name || name !== name.toUpperCase() || !/[A-Z]/.test(name)) return name; // already mixed case
  return name
    .toLowerCase()
    .split(/(\s+|-|\/|\(|\))/)
    .map((w, i) => {
      const bare = w.replace(/[^a-z0-9.&']/g, "");
      const up = bare.toUpperCase();
      if (KEEP_UPPER.has(up.replaceAll(".", "")) || /^([a-z]\.)+[a-z]?\.?$/.test(bare)) return w.toUpperCase(); // U.K., PLC
      if (i > 0 && KEEP_LOWER.has(bare)) return w;
      if (w === "ltd" || w === "ltd.") return "Ltd";
      return w.replace(/[a-z]/, (c) => c.toUpperCase()).replace(/(Mc|Mac|O')([a-z])/, (_, p, c) => p + c.toUpperCase());
    })
    .join("");
}

/** Resolve a CSS variable to a concrete colour (canvas renderers like Cytoscape need one). */
export function cssColor(el: Element, value: string): string {
  const m = /^var\((--[^)]+)\)$/.exec(value);
  return m ? getComputedStyle(el).getPropertyValue(m[1]).trim() || "#888" : value;
}

const GBP = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "GBP",
  notation: "compact",
  maximumFractionDigits: 1,
});
const GBP_FULL = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });
export const money = (v?: number | null) => (v == null ? "—" : GBP.format(v));
export const moneyFull = (v?: number | null) => (v == null ? "—" : GBP_FULL.format(v));
export const num = (v?: number | null) => (v == null ? "—" : v.toLocaleString("en-GB"));
