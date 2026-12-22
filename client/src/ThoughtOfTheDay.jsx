import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, appUrl } from './api';
import { AppMessage } from './MessageDialog';

const MAX_LEN = 180;

export default function ThoughtOfTheDay() {
  const navigate = useNavigate();
  const [thoughts, setThoughts] = useState([]);
  const [index, setIndex] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [composing, setComposing] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const lastCycleAt = useRef(0);
  const lastPointer = useRef({ x: 0, y: 0 });
  const rootRef = useRef(null);
  const hoverExpand = useRef(false);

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

  function openExpanded(e) {
    setExpanded(true);
    if (e) cycleThought(e);
  }

  function collapseIfIdle() {
    if (composing) return;
    hoverExpand.current = false;
    setExpanded(false);
  }

  function onMouseEnter(e) {
    hoverExpand.current = true;
    openExpanded(e);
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
  const isOpen = expanded || composing;

  return (
    <aside
      ref={rootRef}
      className={`thought-widget${isOpen ? ' is-expanded' : ' is-collapsed'}`}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onMouseMove={isOpen ? (e) => cycleThought(e) : undefined}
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
