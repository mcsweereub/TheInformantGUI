import { useMemo, useState, type ReactNode } from "react";
import { ChartTip, useWidth } from "./hooks";
import outline from "./uk-outline.json";

export interface MapPoint {
  id: string;
  lat: number;
  lon: number;
  /** "fill" = solid dot, "ring" = hollow dot, "both" = solid dot with an outer ring. */
  style: "fill" | "ring" | "both";
  count: number;
  tip: ReactNode;
}

const LAT0 = 54.5; // projection centre: an equirectangular map scaled by cos(latitude) looks right at UK size
const COS = Math.cos((LAT0 * Math.PI) / 180);
const rings = outline.rings as unknown as [number, number][][];
const project = (lon: number, lat: number) => [lon * COS, -lat] as const;

function bounds(coords: (readonly [number, number])[]) {
  const xs = coords.map((c) => c[0]);
  const ys = coords.map((c) => c[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}
// Reference places so a zoomed view can be read without a tile map. Rank 1 shows at every
// zoom, rank 2 only when zoomed in.
const CITIES: [string, number, number, 1 | 2][] = [
  ["London", 51.507, -0.128, 1],
  ["Birmingham", 52.486, -1.89, 1],
  ["Manchester", 53.481, -2.243, 1],
  ["Leeds", 53.8, -1.549, 1],
  ["Newcastle", 54.978, -1.617, 1],
  ["Bristol", 51.454, -2.588, 1],
  ["Cardiff", 51.481, -3.179, 1],
  ["Glasgow", 55.864, -4.252, 1],
  ["Edinburgh", 55.953, -3.188, 1],
  ["Belfast", 54.597, -5.93, 1],
  ["Aberdeen", 57.149, -2.094, 1],
  ["Plymouth", 50.375, -4.143, 1],
  ["Norwich", 52.63, 1.297, 1],
  ["Liverpool", 53.408, -2.991, 2],
  ["Sheffield", 53.381, -1.47, 2],
  ["Nottingham", 52.954, -1.158, 2],
  ["Leicester", 52.637, -1.139, 2],
  ["Derby", 52.922, -1.476, 2],
  ["Stoke-on-Trent", 53.003, -2.18, 2],
  ["Southampton", 50.909, -1.404, 2],
  ["Oxford", 51.752, -1.258, 2],
  ["Cambridge", 52.205, 0.119, 2],
  ["Exeter", 50.718, -3.534, 2],
  ["Hull", 53.745, -0.337, 2],
  ["Swansea", 51.621, -3.944, 2],
  ["Inverness", 57.477, -4.224, 2],
  ["Dundee", 56.462, -2.971, 2],
  ["Brighton", 50.822, -0.137, 2],
  ["Ipswich", 52.056, 1.148, 2],
  ["Carlisle", 54.892, -2.932, 2],
  ["York", 53.96, -1.082, 2],
  ["Shrewsbury", 52.708, -2.754, 2],
];

const UK = bounds(rings.flat().map(([lon, lat]) => project(lon, lat)));

/** Places on a map of the UK. Dots are sized by how many items share a place. Starts zoomed to
 *  the dots (with the whole UK one click away), since holdings usually cluster in one region. */
export function UkMap({ points, color, label }: { points: MapPoint[]; color: string; label: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [whole, setWhole] = useState(false);
  const [hover, setHover] = useState<string | null>(null);

  const height = Math.round(Math.min(560, Math.max(360, width * 0.7)));
  const view = useMemo(() => {
    if (whole || !points.length) return UK;
    const b = bounds(points.map((p) => project(p.lon, p.lat)));
    // at least ~120 km across so a single site still shows its surroundings
    const minSpan = 3.2;
    const cx = (b.x0 + b.x1) / 2;
    const cy = (b.y0 + b.y1) / 2;
    const sx = Math.max(minSpan, (b.x1 - b.x0) * 1.3);
    const sy = Math.max(minSpan * 0.75, (b.y1 - b.y0) * 1.3);
    return { x0: cx - sx / 2, x1: cx + sx / 2, y0: cy - sy / 2, y1: cy + sy / 2 };
  }, [points, whole]);

  const pad = 12;
  const scale = Math.min((width - 2 * pad) / (view.x1 - view.x0), (height - 2 * pad) / (view.y1 - view.y0));
  const ox = pad + (width - 2 * pad - (view.x1 - view.x0) * scale) / 2;
  const oy = pad + (height - 2 * pad - (view.y1 - view.y0) * scale) / 2;
  const sx = (lon: number, lat: number) => {
    const [x, y] = project(lon, lat);
    return [ox + (x - view.x0) * scale, oy + (y - view.y0) * scale] as const;
  };
  const land = useMemo(
    () =>
      rings
        .map(
          (r) =>
            r
              .map(
                ([lon, lat], i) =>
                  `${i ? "L" : "M"}${sx(lon, lat)
                    .map((v) => v.toFixed(1))
                    .join(",")}`,
              )
              .join("") + "Z",
        )
        .join(""),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scale, ox, oy, view],
  );
  const drawn = [...points].sort((a, b) => b.count - a.count); // big dots below small ones
  const active = points.find((p) => p.id === hover);
  const at = active ? sx(active.lon, active.lat) : null;

  return (
    <div className="inf-map">
      <div ref={ref} className="inf-chart" style={{ height }} onPointerLeave={() => setHover(null)}>
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={label}
          onPointerMove={(e) => {
            // nearest dot within 24px: easier to aim at than a small circle among neighbours
            const r = e.currentTarget.getBoundingClientRect();
            const mx = e.clientX - r.left;
            const my = e.clientY - r.top;
            let best: string | null = null;
            let bestD = 24 * 24;
            for (const p of points) {
              const [x, y] = sx(p.lon, p.lat);
              const d = (x - mx) ** 2 + (y - my) ** 2;
              if (d < bestD) [best, bestD] = [p.id, d];
            }
            setHover(best);
          }}
        >
          <rect width={width} height={height} className="inf-map-sea" />
          <path d={land} className="inf-map-land" />
          {CITIES.filter(([, , , rank]) => rank === 1 || view.x1 - view.x0 < 6).map(([name, lat, lon]) => {
            const [x, y] = sx(lon, lat);
            if (x < 0 || y < 0 || x > width || y > height) return null;
            return (
              <g key={name} className="inf-map-city">
                <circle cx={x} cy={y} r={2.5} />
                <text x={x + 6} y={y} dy="0.32em">
                  {name}
                </text>
              </g>
            );
          })}
          {drawn.map((p) => {
            const [x, y] = sx(p.lon, p.lat);
            const r = 5 + 2.4 * Math.sqrt(p.count - 1);
            return (
              <g
                key={p.id}
                tabIndex={0}
                aria-label={`${p.count} at ${p.id}`}
                onFocus={() => setHover(p.id)}
                onBlur={() => setHover(null)}
                className={hover && hover !== p.id ? "inf-map-dot dim" : "inf-map-dot"}
              >
                {p.style === "both" && (
                  <circle cx={x} cy={y} r={r + 3} fill="none" style={{ stroke: color }} strokeWidth={2} />
                )}
                <circle
                  cx={x}
                  cy={y}
                  r={r}
                  style={{
                    fill: p.style === "ring" ? "var(--inf-surface)" : color,
                    stroke: p.style === "ring" ? color : "var(--inf-surface)",
                  }}
                  strokeWidth={2}
                />
              </g>
            );
          })}
        </svg>
        {active && at && (
          <ChartTip x={at[0]} y={at[1] - 24} width={width}>
            {active.tip}
          </ChartTip>
        )}
      </div>
      {points.length > 0 && (
        <button className="inf-link inf-small inf-map-toggle" onClick={() => setWhole(!whole)}>
          {whole ? "Zoom to the titles" : "Show the whole UK"}
        </button>
      )}
    </div>
  );
}
