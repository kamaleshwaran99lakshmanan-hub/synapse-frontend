/*author:kamaleshwaran
  date:2024-06-15
  description:Dashboard page for Synapse application. Displays user-specific data and allows logout.
*/

import React, { useEffect, useRef, useState } from 'react';
import Header from '../components/Header';
import '../App.css';
import { DriverImpact, FilingInfo, RiskLandscape, type Driver, type Searched } from '../components/RiskCharts';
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
  const [history, setHistory] = useState<Searched[]>([]);
  const retryTimer = useRef<number | undefined>(undefined);

  // Cancel a pending retry when leaving the page
  useEffect(() => () => window.clearTimeout(retryTimer.current), []);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  // --- API Fetch Function ---
const handleSearch = async (
  e?: React.FormEvent,
  retryCount = 0
) => {
  if (e) e.preventDefault();

  if (!company.trim()) return;

  // Only show loading on first request
  if (retryCount === 0) {
    setLoading(true);
    setError("");
    setResult(null);
  }

try {
  const response = await fetch(
    `${import.meta.env.VITE_API_URL}/api/prediction/${encodeURIComponent(
      company
    )}`
  );

  // 503 means the AI engine is still waking up, so retry a limited number of times
  if (response.status === 503 && retryCount < MAX_RETRIES) {
    setError(
      `🤖 AI Engine is starting... Retrying in 10 seconds (${retryCount + 1}/${MAX_RETRIES}).`
    );

    retryTimer.current = window.setTimeout(() => {
      handleSearch(undefined, retryCount + 1);
    }, 10000);

    return;
  }

  if (!response.ok) {
    // The ML engine explains its errors as { detail: { code, message } }
    const body = await response.json().catch(() => null);
    const message =
      typeof body?.detail?.message === "string" ? body.detail.message : "";
    setLoading(false);
    setError(
      message ||
        (response.status === 503
          ? "The AI Engine did not start in time. Please try again."
          : response.status === 404
          ? `No data found for ${company}.`
          : `Search failed (error ${response.status}). Please try again.`)
    );
    return;
  }

  const data = await response.json();

  // Success
  setResult(data);
  if (Number.isFinite(data?.probability_180d)) {
    const entry: Searched = {
      id: data.ticker || data.company_name || company,
      name: data.company_name || data.ticker || company,
      probability: data.probability_180d,
      tier: data.risk_tier,
    };
    setHistory((past) => [entry, ...past.filter((h) => h.id !== entry.id)].slice(0, 5));
  }
  setError("");
  setLoading(false);
} catch (err: any) {
  setLoading(false);
  setError(err.message || "Something went wrong.");
}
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
                <RiskLandscape
                  current={{
                    id: result.ticker || result.company_name || company,
                    name: result.company_name || result.ticker || company,
                    probability: result.probability_180d,
                    tier,
                  }}
                  history={history}
                  benchmark={result.benchmark}
                  percentile={result.percentile ?? result.benchmark?.percentile}
                  relativeToAvg={result.relative_to_avg ?? result.benchmark?.relative_to_avg}
                  onClear={() => setHistory([])}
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

          {/* --- EXISTING STATIC CONTENT (Hides when a result is shown) --- */}
          {!result && (
            <>
              <section className="companies-split-grid">
                <div className="category-column safe-column">
                  <h2>🛡️ Top Safe Companies</h2>
                  <div className="card feature-card safe-feature placeholder">No data yet</div>
                  <div className="small-cards-grid">
                    <div className="card small-card placeholder">No data yet</div>
                    <div className="card small-card placeholder">No data yet</div>
                  </div>
                </div>
                <div className="category-column volatile-column">
                  <h2>⚠️ Top Volatile Companies</h2>
                  <div className="card feature-card volatile-feature placeholder">No data yet</div>
                  <div className="small-cards-grid">
                    <div className="card small-card placeholder">No data yet</div>
                    <div className="card small-card placeholder">No data yet</div>
                  </div>
                </div>
              </section>

              <section className="comparisons-section">
                <h2>Top Compared Companies</h2>
                <div className="comparisons-grid">
                  <div className="card comparison-card placeholder">No data yet</div>
                  <div className="card comparison-card placeholder">No data yet</div>
                  <div className="card add-comparison-card">
                    <button>+ Add Comparison</button>
                  </div>
                </div>
              </section>
            </>
          )}

        </main>
      </div>
    </>
  );
}