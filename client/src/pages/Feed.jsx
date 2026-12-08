import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { discussionHeading, formatWhen, snippetText } from '../components';
import {
  IconBookmark,
  IconChat,
  IconCheck,
  IconDraft,
  IconPaperclip,
  IconPlus,
  IconSearch,
  IconSend,
} from '../icons';
import { ChatBubblesArt } from '../illustrations';
import RichTextEditor from '../RichTextEditor';
import { plainTextFromHtml } from '../sanitizeHtml';

const PREVIEW_COUNT = 3;

const FILTER_VIEWS = new Set([
  'open',
  'progress',
  'in_progress',
  'closed',
  'saved',
  'mine',
  'replied',
  'new_replies',
  'replies',
  'mentions',
  'likes',
]);

function ChatRow({ post, active }) {
  return (
    <li>
      <Link
        to={`/posts/${post.id}`}
        className={`side-chat-link${active ? ' is-active' : ''}`}
      >
        <span className="side-chat-icon" aria-hidden="true">
          <IconChat size={14} />
        </span>
        <span className="side-chat-copy">
          <span className="side-chat-title">{discussionHeading(post)}</span>
          <span className="muted side-chat-meta">
            {post.author.displayName} · {formatWhen(post.updatedAt || post.createdAt)}
          </span>
        </span>
      </Link>
    </li>
  );
}

function SideList({ items, emptyLabel, expanded }) {
  const visible = expanded ? items : items.slice(0, PREVIEW_COUNT);
  return (
    <>
      {items.length === 0 && <p className="muted side-empty">{emptyLabel}</p>}
      <ul className={`side-chat-list${expanded ? ' expanded' : ''}`}>
        {visible.map((post) => (
          <ChatRow key={post.id} post={post} />
        ))}
      </ul>
    </>
  );
}

function EmptyMine({ onStart }) {
  return (
    <div className="mine-empty">
      <div className="mine-empty-art" aria-hidden="true">
        <ChatBubblesArt className="mine-bubbles-svg" />
      </div>
      <p className="mine-empty-title">No discussions yet</p>
      <button type="button" className="mine-empty-cta" onClick={onStart}>
        Start your first discussion
      </button>
    </div>
  );
}

function filterTitle(view) {
  switch (view) {
    case 'open':
      return 'Open Discussions';
    case 'progress':
    case 'in_progress':
      return 'In Progress';
    case 'closed':
      return 'Closed Discussions';
    case 'saved':
      return 'Saved Discussions';
    case 'mine':
      return 'Started by me';
    case 'replied':
      return 'Replied by me';
    case 'new_replies':
    case 'replies':
      return 'New Replies';
    case 'mentions':
      return 'Mentions';
    case 'likes':
      return 'Likes received';
    case 'drafts':
      return 'Drafts';
    default:
      return '';
  }
}

export default function Feed() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const view = String(searchParams.get('view') || '').toLowerCase();
  const wantCompose = String(searchParams.get('compose') || '') === '1';
  const isDraftsView = view === 'drafts';
  const filterView = FILTER_VIEWS.has(view) ? view : '';
  const closedSectionRef = useRef(null);
  const mineSectionRef = useRef(null);
  const [posts, setPosts] = useState([]);
  const [filterPosts, setFilterPosts] = useState([]);
  const [drafts, setDrafts] = useState([]);
  const [users, setUsers] = useState([]);
  const [topic, setTopic] = useState('');
  const [body, setBody] = useState('');
  const [files, setFiles] = useState(null);
  const [draftId, setDraftId] = useState(null);
  const [copyFlashId, setCopyFlashId] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showComposer, setShowComposer] = useState(wantCompose || isDraftsView);
  const [mobileTab, setMobileTab] = useState(() =>
    view === 'mine' ? 'mine' : view === 'closed' ? 'all' : 'recent',
  );
  const [search, setSearch] = useState('');
  const [searchBusy, setSearchBusy] = useState(false);
  const [openExpanded, setOpenExpanded] = useState(false);
  const [closedExpanded, setClosedExpanded] = useState(() => view === 'closed');

  async function load(q = '') {
    const query = String(q || '').trim();
    const [{ posts: next }, { users: directory }] = await Promise.all([
      query ? api.listPosts({ q: query, mine: true }) : api.listPosts(),
      api.listUsers(),
    ]);
    setPosts(next);
    setUsers(directory);
  }

  async function loadFilter(nextView) {
    if (!nextView || nextView === 'drafts') {
      setFilterPosts([]);
      return;
    }
    const { posts: next } = await api.listPosts({ view: nextView });
    setFilterPosts(next);
  }

  async function loadDrafts() {
    const { drafts: next } = await api.listDrafts();
    setDrafts(next);
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await load();
        if (!cancelled && filterView) await loadFilter(filterView);
        if (!cancelled && isDraftsView) await loadDrafts();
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

  useEffect(() => {
    if (view === 'closed') {
      setClosedExpanded(true);
      setMobileTab('all');
    } else if (view === 'mine') {
      setMobileTab('mine');
    } else if (isDraftsView || wantCompose || filterView) {
      setMobileTab('recent');
      setShowComposer(isDraftsView || wantCompose);
      if (filterView) {
        loadFilter(filterView).catch((err) => setError(err.message));
      }
      if (isDraftsView) {
        loadDrafts().catch((err) => setError(err.message));
      }
    } else {
      setFilterPosts([]);
    }
  }, [view, wantCompose]);

  useEffect(() => {
    if (loading) return undefined;
    if (view === 'closed' && closedSectionRef.current) {
      closedSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (view === 'mine' && mineSectionRef.current) {
      mineSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [loading, view, posts.length]);

  useEffect(() => {
    if (loading) return undefined;
    const q = search.trim();
    const timer = setTimeout(() => {
      setSearchBusy(true);
      load(q)
        .catch((err) => setError(err.message))
        .finally(() => setSearchBusy(false));
    }, 280);
    return () => clearTimeout(timer);
  }, [search]);

  const allOpen = useMemo(
    () => posts.filter((p) => (p.status || 'open') === 'open'),
    [posts],
  );
  const allClosed = useMemo(
    () => posts.filter((p) => p.status === 'closed'),
    [posts],
  );
  const myChats = useMemo(
    () => posts.filter((p) => Number(p.author.id) === Number(user?.id)),
    [posts, user?.id],
  );
  const recentAll = useMemo(() => posts.slice(0, 6), [posts]);
  const isSearching = search.trim().length > 0;
  const centerHeading = isDraftsView
    ? 'Drafts'
    : filterView
      ? filterTitle(filterView)
      : isSearching
        ? 'Search results'
        : 'Recent Discussions';
  const centerList = filterView ? filterPosts : recentAll;

  async function onCreate(e) {
    e.preventDefault();
    setError('');
    if (!plainTextFromHtml(body)) {
      setError('Write a discussion first');
      return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      if (topic.trim()) fd.append('title', topic.trim());
      fd.append('body', body);
      if (files) {
        for (const f of files) fd.append('files', f);
      }
      const { post } = await api.createPost(fd);
      if (draftId) {
        try {
          await api.deleteDraft(draftId);
        } catch {
          // Publish still succeeded.
        }
      }
      setTopic('');
      setBody('');
      setFiles(null);
      setDraftId(null);
      e.target.reset?.();
      setShowComposer(false);
      await load();
      if (isDraftsView) await loadDrafts();
      window.location.assign(`/posts/${post.id}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onSaveDraft(e) {
    e?.preventDefault?.();
    setError('');
    if (!topic.trim() && !plainTextFromHtml(body).trim()) {
      setError('Write a draft first');
      return;
    }
    setBusy(true);
    try {
      const payload = { title: topic.trim(), body };
      if (draftId) {
        await api.updateDraft(draftId, payload);
      } else {
        const { draft } = await api.createDraft(payload);
        setDraftId(draft.id);
      }
      await loadDrafts();
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function editDraft(draft) {
    setDraftId(draft.id);
    setTopic(draft.title || '');
    setBody(draft.body || '');
    setShowComposer(true);
    setMobileTab('recent');
  }

  async function removeDraft(id) {
    setBusy(true);
    try {
      await api.deleteDraft(id);
      if (Number(draftId) === Number(id)) {
        setDraftId(null);
        setTopic('');
        setBody('');
      }
      await loadDrafts();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function copyDraft(draft) {
    const title = String(draft.title || '').trim();
    const plain = plainTextFromHtml(draft.body || '');
    const text = title ? `${title}\n\n${plain}` : plain;
    if (!text.trim()) {
      setError('Draft is empty');
      return;
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setError('');
      setCopyFlashId(draft.id);
      window.setTimeout(() => {
        setCopyFlashId((cur) => (cur === draft.id ? null : cur));
      }, 1600);
    } catch (err) {
      setError(err.message || 'Could not copy draft');
    }
  }

  async function clearSearch() {
    setSearch('');
    setSearchBusy(true);
    try {
      await load('');
    } catch (err) {
      setError(err.message);
    } finally {
      setSearchBusy(false);
    }
  }

  function openComposer() {
    setShowComposer(true);
    setMobileTab('recent');
  }

  return (
    <div className="home-layout">
      <section className="home-hero">
        <div className="home-hero-copy">
          <h1 className="home-hero-title">
            <span className="hero-greeting">Welcome Back,</span>
            <span className="hero-name">{user?.displayName || 'there'}!</span>
          </h1>
          <p className="muted hero-sub">
            Start a discussion, share updates, ask questions, or collaborate with your team.
          </p>
        </div>
        <div className="home-hero-visual" aria-hidden="true">
          <img
            className="hero-illustration"
            src="/heroes/hero-home-chat-workspace.png"
            alt=""
            width={512}
            height={341}
          />
        </div>
        <div className="feed-search-bar hero-search">
          <label className="feed-search-wrap">
            <IconSearch size={14} />
            <input
              type="search"
              className="feed-search-input compact"
              placeholder="Search discussions..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search discussions"
            />
          </label>
          {isSearching && (
            <button type="button" className="linkish" onClick={clearSearch}>
              Clear
            </button>
          )}
          {searchBusy && <span className="muted">…</span>}
        </div>
      </section>

      <div className="chat-layout three-col">
        <div className="mobile-feed-tabs" role="tablist" aria-label="Discussions">
          <button
            type="button"
            role="tab"
            className={mobileTab === 'all' ? 'active' : ''}
            aria-selected={mobileTab === 'all'}
            onClick={() => setMobileTab('all')}
          >
            All
          </button>
          <button
            type="button"
            role="tab"
            className={mobileTab === 'recent' ? 'active' : ''}
            aria-selected={mobileTab === 'recent'}
            onClick={() => setMobileTab('recent')}
          >
            Recent
          </button>
          <button
            type="button"
            role="tab"
            className={mobileTab === 'mine' ? 'active' : ''}
            aria-selected={mobileTab === 'mine'}
            onClick={() => setMobileTab('mine')}
          >
            Mine
          </button>
        </div>

        <aside
          className={`chat-side mobile-panel${mobileTab === 'all' ? ' mobile-show' : ''}`}
        >
          <h2 className="side-heading">
            <IconChat size={16} /> Open
            <span className="count-badge">{allOpen.length}</span>
          </h2>
          {loading && <p className="muted">Loading…</p>}
          {!loading && (
            <SideList
              items={allOpen}
              emptyLabel={isSearching ? 'No matches' : 'No open discussions'}
              expanded={openExpanded}
            />
          )}
          {!loading && allOpen.length > PREVIEW_COUNT && (
            <button
              type="button"
              className="linkish view-more-btn"
              onClick={() => setOpenExpanded((v) => !v)}
            >
              {openExpanded ? 'View less' : 'View more'}
            </button>
          )}

          <div
            ref={closedSectionRef}
            id="closed-discussions"
            className={`closed-section${view === 'closed' ? ' is-focused' : ''}`}
          >
            <h2 className="side-heading closed">
              <IconCheck size={16} /> Closed
              <span className="count-badge soft">{allClosed.length}</span>
            </h2>
            {!loading && (
              <SideList
                items={allClosed}
                emptyLabel={isSearching ? 'No matches' : 'No closed discussions'}
                expanded={closedExpanded}
              />
            )}
            {!loading && allClosed.length > PREVIEW_COUNT && (
              <button
                type="button"
                className="linkish view-more-btn"
                onClick={() => setClosedExpanded((v) => !v)}
              >
                {closedExpanded ? 'View less' : 'View more'}
              </button>
            )}
          </div>
        </aside>

        <section
          className={`chat-center mobile-panel${mobileTab === 'recent' ? ' mobile-show' : ''}`}
        >
          <button
            type="button"
            className="start-discussion-btn"
            onClick={() => setShowComposer((v) => !v)}
          >
            <IconChat size={18} />
            <span>{isDraftsView ? 'Write a Draft' : 'Start a Discussion'}</span>
            <IconPlus size={18} />
          </button>

          {showComposer && (
            <form onSubmit={onCreate} className="stack composer center-composer">
              <label>
                Topic
                <input
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="Short topic"
                  maxLength={120}
                />
              </label>
              <div className="field">
                <span className="field-label">Discussion</span>
                <RichTextEditor
                  value={body}
                  onChange={setBody}
                  users={users}
                  required={!isDraftsView}
                  rows={4}
                  placeholder={
                    isDraftsView
                      ? 'Write a draft to save for later…'
                      : 'Write the full discussion…'
                  }
                />
              </div>
              {!isDraftsView && (
                <label className="file-label">
                  <span className="file-label-text">
                    <IconPaperclip /> Attachments
                  </span>
                  <input
                    type="file"
                    multiple
                    onChange={(e) => setFiles(e.target.files)}
                  />
                </label>
              )}
              {error && <p className="error">{error}</p>}
              <div className="composer-actions">
                <button
                  type="button"
                  className="btn-secondary btn-with-icon"
                  disabled={busy}
                  onClick={() => {
                    void onSaveDraft();
                  }}
                >
                  <IconDraft size={16} />
                  {busy ? 'Saving…' : draftId ? 'Update Draft' : 'Save Draft'}
                </button>
                <button type="submit" className="btn-with-icon" disabled={busy}>
                  <IconSend size={16} />
                  {busy ? 'Posting…' : 'Create'}
                </button>
              </div>
            </form>
          )}

          <div className="center-recent-head">
            <h2 className="center-recent-title">{centerHeading}</h2>
            <Link to="/home" className="view-all-link">
              {filterView || isDraftsView ? 'Back to Home →' : 'View All →'}
            </Link>
          </div>

          {isDraftsView && (
            <ul className="drafts-list">
              {loading && <p className="muted">Loading…</p>}
              {!loading && drafts.length === 0 && (
                <p className="muted">No drafts yet. Write one above and save it for later.</p>
              )}
              {drafts.map((draft) => (
                <li key={draft.id} className="draft-card">
                  <button type="button" className="draft-card-main" onClick={() => editDraft(draft)}>
                    <span className="recent-icon" aria-hidden="true">
                      <IconDraft size={16} />
                    </span>
                    <span className="recent-body">
                      <strong>{draft.title || 'Untitled draft'}</strong>
                      <span className="muted">
                        Updated {formatWhen(draft.updatedAt || draft.createdAt)}
                      </span>
                      <span className="snippet">{snippetText(draft.body, 100)}</span>
                    </span>
                  </button>
                  <div className="draft-card-actions">
                    <button
                      type="button"
                      className="linkish draft-copy"
                      disabled={busy}
                      onClick={() => {
                        void copyDraft(draft);
                      }}
                    >
                      {copyFlashId === draft.id ? 'Copied!' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      className="linkish draft-delete"
                      disabled={busy}
                      onClick={() => {
                        void removeDraft(draft.id);
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {!isDraftsView && (
            <>
              {loading && <p className="muted">Loading…</p>}
              {!loading && centerList.length === 0 && (
                <p className="muted">
                  {filterView
                    ? 'Nothing here yet.'
                    : isSearching
                      ? 'No matching discussions.'
                      : 'No discussions yet.'}
                </p>
              )}
              <ul className={`center-recent-list${filterView ? ' activity-filter-list' : ''}`}>
                {centerList.map((post) => (
                  <li key={post.id}>
                    <Link to={`/posts/${post.id}`} className="recent-card">
                      <span className="recent-icon" aria-hidden="true">
                        {view === 'saved' ? <IconBookmark size={16} /> : <IconChat size={16} />}
                      </span>
                      <span className="recent-body">
                        <strong>{post.title}</strong>
                        <span className="muted">
                          {post.author.displayName} ·{' '}
                          {(post.status || 'open') === 'closed' ? 'Closed' : 'Open'} ·{' '}
                          {formatWhen(post.updatedAt || post.createdAt)}
                        </span>
                        <span className="snippet">{snippetText(post.body)}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <aside
          ref={mineSectionRef}
          className={`chat-side chat-side-right mobile-panel${mobileTab === 'mine' ? ' mobile-show' : ''}${view === 'mine' ? ' is-focused' : ''}`}
        >
          <h2 className="side-heading mine-heading">
            <span className="mine-heading-icon outline" aria-hidden="true">
              <IconBookmark size={15} />
            </span>
            Mine
            <span className="count-badge soft">{myChats.length}</span>
          </h2>
          {loading && <p className="muted">Loading…</p>}
          {!loading && myChats.length === 0 && (
            <EmptyMine onStart={openComposer} />
          )}
          {myChats.length > 0 && (
            <ul className="side-chat-list mine-chat-list">
              {myChats.map((post) => (
                <li key={post.id}>
                  <Link to={`/posts/${post.id}`} className="side-chat-link mine-chat-link">
                    <span className="side-chat-icon mine" aria-hidden="true">
                      <IconChat size={14} />
                    </span>
                    <span className="side-chat-copy">
                      <span className="side-chat-title">{discussionHeading(post)}</span>
                      <span className="muted side-chat-meta">
                        {(post.status || 'open') === 'closed' ? 'Closed' : 'Open'} ·{' '}
                        {formatWhen(post.updatedAt || post.createdAt)}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}
