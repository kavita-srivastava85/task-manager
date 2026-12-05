import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';

export default function Rewards() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const next = await api.getRewards();
        if (!cancelled) setData(next);
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) return <p className="muted">Loading rewards…</p>;
  if (error) return <p className="error">{error}</p>;
  if (!data) return null;

  return (
    <div className="page rewards-page">
      <section className="home-hero page-hero rewards-hero">
        <div className="home-hero-copy">
          <h1 className="page-hero-title">Rewards</h1>
          <p className="muted hero-sub">
            Earn points for helpful collaboration — discussions, replies, and articles.
          </p>
          <p className="rewards-total-inline">
            <strong>{data.totalPoints}</strong>
            <span className="muted">total points</span>
          </p>
        </div>
        <div className="home-hero-visual" aria-hidden="true">
          <img
            className="hero-illustration"
            src="/heroes/hero-rewards-trophy.png"
            alt=""
            width={342}
            height={340}
          />
        </div>
      </section>

      <div className="rewards-grid">
        <section className="overview-card">
          <h2>Your breakdown</h2>
          <ul className="rewards-breakdown">
            {data.breakdown.map((row) => (
              <li key={row.key}>
                <div>
                  <strong>{row.label}</strong>
                  <span className="muted">
                    {row.count} × {row.pointsEach} pts
                  </span>
                </div>
                <span className="points-pill">+{row.points}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="overview-card">
          <h2>How points work</h2>
          <ul className="rewards-rules">
            {data.rules.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
          <p className="muted rewards-cta-row">
            Publish an article on the{' '}
            <Link to="/articles">Articles</Link> page, or mark a reply Helpful in a
            thread.
          </p>
        </section>
      </div>
    </div>
  );
}
