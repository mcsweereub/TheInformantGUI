import cytoscape, { type Core } from "cytoscape";
import fcose from "cytoscape-fcose";
import { useEffect, useMemo, useRef, useState } from "react";
import { useApi, useLoad } from "../../api/client";
import { useTheme } from "../../theme";
import { EDGE_TYPES, NODE_KINDS, cssColor, displayName, edgeInfo, money, type EdgeStyle } from "../../lib/encoding";
import type { GraphEdge, GraphNode } from "../../api/types";

cytoscape.use(fcose);

// Node positions are remembered between visits: a stable map builds spatial memory
// (you learn *where* a company sits), instead of a fresh random layout each time.
// v2: spacing doubled, so layouts saved with the old, tighter spacing are discarded.
const POS_KEY = "informant.graph.positions.v2";
const DISPLAY_KEY = "informant.graph.display";

interface Display {
  font: number;
  nodeSize: number;
  distance: number;
}
const DEFAULT_DISPLAY: Display = { font: 13, nodeSize: 1, distance: 220 };
const BASE_NODE = 24;
const SAVED_NODE = 36;

const loadJson = <T,>(key: string, fallback: T): T => {
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(key) ?? "{}") };
  } catch {
    return fallback;
  }
};
const loadPositions = () => loadJson<Record<string, { x: number; y: number }>>(POS_KEY, {});

function layoutOptions(distance: number, randomize: boolean, animate: boolean, fit = true) {
  return {
    name: "fcose",
    animate,
    animationDuration: 450,
    randomize,
    quality: "proof",
    fit,
    idealEdgeLength: () => distance,
    nodeRepulsion: () => 4500 * (distance / 50) ** 2,
    nodeSeparation: distance / 2,
    edgeElasticity: () => 0.3,
    padding: 40,
    // Unconnected organisations are tiled separately: give them the same breathing room.
    tile: true,
    tilingPaddingVertical: distance * 0.6,
    tilingPaddingHorizontal: distance * 0.9,
    componentSpacing: distance,
  } as any;
}

export function NetworkView({ focus, onOpenCompany }: { focus?: string; onOpenCompany: (n: string) => void }) {
  const api = useApi();
  const [hops, setHops] = useState(2);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<{ node?: GraphNode; edge?: GraphEdge } | null>(null);
  const [display, setDisplay] = useState<Display>(() => loadJson(DISPLAY_KEY, DEFAULT_DISPLAY));
  const { data, error } = useLoad(() => api.graph(focus, hops), [focus, hops]);
  const { version: themeVersion } = useTheme();
  const box = useRef<HTMLDivElement>(null);
  const cy = useRef<Core | null>(null);
  const displayRef = useRef(display);
  const zoomRef = useRef<() => number>(() => 1);
  displayRef.current = display;

  const edgeTypes = useMemo(() => [...new Set((data?.edges ?? []).map((e) => e.type))].sort(), [data]);
  const kinds = useMemo(() => new Set((data?.nodes ?? []).map((n) => n.kind)), [data]);

  useEffect(() => localStorage.setItem(DISPLAY_KEY, JSON.stringify(display)), [display]);

  // Build the graph whenever the data changes.
  useEffect(() => {
    if (!box.current || !data) return;
    const el = box.current;
    const d = displayRef.current;
    const saved = loadPositions();
    const nodes = data.nodes.map((n) => ({ data: { ...n, label: displayName(n.name) }, position: saved[n.id] }));
    const edges = data.edges.map((e, i) => ({ data: { ...e, id: `e${i}` } }));
    const allPlaced = nodes.length > 0 && nodes.every((n) => n.position);
    // Style functions run while the graph is being built, before `c` exists: read the zoom
    // level from a variable the zoom handler keeps current.
    const view = { zoom: 1 };
    const c: Core = cytoscape({
      container: el,
      elements: [...nodes, ...edges],
      layout: allPlaced ? { name: "preset" } : layoutOptions(d.distance, true, false),
      maxZoom: 3,
      minZoom: 0.1,
      style: graphStyle(el, d, focus, () => view.zoom),
    });
    // Labels keep the same on-screen size at any zoom (the font slider means real pixels).
    let frame = 0;
    c.on("zoom", () => {
      view.zoom = c.zoom();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => c.style().update());
    });
    zoomRef.current = () => view.zoom;
    const sync = () => {
      view.zoom = c.zoom();
      c.style().update();
    };
    c.on("tap", "node", (ev) => setPicked({ node: ev.target.data() }));
    c.on("tap", "edge", (ev) => setPicked({ edge: ev.target.data() }));
    c.on("tap", (ev) => ev.target === c && setPicked(null));
    // Hovering a node fades everything not directly connected: one idea at a time.
    c.on("mouseover", "node", (ev) => {
      c.elements().addClass("faded");
      ev.target.closedNeighborhood().removeClass("faded");
    });
    c.on("mouseout", "node", () => c.elements().removeClass("faded"));
    c.on("dragfree", "node", () => savePositions(c));
    c.on("layoutstop", () => savePositions(c));
    if (allPlaced) {
      settle(c);
      sync();
    } else
      c.one("layoutstop", () => {
        settle(c);
        sync();
      });
    sync();
    cy.current = c;
    return () => {
      c.destroy();
      cy.current = null;
    };
  }, [data, focus]);

  // Font / node size: restyle in place, no re-layout.
  useEffect(() => {
    const c = cy.current;
    if (c && box.current) c.style(graphStyle(box.current, display, focus, zoomRef.current) as any);
  }, [display.font, display.nodeSize, themeVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  // Distance: re-run the layout from the current positions, so the map keeps its shape.
  const firstDistance = useRef(true);
  useEffect(() => {
    if (firstDistance.current) {
      firstDistance.current = false;
      return;
    }
    const c = cy.current;
    if (!c) return;
    // Spread out (or pull in) around the current view; "Fit" brings everything back into view.
    const t = setTimeout(() => {
      const level = c.zoom();
      c.one("layoutstop", () => {
        c.zoom(level);
        c.center();
      });
      c.layout(layoutOptions(display.distance, false, true, false)).run();
    }, 250);
    return () => clearTimeout(t);
  }, [display.distance]);

  useEffect(() => {
    cy.current?.edges().forEach((e) => {
      e.style("display", hidden.has(e.data("type")) ? "none" : "element");
    });
  }, [hidden, data]);

  const toggle = (t: string) =>
    setHidden((h) => {
      const n = new Set(h);
      n.has(t) ? n.delete(t) : n.add(t);
      return n;
    });
  const relayout = () => {
    const c = cy.current;
    if (!c) return;
    localStorage.removeItem(POS_KEY);
    c.layout(layoutOptions(display.distance, true, true)).run();
    c.one("layoutstop", () => settle(c));
  };

  return (
    <section className="inf-page inf-network">
      <header className="inf-net-head">
        <div>
          <h1>Network</h1>
          <p className="inf-muted inf-small">
            {data ? `${data.nodes.length} organisations · ${data.edges.length} links` : "Loading…"}
            {focus && data ? ` around ${displayName(data.nodes.find((n) => n.id === focus)?.name ?? "")}` : ""}
          </p>
        </div>
        <div className="inf-row">
          {focus && (
            <label className="inf-net-hops">
              <span className="inf-muted inf-small">Hops</span>
              <div className="inf-segmented">
                {[1, 2, 3, 4].map((h) => (
                  <button key={h} className={h === hops ? "on" : ""} onClick={() => setHops(h)}>
                    {h}
                  </button>
                ))}
              </div>
            </label>
          )}
          <button onClick={() => cy.current && settle(cy.current)} title="Fit the whole network in view">
            Fit
          </button>
          <button onClick={relayout} title="Discard saved positions and lay out again">
            Re-layout
          </button>
        </div>
      </header>

      {edgeTypes.length > 0 && (
        <div className="inf-net-filters">
          <span className="inf-muted inf-small">Show</span>
          {edgeTypes.map((t) => (
            <button
              key={t}
              className={`inf-chip inf-edge-chip ${hidden.has(t) ? "off" : ""}`}
              onClick={() => toggle(t)}
              aria-pressed={!hidden.has(t)}
              title={edgeInfo(t).meaning}
            >
              <LineSwatch s={edgeInfo(t)} /> {edgeInfo(t).label}
            </button>
          ))}
        </div>
      )}
      {error && <p className="inf-error">{error}</p>}

      <div className="inf-network-body">
        <div className="inf-canvas-wrap">
          <div ref={box} className="inf-canvas" />
          {data && data.nodes.length === 0 && (
            <p className="inf-canvas-empty inf-muted">
              No relationships yet. Research a few companies and their links appear here.
            </p>
          )}
        </div>
        <aside className="inf-inspector">
          {picked ? (
            <div className="inf-insp-block">
              <div className="inf-row">
                <span className="inf-insp-kicker inf-grow">{picked.node ? "Organisation" : "Relationship"}</span>
                <button className="inf-icon-btn" onClick={() => setPicked(null)} aria-label="Close details">
                  ×
                </button>
              </div>
              {picked.node && <NodeDetail node={picked.node} onOpen={onOpenCompany} />}
              {picked.edge && <EdgeDetail edge={picked.edge} nodes={data?.nodes} />}
            </div>
          ) : (
            <p className="inf-muted inf-small inf-insp-hint">
              Click an organisation or a link for details and evidence. Hover to highlight its connections.
            </p>
          )}

          <div className="inf-insp-block">
            <h4>Display</h4>
            <Slider
              label="Font size"
              value={display.font}
              min={8}
              max={22}
              step={1}
              format={(v) => `${v}px`}
              onChange={(font) => setDisplay((d) => ({ ...d, font }))}
            />
            <Slider
              label="Node size"
              value={display.nodeSize}
              min={0.5}
              max={2.5}
              step={0.1}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(nodeSize) => setDisplay((d) => ({ ...d, nodeSize }))}
            />
            <Slider
              label="Node distance"
              value={display.distance}
              min={60}
              max={420}
              step={10}
              format={(v) => `${v}`}
              onChange={(distance) => setDisplay((d) => ({ ...d, distance }))}
            />
            <button className="inf-link inf-small" onClick={() => setDisplay(DEFAULT_DISPLAY)}>
              Reset display
            </button>
          </div>

          <div className="inf-insp-block">
            <h4>Organisations</h4>
            {Object.entries(NODE_KINDS)
              .filter(([k]) => kinds.has(k as GraphNode["kind"]) || !data)
              .map(([k, v]) => (
                <div key={k} className="inf-legend-row">
                  <NodeSwatch color={v.color} shape={v.shape} /> {v.label}
                </div>
              ))}
            <div className="inf-legend-row">
              <NodeSwatch color="var(--inf-c-company)" shape="round-rectangle" big /> Researched (has a saved profile)
            </div>
          </div>

          <div className="inf-insp-block">
            <h4>Relationships</h4>
            {(["Control", "Money", "Shared"] as const).map((g) => (
              <div key={g} className="inf-legend-group">
                <div className="inf-legend-group-name">{g}</div>
                {Object.entries(EDGE_TYPES)
                  .filter(([, s]) => s.group === g)
                  .map(([t, s]) => (
                    <div
                      key={t}
                      className={`inf-legend-row ${edgeTypes.includes(t) ? "" : "absent"}`}
                      title={edgeTypes.includes(t) ? "" : "None in this view"}
                    >
                      <LineSwatch s={s} />
                      <div>
                        <div>{s.label}</div>
                        <div className="inf-muted inf-small">{s.meaning}</div>
                      </div>
                    </div>
                  ))}
              </div>
            ))}
            <p className="inf-muted inf-small">
              Arrows point from A to B. Thicker lines mean more (contracts, donations, shared titles).
            </p>
          </div>
        </aside>
      </div>
    </section>
  );
}

function NodeDetail({ node, onOpen }: { node: GraphNode; onOpen: (n: string) => void }) {
  return (
    <>
      <h3>{displayName(node.name)}</h3>
      <p className="inf-muted inf-small">
        {NODE_KINDS[node.kind]?.label}
        {node.company_number ? ` · ${node.company_number}` : ""}
        {node.country ? ` · ${node.country}` : ""}
        {node.status ? ` · ${node.status}` : ""}
      </p>
      {node.saved && node.company_number ? (
        <button className="inf-primary" onClick={() => onOpen(node.company_number!)}>
          Open profile
        </button>
      ) : (
        <p className="inf-muted inf-small">
          Not researched yet{node.company_number ? `: look up ${node.company_number} to add its profile.` : "."}
        </p>
      )}
    </>
  );
}

function EdgeDetail({ edge, nodes }: { edge: GraphEdge; nodes?: GraphNode[] }) {
  const s = edgeInfo(edge.type);
  const name = (id: string) => displayName(nodes?.find((n) => n.id === id)?.name ?? id);
  return (
    <>
      <h3 className="inf-row">
        <LineSwatch s={s} /> {s.label}
      </h3>
      <p>
        <strong>{name(edge.source)}</strong> {edge.directed ? "→" : "↔"} <strong>{name(edge.target)}</strong>
      </p>
      {s.meaning && <p className="inf-muted inf-small">{s.meaning}</p>}
      {(edge.count != null || edge.value != null) && (
        <dl className="inf-kv">
          {edge.count != null && (
            <>
              <dt>Count</dt>
              <dd>{edge.count}</dd>
            </>
          )}
          {edge.value != null && (
            <>
              <dt>Value</dt>
              <dd>{money(edge.value)}</dd>
            </>
          )}
        </dl>
      )}
      {edge.evidence.length > 0 && (
        <>
          <h4>Evidence</h4>
          <ul className="inf-evidence">
            {edge.evidence.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </>
      )}
      <p className="inf-sources">Source: {edge.data.map((x) => x.replaceAll("_", " ")).join(", ")}</p>
    </>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="inf-slider">
      <span className="inf-row">
        <span className="inf-grow">{label}</span>
        <span className="inf-muted inf-small">{format(value)}</span>
      </span>
      <input
        type="range"
        className="inf-range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(+e.target.value)}
      />
    </label>
  );
}

/** A short sample of the real line: colour, dash pattern and arrowhead, as drawn on the graph. */
export function LineSwatch({ s }: { s: EdgeStyle }) {
  return (
    <svg className="inf-line-swatch" width="34" height="12" viewBox="0 0 34 12" aria-hidden>
      <line
        x1="1"
        y1="6"
        x2={s.arrow === "none" ? 33 : 26}
        y2="6"
        stroke={s.color}
        strokeWidth="2.2"
        strokeDasharray={s.dash?.join(" ")}
      />
      {s.arrow === "triangle" && <path d="M25 2 L33 6 L25 10 Z" fill={s.color} />}
      {s.arrow === "vee" && <path d="M25 2 L33 6 L25 10" fill="none" stroke={s.color} strokeWidth="2" />}
    </svg>
  );
}

function NodeSwatch({ color, shape, big = false }: { color: string; shape: string; big?: boolean }) {
  const r = big ? 7 : 5;
  const c = 8;
  const el =
    shape === "ellipse" ? (
      <circle cx={c} cy={c} r={r} />
    ) : shape === "hexagon" ? (
      <path
        d={`M${c - r} ${c} L${c - r / 2} ${c - r} L${c + r / 2} ${c - r} L${c + r} ${c} L${c + r / 2} ${c + r} L${c - r / 2} ${c + r} Z`}
      />
    ) : shape === "diamond" ? (
      <path d={`M${c} ${c - r} L${c + r} ${c} L${c} ${c + r} L${c - r} ${c} Z`} />
    ) : (
      <rect x={c - r} y={c - r} width={r * 2} height={r * 2} rx={2.5} />
    );
  return (
    <svg className="inf-node-swatch" width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <g fill={color} stroke={big ? "var(--inf-fg)" : "none"} strokeWidth={big ? 1.5 : 0}>
        {el}
      </g>
    </svg>
  );
}

function graphStyle(el: Element, d: Display, focus: string | undefined, zoom: () => number): any[] {
  const fg = cssColor(el, "var(--inf-fg)");
  const bg = cssColor(el, "var(--inf-surface)");
  const accent = cssColor(el, "var(--inf-accent)");
  const kind = (n: any) => NODE_KINDS[n.data("kind") as keyof typeof NODE_KINDS];
  return [
    {
      selector: "node",
      style: {
        label: "data(label)",
        "font-family": "Inter Variable, Segoe UI, sans-serif",
        "font-weight": 500,
        "font-size": () => d.font / zoom(),
        color: fg,
        "text-valign": "bottom",
        "text-margin-y": () => 6 / zoom(),
        "text-wrap": "wrap",
        "text-max-width": () => `${Math.round((d.font * 13) / zoom())}px`,
        "text-outline-color": bg,
        "text-outline-width": () => 3 / zoom(),
        "text-outline-opacity": 0.9,
        width: BASE_NODE * d.nodeSize,
        height: BASE_NODE * d.nodeSize,
        "background-color": (n: any) => cssColor(el, kind(n)?.color ?? "var(--inf-c-org)"),
        shape: (n: any) => kind(n)?.shape ?? "ellipse",
        "border-width": 2,
        "border-color": bg,
      },
    },
    {
      selector: "node[?saved]",
      style: {
        width: SAVED_NODE * d.nodeSize,
        height: SAVED_NODE * d.nodeSize,
        "font-weight": 600,
        "border-width": 2.5,
        "border-color": fg,
      },
    },
    {
      selector: focus ? `node[id = "${focus}"]` : "node.none",
      style: {
        "border-width": 4,
        "border-color": accent,
        "underlay-color": accent,
        "underlay-opacity": 0.18,
        "underlay-padding": 8,
      },
    },
    { selector: "node:selected", style: { "underlay-color": accent, "underlay-opacity": 0.25, "underlay-padding": 8 } },
    {
      selector: "edge",
      style: {
        width: (e: any) => 1.6 + Math.min(4, Math.log2((e.data("count") ?? 1) + 1)),
        "line-color": (e: any) => cssColor(el, edgeInfo(e.data("type")).color),
        "target-arrow-color": (e: any) => cssColor(el, edgeInfo(e.data("type")).color),
        "target-arrow-shape": (e: any) => (e.data("directed") ? edgeInfo(e.data("type")).arrow : "none"),
        "line-style": (e: any) => (edgeInfo(e.data("type")).dash ? "dashed" : "solid"),
        "line-dash-pattern": (e: any) => edgeInfo(e.data("type")).dash ?? [1, 0],
        "curve-style": "bezier",
        "arrow-scale": 1.1,
        opacity: 0.9,
      },
    },
    { selector: "edge:selected", style: { width: 4, opacity: 1 } },
    { selector: ".faded", style: { opacity: 0.1 } },
  ];
}

/** Fit everything in view without blowing small graphs up to giant nodes. */
function settle(c: Core) {
  c.fit(undefined, 60);
  if (c.zoom() > 1.3) {
    c.zoom(1.3);
    c.center();
  }
}

function savePositions(c: Core) {
  const all = loadPositions();
  c.nodes().forEach((n) => {
    all[n.id()] = n.position();
  });
  localStorage.setItem(POS_KEY, JSON.stringify(all));
}
