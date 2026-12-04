/*author:kamaleshwaran
  date:2024-06-15
  description:Dashboard page for Synapse application. Displays user-specific data and allows logout.
*/

import React, { useEffect, useRef, useState } from 'react';
import Header from '../components/Header';
import '../App.css';
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';

const MAX_RETRIES = 6; // about a minute of waiting

export default function Dashboard() {
  const { name, logout } = useAuth();
  const navigate = useNavigate();

  // --- Synapse ML Engine State ---
  const [company, setCompany] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState('');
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
    setLoading(false);
    setError(
      response.status === 503
        ? "The AI Engine did not start in time. Please try again."
        : response.status === 404
        ? `No data found for ${company}.`
        : `Search failed (error ${response.status}). Please try again.`
    );
    return;
  }

  const data = await response.json();

  // Success
  setResult(data);
  setError("");
  setLoading(false);
} catch (err: any) {
  setLoading(false);
  setError(err.message || "Something went wrong.");
}
};
 
  const riskClass =
    result?.risk_assessment === "High Risk"
      ? "risk-high"
      : result?.risk_assessment === "Medium Risk"
      ? "risk-medium"
      : "risk-low";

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
                  <h2>{result.company_name}</h2>
                  <p>FY: {result.fiscal_year_analyzed}</p>
                </div>
                <div className="result-score">
                  <strong>{(result.layoff_probability * 100).toFixed(1)}%</strong>
                  <span className="badge">{result.risk_assessment}</span>
                </div>
              </div>

              <div className="risk-meter" aria-hidden="true">
                <span style={{ width: `${result.layoff_probability * 100}%` }} />
              </div>

              <h4>🧠 AI Intelligence Signals</h4>
              <div className="signals-grid">
                <div className="signal">
                  <p className="signal-label">CEO Language Signals</p>
                  <div className="chips">
                    {Object.entries(
                      (result.intelligence_signals.panic_word_frequencies || {}) as Record<string, number>
                    ).map(([word, count]) => (
                      <span key={word} className="badge">
                        {word} × {count}
                      </span>
                    ))}
                  </div>
                  <p>
                    Total occurrences: <strong>{result.intelligence_signals.ceo_panic_words}</strong>
                  </p>
                </div>
                <div className="signal">
                  <p className="signal-label">Macro Interest Rate</p>
                  <strong className="signal-value">{result.intelligence_signals.fed_interest_rate}%</strong>
                </div>
                <div className="signal">
                  <p className="signal-label">NDX Sector Contagion</p>
                  <strong className="signal-value">
                    {(result.intelligence_signals.nasdaq_trend * 100).toFixed(1)}%
                  </strong>
                </div>
              </div>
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