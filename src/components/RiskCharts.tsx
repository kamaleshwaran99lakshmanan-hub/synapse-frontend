import { useEffect, useRef, useState } from "react";
import "./RiskCharts.css";

export type Driver = {
  feature?: string;
  label?: string;
  direction?: string;
  contribution?: number | null;
  value?: number | null;
  display_value?: string | null;
};

export type Benchmark = {
  tier_cutoffs?: unknown;
  base_rate?: unknown;
  distribution_curve?: unknown;
  percentile?: unknown;
  relative_to_avg?: unknown;
};

export type Searched = { id: string; name: string; probability: number; tier?: string };

// Used only when the API sends no benchmark. Cutoffs match the v2_180d model metadata.
const FALLBACK_CUTOFFS = [0.0156, 0.0255, 0.0474];
const FALLBACK_BASE_RATE = 0.039;
const ZONES = ["Low", "Moderate", "Elevated", "High"];

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const pct = (p: number) => `${(p * 100).toFixed(1)}%`;

// Accepts [x, y] pairs or { x | probability, y | density | count } objects
function curvePoints(raw: unknown): [number, number][] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((point): [unknown, unknown] =>
      Array.isArray(point)
        ? [point[0], point[1]]
        : [point?.x ?? point?.probability, point?.y ?? point?.density ?? point?.count]
    )
    .filter((p): p is [number, number] => isNum(p[0]) && isNum(p[1]) && p[0] >= 0 && p[1] >= 0)
    .sort((a, b) => a[0] - b[0]);
}

type LandscapeProps = {
  current: Searched;
  history: Searched[];
  benchmark?: Benchmark | null;
  percentile?: unknown;
  relativeToAvg?: unknown;
  onClear: () => void;
};

export function RiskLandscape({ current, history, benchmark, percentile, relativeToAvg, onClear }: LandscapeProps) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [hovered, setHovered] = useState<Searched | null>(null);

  // Draw at the real pixel width so text stays readable on phones
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(260, entry.contentRect.width)));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const sentCutoffs = benchmark?.tier_cutoffs;
  const hasCutoffs = Array.isArray(sentCutoffs) && sentCutoffs.length === 3 && sentCutoffs.every(isNum);
  const cutoffs = hasCutoffs ? (sentCutoffs as number[]) : FALLBACK_CUTOFFS;
  const sentRate = benchmark?.base_rate;
  const hasRate = isNum(sentRate) && sentRate > 0;
  const baseRate = hasRate ? sentRate : FALLBACK_BASE_RATE;

  const others = history.filter((h) => h.id !== current.id);
  const max = Math.min(1, Math.max(0.2, ...[current, ...others].map((c) => c.probability * 1.15)));

  const height = 230;
  const top = 38;
  const bottom = 200;
  const pad = 10;
  const x = (p: number) => pad + Math.sqrt(Math.min(Math.max(p, 0), max) / max) * (width - pad * 2);

  const edges = [0, ...cutoffs, max];
  const curve = curvePoints(benchmark?.distribution_curve).filter(([p]) => p <= max);
  const peak = Math.max(0, ...curve.map(([, y]) => y));
  const area =
    curve.length > 1 && peak > 0
      ? `M${x(curve[0][0])},${bottom} ` +
        curve.map(([p, y]) => `L${x(p)},${bottom - (y / peak) * 80}`).join(" ") +
        ` L${x(curve[curve.length - 1][0])},${bottom} Z`
      : null;

  const relative = isNum(relativeToAvg)
    ? `${relativeToAvg.toFixed(1)}x avg`
    : typeof relativeToAvg === "string" && relativeToAvg
    ? relativeToAvg
    : `${(current.probability / baseRate).toFixed(1)}x avg`;
  const peers = isNum(percentile) ? `Higher risk than ${Math.round(percentile)}% of peers` : null;

  const pinX = x(current.probability);
  const calloutWidth = 210;
  const calloutX = Math.min(Math.max(pinX - calloutWidth / 2, 2), width - calloutWidth - 2);
  const ticks = [0, 0.01, 0.05, 0.1, 0.2, max].filter(
    (t, i, all) => t <= max && all.indexOf(t) === i && (i === 0 || x(t) - x(all[i - 1]) > 30)
  );

  return (
    <section className="landscape">
      <h4>Risk landscape</h4>
      <div ref={box}>
        <svg
          width="100%"
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="group"
          aria-label={`${current.name}: ${pct(current.probability)}, market average ${pct(baseRate)}`}
        >
          {ZONES.map((zone, i) => {
            const from = x(edges[i]);
            const to = x(Math.max(edges[i], edges[i + 1]));
            return (
              <g key={zone} className={`zone zone-${zone.toLowerCase()}`}>
                <rect x={from} y={top} width={Math.max(0, to - from)} height={bottom - top} />
                <text x={Math.min((from + to) / 2, width - 24)} y={i % 2 ? 30 : 14} textAnchor="middle">
                  {zone}
                </text>
              </g>
            );
          })}
          {area && <path className="curve" d={area} />}

          <line className="average" x1={x(baseRate)} x2={x(baseRate)} y1={top} y2={bottom} />
          <text className="axis" x={x(baseRate) + 5} y={bottom - 8}>
            Market avg {pct(baseRate)}
          </text>

          {ticks.map((t) => (
            <text key={t} className="axis" x={x(t)} y={bottom + 18} textAnchor={t === 0 ? "start" : t === max ? "end" : "middle"}>
              {+(t * 100).toFixed(1)}%
            </text>
          ))}

          <line className="pin-stem" x1={pinX} x2={pinX} y1={102} y2={150} />
          <circle className="pin" cx={pinX} cy={150} r={9} />
          <g className="callout">
            <rect x={calloutX} y={46} width={calloutWidth} height={56} rx={8} />
            <text x={calloutX + calloutWidth / 2} y={65} textAnchor="middle" className="callout-main">
              {pct(current.probability)} · {relative}
            </text>
            <text x={calloutX + calloutWidth / 2} y={83} textAnchor="middle">
              {peers ?? "Peer percentile unavailable"}
            </text>
            <text x={calloutX + calloutWidth / 2} y={97} textAnchor="middle" className="callout-name">
              {current.name.slice(0, 30)}
            </text>
          </g>

          {others.map((other) => (
            <circle
              key={other.id}
              className="peer-dot"
              cx={x(other.probability)}
              cy={168}
              r={7}
              tabIndex={0}
              aria-label={`${other.name}: ${pct(other.probability)}`}
              onMouseEnter={() => setHovered(other)}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered(other)}
              onBlur={() => setHovered(null)}
              onClick={() => setHovered(other)}
            >
              <title>{`${other.name}: ${pct(other.probability)}`}</title>
            </circle>
          ))}
        </svg>
      </div>

      {hovered && others.some((o) => o.id === hovered.id) && (
        <p className="peer-tooltip" role="status">
          <strong>{hovered.name}</strong>: {pct(hovered.probability)}
          {hovered.tier ? ` · ${hovered.tier} tier` : ""}
        </p>
      )}

      {history.length > 0 && (
        <div className="recent">
          <span>
            Recent: {history.map((h) => `${h.id} ${pct(h.probability)}`).join(" · ")}
          </span>
          <button type="button" onClick={onClear}>
            Clear history
          </button>
        </div>
      )}

      {(!hasCutoffs || !hasRate) && (
        <p className="chart-note">Benchmark data was not fully provided, so default reference values are shown.</p>
      )}
    </section>
  );
}

export function DriverImpact({ drivers }: { drivers: Driver[] }) {
  if (drivers.length === 0) return <p>Driver details are not available for this result.</p>;
  const largest = Math.max(0, ...drivers.map((d) => (isNum(d.contribution) ? Math.abs(d.contribution) : 0)));

  return (
    <>
      <div className="impact-legend" aria-hidden="true">
        <span>◀ Lowers risk</span>
        <span>Increases risk ▶</span>
      </div>
      <ul className="impact">
        {drivers.map((driver, index) => {
          const side =
            driver.direction === "increases risk" ? "up" : driver.direction === "lowers risk" ? "down" : null;
          const size =
            isNum(driver.contribution) && largest > 0 ? (Math.abs(driver.contribution) / largest) * 50 : 0;
          return (
            <li key={driver.feature ?? index}>
              <div className="impact-text">
                <span>{driver.label || driver.feature}</span>
                <strong>{driver.display_value ?? driver.value ?? "N/A"}</strong>
              </div>
              <div
                className="impact-track"
                role="img"
                aria-label={
                  side === "up" ? "Increases risk" : side === "down" ? "Lowers risk" : "Direction unavailable"
                }
              >
                {side && size > 0 && <span className={`impact-bar ${side}`} style={{ width: `${size}%` }} />}
              </div>
              {(!side || size === 0) && <small>Impact size or direction unavailable</small>}
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function FilingInfo() {
  const [open, setOpen] = useState(false);
  return (
    <span className="info">
      <button
        type="button"
        aria-label="What is SEC Form 8-K Item 2.05?"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        onBlur={() => setOpen(false)}
      >
        i
      </button>
      <span className={`info-text ${open ? "open" : ""}`} role="tooltip">
        Item 2.05 of Form 8-K is how US public companies report committing to an exit or restructuring plan with
        material costs, which can include layoffs. Smaller layoffs may never be filed.
      </span>
    </span>
  );
}
