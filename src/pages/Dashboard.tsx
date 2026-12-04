/*author:kamaleshwaran
  date:2024-06-15
  description:Dashboard page for Synapse application. Displays user-specific data and allows logout.
*/

import React, { useEffect, useRef, useState } from 'react';
import Header from '../components/Header';
import '../App.css';
import { DriverImpact, FilingInfo, RiskTrajectory, type Driver } from '../components/RiskCharts';
import { RankingSections, timeAgo, toCompany, useComparisons, useRankings, type Company } from '../components/Rankings';
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';

const MAX_RETRIES = 6; // about a minute of waiting

const TIER_CLASS: Record<string, string> = {
  Low: "risk-low",
  Moderate: "risk-medium",
  Elevated: "risk-medium",
  High: "risk-high",
};

export default function Dashboard() {
  const { name, logout } = useAuth();
  const navigate = useNavigate();

  // --- Synapse ML Engine State ---
  const [company, setCompany] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState('');
  const retryTimer = useRef<number | undefined>(undefined);
  // Bumped whenever the view changes, so a late response can't replace it
  const requestId = useRef(0);
  // Set while the shown result came from the rankings cache
  const [cached, setCached] = useState<Company | null>(null);
  const rankings = useRankings();
  const comparisons = useComparisons();

  // Cancel a pending retry when leaving the page
  useEffect(() => () => window.clearTimeout(retryTimer.current), []);

  const cancelSearch = () => {
    requestId.current += 1;
    window.clearTimeout(retryTimer.current);
    setLoading(false);
    setError("");
  };

  const openCached = (item: Company) => {
    setCompany(item.ticker);
    window.scrollTo({ top: 0, behavior: "smooth" });
    // Without a cached response there is nothing to draw, so fetch it
    if (!item.prediction) {
      runSearch(item.ticker);
      return;
    }
    cancelSearch();
    setResult(item.prediction);
    setCached(item);
  };

  const backToRankings = () => {
    cancelSearch();
    setResult(null);
    setCached(null);
  };

  const addByTicker = async (ticker: string) => {
    try {
      const response = await fetch(`${import.meta.env.VITE_API_URL}/api/prediction/${encodeURIComponent(ticker)}`);
      if (response.status === 503) return "The AI Engine is starting. Try again in a minute.";
      if (!response.ok) return `Could not add ${ticker}.`;
      const item = toCompany(await response.json(), new Date().toISOString());
      if (!item) return `Could not add ${ticker}.`;
      comparisons.add(item);
      return null;
    } catch {
      return "Network error. Please try again.";
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  // --- API Fetch Function ---
  // keepResult leaves the cached card on screen while a live refresh runs
  const runSearch = async (ticker: string, keepResult = false, retryCount = 0) => {
    // Only show loading on first request
    if (retryCount === 0) {
      cancelSearch();
      setLoading(true);
      if (!keepResult) {
        setResult(null);
        setCached(null);
      }
    }
    const id = requestId.current;

try {
  const response = await fetch(
    `${import.meta.env.VITE_API_URL}/api/prediction/${encodeURIComponent(
      ticker
    )}`
  );
  if (id !== requestId.current) return;

  // 503 means the AI engine is still waking up, so retry a limited number of times
  if (response.status === 503 && retryCount < MAX_RETRIES) {
    setError(
      `🤖 AI Engine is starting... Retrying in 10 seconds (${retryCount + 1}/${MAX_RETRIES}).`
    );

    retryTimer.current = window.setTimeout(() => {
      runSearch(ticker, keepResult, retryCount + 1);
    }, 10000);

    return;
  }

  if (!response.ok) {
    // The ML engine explains its errors as { detail: { code, message } }
    const body = await response.json().catch(() => null);
    if (id !== requestId.current) return;
    const message =
      typeof body?.detail?.message === "string" ? body.detail.message : "";
    setLoading(false);
    setError(
      message ||
        (response.status === 503
          ? "The AI Engine did not start in time. Please try again."
          : response.status === 404
          ? `No data found for ${ticker}.`
          : `Search failed (error ${response.status}). Please try again.`)
    );
    return;
  }

  const data = await response.json();
  if (id !== requestId.current) return;

  // Success
  setResult(data);
  setCached(null);
  setError("");
  setLoading(false);
} catch (err: any) {
  if (id !== requestId.current) return;
  setLoading(false);
  setError(err.message || "Something went wrong.");
}
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (company.trim()) runSearch(company.trim());
  };
 
  const tier: string | undefined = TIER_CLASS[result?.risk_tier] ? result.risk_tier : undefined;
  const riskClass = tier ? TIER_CLASS[tier] : "risk-unknown";
  const probability = Number.isFinite(result?.probability_180d)
    ? `${(result.probability_180d * 100).toFixed(1)}%`
    : "N/A";
  const drivers: Driver[] = Array.isArray(result?.top_drivers)
    ? result.top_drivers.filter((d: Driver | null) => d?.label || d?.feature)
    : [];

  // Skip warnings about dashboard signals this card no longer displays
  const warnings: string[] = Array.isArray(result?.warnings)
    ? result.warnings.filter(
        (w: unknown) =>
          typeof w === "string" && !/^(Filing language|Fed rate|Nasdaq trend)/.test(w)
      )
    : [];

  return (
    <>
      <div className="dashboard-page">
        <Header 
          name={name || ""} 
          onLogout={handleLogout} 
        />
        
        <main className="dashboard-container">
          {/* --- HERO SECTION & SEARCH --- */}
          <section className="hero-section">
            <div className="hero-text">
              <h1>Find safe companies to join</h1>
              <p>Real data. Real signals. No guesswork.</p>
            </div>
            <form className="search-form" onSubmit={handleSearch}>
              <input
                type="text"
                aria-label="Company ticker"
                placeholder="Enter company (e.g. META, AMZN)"
                value={company}
                onChange={(e) => setCompany(e.target.value.toUpperCase())}
              />
              <button type="submit" disabled={loading}>
                {loading ? "Starting AI Engine..." : "Analyze Risk"}
              </button>
            </form>
          </section>

          {/* --- ERROR DISPLAY --- */}
          {error && <div className="alert" role="alert">{error}</div>}

          {/* --- ML PREDICTION RESULTS --- */}
          {result && (
            <div className="result-toolbar">
              <button type="button" onClick={backToRankings}>← Rankings</button>
              <div>
                {cached && <span>{timeAgo(cached.updatedAt) ?? "Cached result"}</span>}
                <button type="button" disabled={loading} onClick={() => runSearch(result.ticker || company, true)}>
                  {loading ? "Refreshing…" : "Refresh live"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const item = toCompany(result, cached?.updatedAt ?? new Date().toISOString());
                    if (item) comparisons.add(item);
                  }}
                  disabled={!result.ticker || comparisons.added.some((c) => c.ticker === result.ticker)}
                >
                  {comparisons.added.some((c) => c.ticker === result.ticker) ? "In comparisons" : "+ Compare"}
                </button>
              </div>
            </div>
          )}
          {result && (
            <section className={`card result-card ${riskClass}`}>
              <div className="result-header">
                <div>
                  <h2>{result.company_name || result.ticker || "Unknown company"}</h2>
                  {result.fiscal_year_analyzed && <p>FY: {result.fiscal_year_analyzed}</p>}
                </div>
                <div className="result-score">
                  <p className="signal-label">
                    6-month material restructuring / layoff risk
                    <br />
                    (SEC Form 8-K Item 2.05)
                    <FilingInfo />
                  </p>
                  <strong>{probability}</strong>
                  <span className="badge">{tier ? `${tier} risk tier` : "Risk tier unavailable"}</span>
                </div>
              </div>

              {warnings.length > 0 && (
                <ul className="warnings" aria-label="Model warnings">
                  {warnings.map((warning) => (
                    <li key={warning}>⚠️ {warning}</li>
                  ))}
                </ul>
              )}

              {Number.isFinite(result.probability_180d) && (
                <RiskTrajectory
                  key={`${result.ticker}-${result.as_of_filing_date}`}
                  probability={result.probability_180d}
                  tier={tier}
                  filingDate={result.as_of_filing_date}
                  history={result.history}
                  historyNote={result.history_note}
                  benchmark={result.benchmark}
                />
              )}

              <h4>Top drivers</h4>
              <DriverImpact drivers={drivers} />

              <footer className="result-footer">
                <span>As of filing date: {result.as_of_filing_date || "Not available"}</span>
                <span>Model: {result.model_version || "Not available"}</span>
              </footer>
            </section>
          )}

          {/* --- RANKINGS (hidden while a result is shown) --- */}
          {!result && (
            <RankingSections
              rankings={rankings}
              comparisons={comparisons}
              onOpen={openCached}
              onAdd={addByTicker}
            />
          )}

        </main>
      </div>
    </>
  );
}