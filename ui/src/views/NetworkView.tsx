import cytoscape, { type Core } from "cytoscape";
import fcose from "cytoscape-fcose";
import { useEffect, useMemo, useRef, useState } from "react";
import { useApi, useLoad } from "../api";
import { EDGE_TYPES, NODE_KINDS, cssColor, edgeInfo, money } from "../encoding";
import type { GraphEdge, GraphNode } from "../types";

cytoscape.use(fcose);

// Node positions are remembered between visits: a stable map builds spatial memory
// (you learn *where* a company sits), instead of a fresh random layout each time.
const POS_KEY = "informant.graph.positions";
const loadPositions = (): Record<string, { x: number; y: number }> => {
  try { return JSON.parse(localStorage.getItem(POS_KEY) ?? "{}"); } catch { return {}; }
};

export function NetworkView({ focus, onOpenCompany }: { focus?: string; onOpenCompany: (n: string) => void }) {
  const api = useApi();
  const [hops, setHops] = useState(2);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<{ node?: GraphNode; edge?: GraphEdge } | null>(null);
  const { data, error } = useLoad(() => api.graph(focus, hops), [focus, hops]);
  const box = useRef<HTMLDivElement>(null);
  const cy = useRef<Core | null>(null);

  const edgeTypes = useMemo(() => [...new Set((data?.edges ?? []).map((e) => e.type))].sort(), [data]);

  useEffect(() => {
    if (!box.current || !data) return;
    const el = box.current;
    const saved = loadPositions();
    const nodes = data.nodes.map((n) => ({ data: { ...n, label: n.name }, position: saved[n.id] }));
    const edges = data.edges.map((e, i) => ({ data: { ...e, id: `e${i}`, label: edgeInfo(e.type).label } }));
    const allPlaced = nodes.every((n) => n.position);
    const c = cytoscape({
      container: el,
      elements: [...nodes, ...edges],
      layout: allPlaced ? { name: "preset" } : ({ name: "fcose", animate: false, randomize: !Object.keys(saved).length, fixedNodeConstraint: Object.entries(saved).filter(([id]) => data.nodes.some((n) => n.id === id)).map(([nodeId, position]) => ({ nodeId, position })) } as any),
      wheelSensitivity: 0.3,
      maxZoom: 2.5,
      minZoom: 0.1,
      style: [
        { selector: "node", style: {
          label: "data(label)", "font-size": 11, "text-valign": "bottom", "text-margin-y": 4, "text-wrap": "ellipsis", "text-max-width": "140px",
          color: cssColor(el, "var(--inf-fg)"), width: 22, height: 22,
          "background-color": (n: any) => cssColor(el, NODE_KINDS[n.data("kind") as keyof typeof NODE_KINDS]?.color ?? "var(--inf-c-org)"),
          shape: (n: any) => (NODE_KINDS[n.data("kind") as keyof typeof NODE_KINDS]?.shape ?? "ellipse") as any,
        } as any },
        { selector: "node[?saved]", style: { width: 34, height: 34, "font-weight": "bold", "border-width": 2, "border-color": cssColor(el, "var(--inf-fg)") } },
        { selector: focus ? `node[id = "${focus}"]` : "node.none", style: { "border-width": 4, "border-color": cssColor(el, "var(--inf-accent)") } },
        { selector: "edge", style: {
          width: (e: any) => 1.5 + Math.min(4, Math.log2((e.data("count") ?? 1) + 1)),
          "line-color": (e: any) => cssColor(el, edgeInfo(e.data("type")).color),
          "target-arrow-color": (e: any) => cssColor(el, edgeInfo(e.data("type")).color),
          "target-arrow-shape": (e: any) => (e.data("directed") ? "triangle" : "none"),
          "line-style": (e: any) => (edgeInfo(e.data("type")).dashed ? "dashed" : "solid"),
          "curve-style": "bezier", opacity: 0.85,
        } as any },
        { selector: ".faded", style: { opacity: 0.12 } },
      ],
    });
    c.on("tap", "node", (ev) => setPicked({ node: ev.target.data() }));
    c.on("tap", "edge", (ev) => setPicked({ edge: ev.target.data() }));
    c.on("tap", (ev) => ev.target === c && setPicked(null));
    // Hovering a node fades everything not directly connected: one idea at a time.
    c.on("mouseover", "node", (ev) => { c.elements().addClass("faded"); ev.target.closedNeighborhood().removeClass("faded"); });
    c.on("mouseout", "node", () => c.elements().removeClass("faded"));
    c.on("dragfree", "node", () => savePositions(c));
    c.one("layoutstop", () => savePositions(c));
    const settle = () => { c.fit(undefined, 60); if (c.zoom() > 1.2) { c.zoom(1.2); c.center(); } };
    if (allPlaced) settle(); else c.one("layoutstop", settle);
    cy.current = c;
    return () => { c.destroy(); cy.current = null; };
  }, [data, focus]);

  useEffect(() => {
    cy.current?.edges().forEach((e) => { e.style("display", hidden.has(e.data("type")) ? "none" : "element"); });
  }, [hidden, data]);

  const toggle = (t: string) => setHidden((h) => { const n = new Set(h); n.has(t) ? n.delete(t) : n.add(t); return n; });

  return (
    <section className="inf-page inf-network">
      <header className="inf-toolbar">
        {focus && (
          <label>Hops <input className="inf-range" type="range" min={1} max={4} value={hops} onChange={(e) => setHops(+e.target.value)} /> {hops}</label>
        )}
        <div className="inf-legend">
          {edgeTypes.map((t) => (
            <button key={t} className={`inf-chip ${hidden.has(t) ? "off" : ""}`} onClick={() => toggle(t)}>
              <i style={{ background: edgeInfo(t).color }} /> {edgeInfo(t).label}
            </button>
          ))}
        </div>
        <button onClick={() => { localStorage.removeItem(POS_KEY); cy.current?.layout({ name: "fcose", animate: true } as any).run(); }}>Re-layout</button>
      </header>
      {error && <p className="inf-error">{error}</p>}
      <div className="inf-network-body">
        <div ref={box} className="inf-canvas" />
        <aside className="inf-inspector">
          {!picked && <Legend />}
          {picked?.node && (
            <>
              <h3>{picked.node.name}</h3>
              <p className="inf-muted">{NODE_KINDS[picked.node.kind]?.label}{picked.node.company_number ? ` · ${picked.node.company_number}` : ""}{picked.node.country ? ` · ${picked.node.country}` : ""}</p>
              {picked.node.saved && picked.node.company_number && <button onClick={() => onOpenCompany(picked.node!.company_number!)}>Open profile →</button>}
            </>
          )}
          {picked?.edge && (
            <>
              <h3>{edgeInfo(picked.edge.type).label}</h3>
              <p className="inf-muted">{name(data?.nodes, picked.edge.source)} → {name(data?.nodes, picked.edge.target)}</p>
              {picked.edge.count != null && <p>Count: {picked.edge.count}</p>}
              {picked.edge.value != null && <p>Value: {money(picked.edge.value)}</p>}
              <ul>{picked.edge.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul>
              <p className="inf-sources">Source: {picked.edge.data.join(", ")}</p>
            </>
          )}
        </aside>
      </div>
    </section>
  );
}

function Legend() {
  const groups = Object.entries(EDGE_TYPES).reduce<Record<string, string[]>>((acc, [k, v]) => ((acc[v.group] ??= []).push(k), acc), {});
  return (
    <div className="inf-legend-full">
      <h4>Organisations</h4>
      {Object.values(NODE_KINDS).map((k) => <div key={k.label}><i style={{ background: k.color }} /> {k.label}</div>)}
      <p className="inf-muted">Large, outlined = a company you've researched.</p>
      {Object.entries(groups).map(([g, types]) => (
        <div key={g}><h4>{g}</h4>{types.map((t) => <div key={t}><i style={{ background: EDGE_TYPES[t].color }} /> {EDGE_TYPES[t].label}</div>)}</div>
      ))}
      <p className="inf-muted">Click a node or link for its evidence.</p>
    </div>
  );
}

const name = (nodes: GraphNode[] | undefined, id: string) => nodes?.find((n) => n.id === id)?.name ?? id;

function savePositions(c: Core) {
  const all = loadPositions();
  c.nodes().forEach((n) => { all[n.id()] = n.position(); });
  localStorage.setItem(POS_KEY, JSON.stringify(all));
}
