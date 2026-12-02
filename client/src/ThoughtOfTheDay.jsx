import { useEffect, useRef, useState } from 'react';
import { api } from './api';

const MAX_LEN = 180;

export default function ThoughtOfTheDay() {
  const [thoughts, setThoughts] = useState([]);
  const [index, setIndex] = useState(0);
  const [composing, setComposing] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const lastCycleAt = useRef(0);
  const lastPointer = useRef({ x: 0, y: 0 });

  async function refresh() {
    try {
      const data = await api.listTodaysThoughts();
      setThoughts(data.thoughts || []);
      setIndex((i) => {
        const len = (data.thoughts || []).length;
        if (!len) return 0;
        return Math.min(i, len - 1);
      });
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load thoughts');
    } finally {
      setLoaded(true);
    }
  }

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      void refresh();
    }, 60_000);
    return () => clearInterval(timer);
  }, []);

  function cycleThought(e) {
    if (thoughts.length <= 1) return;
    const now = Date.now();
    // One step per enter, or per meaningful move (~14px) with a short cooldown.
    if (e?.type === 'mousemove') {
      const dx = Math.abs(e.clientX - lastPointer.current.x);
      const dy = Math.abs(e.clientY - lastPointer.current.y);
      if (dx + dy < 14) return;
      if (now - lastCycleAt.current < 650) return;
      lastPointer.current = { x: e.clientX, y: e.clientY };
    } else if (e?.type === 'mouseenter') {
      lastPointer.current = { x: e.clientX, y: e.clientY };
      if (now - lastCycleAt.current < 300) return;
    } else if (now - lastCycleAt.current < 650) {
      return;
    }
    lastCycleAt.current = now;
    setIndex((i) => (i + 1) % thoughts.length);
  }

  async function submit(e) {
    e.preventDefault();
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    setError('');
    try {
      const data = await api.createThought(body);
      setThoughts((prev) => [...prev, data.thought]);
      setIndex(thoughts.length);
      setDraft('');
      setComposing(false);
    } catch (err) {
      setError(err.message || 'Could not post thought');
    } finally {
      setBusy(false);
    }
  }

  const current = thoughts[index] || null;

  return (
    <aside
      className="thought-widget"
      onMouseEnter={(e) => cycleThought(e)}
      onMouseMove={(e) => cycleThought(e)}
      aria-label="Thought of the day"
    >
      <div className="thought-widget-head">
        <span className="thought-widget-label">Thought of the day</span>
        {thoughts.length > 1 && (
          <span className="thought-widget-count" aria-hidden="true">
            {index + 1}/{thoughts.length}
          </span>
        )}
      </div>

      {composing ? (
        <form className="thought-compose" onSubmit={submit}>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value.slice(0, MAX_LEN))}
            placeholder="Share a one- or two-liner…"
            rows={2}
            maxLength={MAX_LEN}
            autoFocus
            disabled={busy}
          />
          <div className="thought-compose-meta">
            <span className="muted">{draft.length}/{MAX_LEN}</span>
            <div className="thought-compose-actions">
              <button
                type="button"
                className="linkish"
                onClick={() => {
                  setComposing(false);
                  setDraft('');
                  setError('');
                }}
                disabled={busy}
              >
                Cancel
              </button>
              <button type="submit" disabled={busy || !draft.trim()}>
                Post
              </button>
            </div>
          </div>
        </form>
      ) : (
        <>
          <div className="thought-body">
            {!loaded ? (
              <p className="muted thought-text">Loading…</p>
            ) : current ? (
              <>
                <p className="thought-text">“{current.body}”</p>
                <p className="thought-author">
                  — {current.author?.displayName || current.author?.email || 'Someone'}
                </p>
              </>
            ) : (
              <p className="muted thought-text">No thoughts yet today. Be the first.</p>
            )}
          </div>
          <button
            type="button"
            className="thought-share-btn"
            onClick={() => setComposing(true)}
          >
            Share yours
          </button>
        </>
      )}

      {error && <p className="error thought-error">{error}</p>}
    </aside>
  );
}
