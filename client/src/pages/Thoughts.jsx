import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { formatWhen } from '../components';
import { IconSpark } from '../icons';
import { AppMessage } from '../MessageDialog';

export default function Thoughts() {
  const [thoughts, setThoughts] = useState([]);
  const [day, setDay] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  async function refresh() {
    const data = await api.listTodaysThoughts();
    const next = [...(data.thoughts || [])].sort((a, b) => {
      const byTime = String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      if (byTime) return byTime;
      return Number(b.id || 0) - Number(a.id || 0);
    });
    setThoughts(next);
    setDay(data.day || '');
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await refresh();
        if (!cancelled) setError('');
      } catch (err) {
        if (!cancelled) setError(err.message || 'Could not load thoughts');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function onSubmit(e) {
    e.preventDefault();
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.createThought(body);
      setDraft('');
      await refresh();
    } catch (err) {
      setError(err.message || 'Could not post thought');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page thoughts-page">
      <p className="back-row">
        <Link to="/home">← Back</Link>
      </p>

      <section className="page-hero thoughts-hero">
        <div className="home-hero-copy">
          <h1 className="home-hero-title">
            <span className="hero-greeting">Thought of the day</span>
            <span className="hero-name">Everyone’s lines</span>
          </h1>
          <p className="muted hero-sub">
            {day ? `All thoughts shared today (${day}).` : 'All thoughts shared today.'}
          </p>
        </div>
        <div className="home-hero-visual" aria-hidden="true">
          <span className="thoughts-hero-icon">
            <IconSpark size={48} />
          </span>
        </div>
      </section>

      <section className="account-card thoughts-compose-card">
        <h2 className="section-title">Share yours</h2>
        <form className="stack tight" onSubmit={onSubmit}>
          <label>
            Thought
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value.slice(0, 180))}
              rows={3}
              maxLength={180}
              placeholder="Share a one- or two-liner…"
              disabled={busy}
            />
          </label>
          <div className="thought-compose-meta">
            <span className="muted">{draft.length}/180</span>
            <button type="submit" className="btn-compact" disabled={busy || !draft.trim()}>
              {busy ? 'Posting…' : 'Post'}
            </button>
          </div>
        </form>
        <AppMessage message={error} tone="error" onDismiss={() => setError('')} />
      </section>

      <section className="account-card">
        <h2 className="section-title">
          Today’s thoughts
          {thoughts.length > 0 && (
            <span className="count-badge soft" style={{ marginLeft: '0.5rem' }}>
              {thoughts.length}
            </span>
          )}
        </h2>
        {loading && <p className="muted">Loading…</p>}
        {!loading && thoughts.length === 0 && (
          <p className="muted">No thoughts yet today. Be the first.</p>
        )}
        <ul className="thoughts-day-list">
          {thoughts.map((t) => (
            <li
              key={t.id ?? `${t.author?.id}-${t.createdAt}-${t.body}`}
              className="thoughts-day-item"
            >
              <p className="thought-text">“{t.body}”</p>
              <p className="thought-author">
                — {t.author?.displayName || t.author?.email || 'Someone'}
                <span className="muted"> · {formatWhen(t.createdAt)}</span>
              </p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
