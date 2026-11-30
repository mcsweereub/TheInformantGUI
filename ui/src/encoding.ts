// One visual vocabulary for every view (graph, legend, cards, timelines). Learning principle:
// a consistent encoding means colours are learned once and then read without effort.
// Values are CSS variables so light/dark themes (and later the hub's tokens) can swap them.

import type { NodeKind } from "./types";

export const NODE_KINDS: Record<NodeKind, { label: string; color: string; shape: string }> = {
  company: { label: "UK company", color: "var(--inf-c-company)", shape: "round-rectangle" },
  organisation: { label: "Other organisation", color: "var(--inf-c-org)", shape: "ellipse" },
  public_body: { label: "Public body", color: "var(--inf-c-public)", shape: "hexagon" },
  party: { label: "Political party / recipient", color: "var(--inf-c-party)", shape: "diamond" },
};

// Grouped by meaning: control (ownership) vs. money flows vs. shared footprints.
export const EDGE_TYPES: Record<string, { label: string; color: string; group: string; dashed?: boolean }> = {
  owns: { label: "owns", color: "var(--inf-e-control)", group: "Control" },
  ultimate_parent_of: { label: "ultimate parent of", color: "var(--inf-e-control)", group: "Control", dashed: true },
  invests_in: { label: "invests in", color: "var(--inf-e-money)", group: "Money" },
  supplies: { label: "supplies", color: "var(--inf-e-trade)", group: "Money" },
  donated_to: { label: "donated to", color: "var(--inf-e-politics)", group: "Money" },
  shares_officers: { label: "shares officers with", color: "var(--inf-e-shared)", group: "Shared", dashed: true },
  co_owns_property_with: { label: "co-owns property with", color: "var(--inf-e-shared)", group: "Shared", dashed: true },
  shares_analytics_with: { label: "shares analytics ID with", color: "var(--inf-e-shared)", group: "Shared", dashed: true },
};

export const edgeInfo = (type: string) =>
  EDGE_TYPES[type] ?? { label: type.replaceAll("_", " "), color: "var(--inf-e-shared)", group: "Other" };

/** Resolve a CSS variable to a concrete colour (canvas renderers like Cytoscape need one). */
export function cssColor(el: Element, value: string): string {
  const m = /^var\((--[^)]+)\)$/.exec(value);
  return m ? getComputedStyle(el).getPropertyValue(m[1]).trim() || "#888" : value;
}

const GBP = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", notation: "compact", maximumFractionDigits: 1 });
export const money = (v?: number | null) => (v == null ? "—" : GBP.format(v));
export const num = (v?: number | null) => (v == null ? "—" : v.toLocaleString("en-GB"));
