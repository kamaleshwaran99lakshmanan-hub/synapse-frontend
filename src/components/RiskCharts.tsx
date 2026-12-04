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

// Used only when the API sends no benchmark. Cutoffs match the v2_180d model metadata.
const FALLBACK_CUTOFFS = [0.0156, 0.0255, 0.0474];
const FALLBACK_BASE_RATE = 0.039;
const ZONES = ["Low", "Moderate", "Elevated", "High"];

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const pct = (p: number) => `${(p * 100).toFixed(1)}%`;

type Point = { quarter: string; date: string | null; probability: number; tier: string | null; time: number };

// Past filings from response.history, oldest first. Malformed entries are skipped.
function pastPoints(raw: unknown, presentDate: unknown): Point[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item): Point => {
      const date: string | null = item?.as_of_filing_date ?? item?.filing_date ?? null;
      const time = date ? Date.parse(date) : NaN;
      const month = Number.isNaN(time)
        ? null
        : new Date(time).toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });
      return {
        quarter: item?.quarter ?? item?.fiscal_quarter ?? month ?? "Earlier",
        date,
        probability: item?.probability_180d ?? item?.probability,
        tier: item?.risk_tier ?? null,
        time,
      };
    })
    .filter((p) => isNum(p.probability) && p.probability >= 0 && p.probability <= 1 && !(p.date && p.date === presentDate))
    .sort((a, b) => (a.time || 0) - (b.time || 0));
}

type TrajectoryProps = {
  probability: number;
  tier?: string;
  filingDate?: string | null;
  history?: unknown;
  historyNote?: unknown;
  benchmark?: Benchmark | null;
};

export function RiskTrajectory({ probability, tier, filingDate, history, historyNote, benchmark }: TrajectoryProps) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [active, setActive] = useState<number | null>(null);

  // Draw at the real pixel width so text stays readable on phones
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(260, entry.contentRect.width)));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  // The API sends { Low: 0, Moderate, Elevated, High }: each tier's lower bound
  const rawCutoffs = benchmark?.tier_cutoffs as Record<string, unknown> | undefined;
  const sentCutoffs = ZONES.slice(1).map((zone) => rawCutoffs?.[zone]);
  const hasCutoffs = sentCutoffs.every(isNum);
  const cutoffs = hasCutoffs ? (sentCutoffs as number[]) : FALLBACK_CUTOFFS;
  const sentRate = benchmark?.base_rate;
  const hasRate = isNum(sentRate) && sentRate > 0;
  const baseRate = hasRate ? sentRate : FALLBACK_BASE_RATE;

  const earlier = pastPoints(history, filingDate);
  const past = earlier.length >= 2 ? earlier : [];
  const present: Point = {
    quarter: "Present",
    date: filingDate ?? null,
    probability,
    tier: tier ?? null,
    time: filingDate ? Date.parse(filingDate) : NaN,
  };
  const points = [...past, present];

  // Change against the filing closest to one year earlier (within about a quarter)
  const yearAgo = present.time - 365 * 86400000;
  const match = past
    .filter((p) => Math.abs(p.time - yearAgo) <= 75 * 86400000)
    .sort((a, b) => Math.abs(a.time - yearAgo) - Math.abs(b.time - yearAgo))[0];
  const delta = match ? (probability - match.probability) * 100 : null;

  const relative = isNum(benchmark?.relative_to_avg)
    ? benchmark.relative_to_avg
    : probability / baseRate;
  const badge = [
    pct(probability),
    `${relative.toFixed(1)}x avg`,
    isNum(benchmark?.percentile)
      ? `Higher risk than ${Math.round(benchmark.percentile)}% of peers`
      : "Peer percentile unavailable",
  ].join(" · ");

  const max = Math.max(0.12, ...points.map((p) => p.probability * 1.25));
  const height = 240;
  const left = 38;
  const right = width - 66;
  const top = 10;
  const bottom = 210;
  const x = (i: number) =>
    points.length === 1 ? right - 10 : left + 8 + (i / (points.length - 1)) * (right - left - 18);
  const y = (p: number) => bottom - (p / max) * (bottom - top);
  const edges = [0, ...cutoffs, max];
  // Horizontal control handles give a smooth line that never overshoots a value
  const line = points
    .map((p, i) => {
      if (i === 0) return `M${x(0)},${y(p.probability)}`;
      const mid = (x(i - 1) + x(i)) / 2;
      return `C${mid},${y(points[i - 1].probability)} ${mid},${y(p.probability)} ${x(i)},${y(p.probability)}`;
    })
    .join(" ");
  const labelEvery = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor((right - left) / 60))));
  const shown = active !== null ? points[active] : null;

  return (
    <section className="trajectory">
      <h4>Risk history &amp; current outlook</h4>
      <p className="trend-badge">
        {badge}
        <span>
          {delta === null
            ? "1-year trend unavailable"
            : `${delta > 0 ? "▲ +" : delta < 0 ? "▼ " : ""}${delta.toFixed(1)} pts vs. 1 year ago`}
        </span>
      </p>

      <div ref={box}>
        <svg
          width="100%"
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="group"
          aria-label={`6-month risk over time, currently ${pct(probability)}`}
        >
          {ZONES.map((zone, i) => {
            const upper = y(Math.min(edges[i + 1], max));
            const lower = y(Math.min(edges[i], max));
            return (
              <g key={zone} className={`zone zone-${zone.toLowerCase()}`}>
                <rect x={left} y={upper} width={right - left} height={Math.max(0, lower - upper)} />
                <text x={right + 6} y={(upper + lower) / 2 + 4}>
                  {zone}
                </text>
              </g>
            );
          })}
          {[0, max / 2, max].map((t) => (
            <text key={t} className="axis" x={left - 6} y={y(t) + 4} textAnchor="end">
              {Math.round(t * 100)}%
            </text>
          ))}

          <line className="average" x1={left} x2={right} y1={y(baseRate)} y2={y(baseRate)} />
          <text className="axis" x={left + 4} y={y(baseRate) - 5}>
            Tech Avg {pct(baseRate)}
          </text>

          {points.length > 1 && <path className="trend-line" d={line} />}
          {points.map((p, i) => {
            const isPresent = i === points.length - 1;
            return (
              <g key={i}>
                <circle
                  className={isPresent ? "pin" : "past-dot"}
                  cx={x(i)}
                  cy={y(p.probability)}
                  r={isPresent ? 8 : 4}
                />
                <circle
                  className="hit"
                  cx={x(i)}
                  cy={y(p.probability)}
                  r={12}
                  tabIndex={0}
                  aria-label={`${p.quarter}: ${pct(p.probability)}`}
                  onMouseEnter={() => setActive(i)}
                  onMouseLeave={() => setActive(null)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  onClick={() => setActive(i)}
                />
                {(points.length - 1 - i) % labelEvery === 0 && (
                  <text className="axis" x={x(i)} y={bottom + 18} textAnchor={isPresent ? "end" : "middle"}>
                    {p.quarter}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <p className="point-tooltip" role="status">
        {shown
          ? `${shown.quarter} · Filed ${shown.date ?? "date unavailable"} · ${pct(shown.probability)} · ${
              shown.tier ? `${shown.tier} tier` : "tier unavailable"
            }`
          : "Hover or tap a point for details."}
      </p>
      {past.length > 0 && (
        <p className="chart-note">
          {typeof historyNote === "string" && historyNote
            ? historyNote
            : "Past quarters may be re-scored with the current model. They show a trend, not past accuracy."}
        </p>
      )}
      {past.length === 0 && (
        <p className="chart-note">Not enough filing history to show a trend, so only the current score is plotted.</p>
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
