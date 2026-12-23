import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, appUrl } from './api';
import { AppMessage } from './MessageDialog';

const MAX_LEN = 180;

function authorName(thought) {
  return thought?.author?.displayName || thought?.author?.email || 'Someone';
}

export default function ThoughtOfTheDay() {
  const navigate = useNavigate();
  const [thoughts, setThoughts] = useState([]);
  const [expanded, setExpanded] = useState(false);
  const [composing, setComposing] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const rootRef = useRef(null);
  const hoverExpand = useRef(false);

  async function refresh() {
    try {
      const data = await api.listTodaysThoughts();
      const next = [...(data.thoughts || [])].sort((a, b) => {
        const byTime = String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
        if (byTime) return byTime;
        return Number(b.id || 0) - Number(a.id || 0);
      });
      setThoughts(next);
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

  // Outside tap/click collapses when idle (esp. touch), unless composing.
  useEffect(() => {
    if (!expanded || composing) return undefined;

    function onPointerDown(e) {
      if (!rootRef.current?.contains(e.target)) {
        hoverExpand.current = false;
        setExpanded(false);
      }
    }

    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [expanded, composing]);

  function collapseIfIdle() {
    if (composing) return;
    hoverExpand.current = false;
    setExpanded(false);
  }

  function onMouseEnter() {
    hoverExpand.current = true;
    setExpanded(true);
    void refresh();
  }

  function onMouseLeave() {
    hoverExpand.current = false;
    collapseIfIdle();
  }

  function goToThoughtsPage(e) {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    navigate('/thoughts');
  }

  async function submit(e) {
    e.preventDefault();
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.createThought(body);
      setDraft('');
      setComposing(false);
      await refresh();
    } catch (err) {
      setError(err.message || 'Could not post thought');
    } finally {
      setBusy(false);
    }
  }

  const isOpen = expanded || composing;

  return (
    <aside
      ref={rootRef}
      className={`thought-widget${isOpen ? ' is-expanded' : ' is-collapsed'}`}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      aria-label="Thought of the day"
      aria-expanded={isOpen}
    >
      {!isOpen ? (
        <button
          type="button"
          className="thought-widget-chip"
          onClick={goToThoughtsPage}
          aria-label="Open all thoughts of the day"
        >
          <img
            className="thought-widget-bulb"
            src={appUrl('/icons/discussion/bulb-yellow.png')}
            alt=""
            width={18}
            height={18}
            draggable={false}
          />
          Thought of the day
        </button>
      ) : (
        <div id="thought-widget-panel" className="thought-widget-panel">
          <div className="thought-widget-head">
            <button
              type="button"
              className="thought-widget-label thought-widget-label-btn"
              onClick={goToThoughtsPage}
              title="View all thoughts"
            >
              Thought of the day
            </button>
            {thoughts.length > 0 && (
              <span className="thought-widget-count" aria-hidden="true">
                {thoughts.length}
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
                <span className="muted">
                  {draft.length}/{MAX_LEN}
                </span>
                <div className="thought-compose-actions">
                  <button
                    type="button"
                    className="linkish"
                    onClick={() => {
                      setComposing(false);
                      setDraft('');
                      setError('');
                      if (!hoverExpand.current) setExpanded(false);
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
                ) : thoughts.length > 0 ? (
                  <ul className="thought-widget-list">
                    {thoughts.map((thought) => (
                      <li
                        key={thought.id ?? `${thought.author?.id}-${thought.createdAt}-${thought.body}`}
                        className="thought-widget-item"
                      >
                        <p className="thought-text">“{thought.body}”</p>
                        <p className="thought-author">— {authorName(thought)}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted thought-text">No thoughts yet today. Be the first.</p>
                )}
              </div>
              <div className="thought-widget-actions">
                <button
                  type="button"
                  className="linkish thought-view-all"
                  onClick={goToThoughtsPage}
                >
                  View all →
                </button>
                <button
                  type="button"
                  className="thought-share-btn"
                  onClick={() => setComposing(true)}
                >
                  Share yours
                </button>
              </div>
            </>
          )}

          <AppMessage message={error} tone="error" onDismiss={() => setError('')} />
        </div>
      )}
    </aside>
  );
}
