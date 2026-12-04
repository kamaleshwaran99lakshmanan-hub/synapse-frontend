import { useEffect, useState, type FormEvent } from "react";
import "./Rankings.css";

export type Company = {
  ticker: string;
  name: string;
  probability: number | null;
  tier: string | null;
  relative: number | null;
  updatedAt: string | null;
  // Full cached ML response, shown as soon as the card is clicked; null for summary-only rows
  prediction: any;
};

type Rankings = { safe: Company[]; volatile: Company[]; compared: Company[] };

const STORAGE_KEY = "synapse.comparisons";
const TIERS: Record<string, string> = { Low: "risk-low", Moderate: "risk-medium", Elevated: "risk-medium", High: "risk-high" };
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

// A row may carry the cached response in `prediction`/`payload`, or be that response itself
export function toCompany(row: any, fallbackUpdated: string | null = null): Company | null {
  const cached = row?.prediction ?? row?.payload ?? row;
  const ticker = row?.ticker ?? cached?.ticker;
  if (typeof ticker !== "string" || !ticker) return null;
  const probability = row?.probability_180d ?? cached?.probability_180d;
  const relative = row?.relative_to_avg ?? cached?.benchmark?.relative_to_avg;
  const name = row?.company_name ?? cached?.company_name ?? ticker;
  const tier = row?.risk_tier ?? cached?.risk_tier ?? null;
  return {
    ticker,
    name,
    probability: isNum(probability) ? probability : null,
    tier,
    relative: isNum(relative) ? relative : null,
    updatedAt: row?.updated_at ?? row?.updatedAt ?? cached?.updated_at ?? fallbackUpdated,
    prediction: Array.isArray(cached?.top_drivers)
      ? { ...cached, ticker, company_name: name, probability_180d: probability, risk_tier: tier }
      : null,
  };
}

function toList(rows: unknown, updated: string | null, limit: number): Company[] {
  if (!Array.isArray(rows)) return [];
  return rows
    .map((row) => toCompany(row, updated))
    .filter((c): c is Company => c !== null)
    .slice(0, limit);
}

export function useRankings() {
  const [data, setData] = useState<Rankings>({ safe: [], volatile: [], compared: [] });
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    const controller = new AbortController();
    const token = localStorage.getItem("token");
    fetch(`${import.meta.env.VITE_API_URL}/api/dashboard/rankings`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw new Error(`status ${response.status}`);
        return response.json();
      })
      .then((body) => {
        const updated = body?.lastUpdated ?? null;
        setData({
          safe: toList(body?.topSafe, updated, 3),
          volatile: toList(body?.topVolatile, updated, 3),
          compared: toList(body?.topCompared, updated, 5),
        });
        setStatus("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus("error");
      });
    return () => controller.abort();
  }, []);

  return { ...data, status };
}

export function useComparisons() {
  const [added, setAdded] = useState<Company[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
      return Array.isArray(saved) ? saved.filter((c) => c?.ticker && c?.prediction) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(added));
    } catch {
      // Storage full or blocked: the strip still works until the page is reloaded
    }
  }, [added]);

  return {
    added,
    add: (company: Company) => setAdded((list) => [...list.filter((c) => c.ticker !== company.ticker), company]),
    remove: (ticker: string) => setAdded((list) => list.filter((c) => c.ticker !== ticker)),
  };
}

export function timeAgo(date: string | null): string | null {
  const then = date ? Date.parse(date) : NaN;
  if (Number.isNaN(then)) return null;
  const minutes = Math.max(0, Math.floor((Date.now() - then) / 60000));
  if (minutes < 1) return "Updated just now";
  if (minutes < 60) return `Updated ${minutes}m ago`;
  if (minutes < 48 * 60) return `Updated ${Math.floor(minutes / 60)}h ago`;
  return `Updated ${Math.floor(minutes / 1440)}d ago`;
}

function CompanyCard({ company, className, onOpen }: { company: Company; className: string; onOpen: (c: Company) => void }) {
  return (
    <button type="button" className={`card company-card ${className}`} onClick={() => onOpen(company)}>
      <span className="company-name">{company.name}</span>
      <span className="company-ticker">{company.ticker}</span>
      <strong>{company.probability === null ? "N/A" : `${(company.probability * 100).toFixed(1)}%`}</strong>
      <span className="company-tags">
        <span className={`tier-badge ${TIERS[company.tier ?? ""] ?? "risk-unknown"}`}>
          {company.tier ? `${company.tier} risk` : "Tier unavailable"}
        </span>
        {company.relative !== null && <span className="avg-tag">{company.relative.toFixed(1)}x avg</span>}
      </span>
    </button>
  );
}

type SectionsProps = {
  rankings: ReturnType<typeof useRankings>;
  comparisons: ReturnType<typeof useComparisons>;
  onOpen: (company: Company) => void;
  // Resolves to an error message, or null when the ticker was added
  onAdd: (ticker: string) => Promise<string | null>;
};

export function RankingSections({ rankings, comparisons, onOpen, onAdd }: SectionsProps) {
  const empty =
    rankings.status === "loading" ? "Loading…" : rankings.status === "error" ? "Rankings unavailable" : "No data yet";

  const slot = (list: Company[], index: number, className: string) =>
    list[index] ? (
      <CompanyCard company={list[index]} className={className} onOpen={onOpen} />
    ) : (
      <div className={`card placeholder ${className}`}>{empty}</div>
    );

  // First card is full width; the other two share a row
  const column = (title: string, list: Company[], feature: string) => (
    <div className="category-column">
      <h2>{title}</h2>
      {slot(list, 0, `feature-card ${feature}`)}
      <div className="small-cards-grid">
        {slot(list, 1, "small-card")}
        {slot(list, 2, "small-card")}
      </div>
    </div>
  );

  const addedTickers = new Set(comparisons.added.map((c) => c.ticker));
  const compared = rankings.compared.filter((c) => !addedTickers.has(c.ticker));

  return (
    <>
      <section className="companies-split-grid">
        {column("🛡️ Top Safe Companies", rankings.safe, "safe-feature")}
        {column("⚠️ Top Volatile Companies", rankings.volatile, "volatile-feature")}
      </section>

      <section className="comparisons-section">
        <h2>Top Compared Companies</h2>
        <div className="comparisons-grid">
          {compared.map((company) => (
            <CompanyCard key={company.ticker} company={company} className="comparison-card" onOpen={onOpen} />
          ))}
          {comparisons.added.map((company) => (
            <div key={company.ticker} className="added-card">
              <CompanyCard company={company} className="comparison-card" onOpen={onOpen} />
              <button
                type="button"
                className="remove-card"
                aria-label={`Remove ${company.ticker} from comparisons`}
                onClick={() => comparisons.remove(company.ticker)}
              >
                ×
              </button>
            </div>
          ))}
          {compared.length === 0 && comparisons.added.length === 0 && (
            <div className="card comparison-card placeholder">{empty}</div>
          )}
          <AddComparison onAdd={onAdd} />
        </div>
      </section>
    </>
  );
}

function AddComparison({ onAdd }: { onAdd: SectionsProps["onAdd"] }) {
  const [open, setOpen] = useState(false);
  const [ticker, setTicker] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ticker.trim() || busy) return;
    setBusy(true);
    setMessage("");
    const problem = await onAdd(ticker.trim());
    setBusy(false);
    if (problem) return setMessage(problem);
    setTicker("");
    setOpen(false);
  };

  return (
    <div className="card comparison-card add-comparison-card">
      {open ? (
        <form onSubmit={submit}>
          <input
            autoFocus
            aria-label="Ticker to compare"
            placeholder="Ticker, e.g. META"
            value={ticker}
            onChange={(e) => setTicker(e.target.value.toUpperCase())}
          />
          <button type="submit" disabled={busy}>{busy ? "Adding…" : "Add"}</button>
          <button type="button" onClick={() => setOpen(false)}>Cancel</button>
          {message && <p role="alert">{message}</p>}
        </form>
      ) : (
        <button type="button" onClick={() => setOpen(true)}>+ Add Comparison</button>
      )}
    </div>
  );
}
