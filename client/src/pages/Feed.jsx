import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { discussionHeading, formatWhen, snippetText } from '../components';
import { IconBookmark, IconChat, IconCheck, IconPaperclip, IconPlus, IconSearch, IconSend } from '../icons';
import { ChatBubblesArt } from '../illustrations';
import RichTextEditor from '../RichTextEditor';
import { plainTextFromHtml } from '../sanitizeHtml';

const PREVIEW_COUNT = 3;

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

export default function Feed() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const view = String(searchParams.get('view') || '').toLowerCase();
  const activityView =
    view === 'replied' || view === 'mentions' || view === 'likes' ? view : '';
  const closedSectionRef = useRef(null);
  const mineSectionRef = useRef(null);
  const [posts, setPosts] = useState([]);
  const [activityPosts, setActivityPosts] = useState([]);
  const [users, setUsers] = useState([]);
  const [topic, setTopic] = useState('');
  const [body, setBody] = useState('');
  const [files, setFiles] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showComposer, setShowComposer] = useState(false);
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

  async function loadActivity(nextView) {
    if (!nextView) {
      setActivityPosts([]);
      return;
    }
    const { posts: next } = await api.listPosts({ view: nextView });
    setActivityPosts(next);
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await load();
        if (!cancelled && activityView) await loadActivity(activityView);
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
    } else if (activityView) {
      setMobileTab('recent');
      loadActivity(activityView).catch((err) => setError(err.message));
    } else {
      setActivityPosts([]);
    }
  }, [view]);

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
  const activityTitle =
    activityView === 'replied'
      ? 'Discussions you replied in'
      : activityView === 'mentions'
        ? 'Mentions'
        : activityView === 'likes'
          ? 'Likes received'
          : '';
  const centerList = activityView ? activityPosts : recentAll;
  const centerHeading = activityView
    ? activityTitle
    : isSearching
      ? 'Search results'
      : 'Recent Discussions';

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
      setTopic('');
      setBody('');
      setFiles(null);
      e.target.reset?.();
      setShowComposer(false);
      await load();
      window.location.assign(`/posts/${post.id}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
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
            <span>Start a Discussion</span>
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
              <label>
                Discussion
                <RichTextEditor
                  value={body}
                  onChange={setBody}
                  users={users}
                  required
                  rows={4}
                  placeholder="Write the full discussion…"
                />
              </label>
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
              {error && <p className="error">{error}</p>}
              <button type="submit" className="btn-with-icon" disabled={busy}>
                <IconSend size={16} />
                {busy ? 'Posting…' : 'Create'}
              </button>
            </form>
          )}

          <div className="center-recent-head">
            <h2 className="center-recent-title">{centerHeading}</h2>
            <Link to="/home" className="view-all-link">
              {activityView ? 'Back to Home →' : 'View All →'}
            </Link>
          </div>
          {loading && <p className="muted">Loading…</p>}
          {!loading && centerList.length === 0 && (
            <p className="muted">
              {activityView
                ? 'Nothing here yet.'
                : isSearching
                  ? 'No matching discussions.'
                  : 'No discussions yet.'}
            </p>
          )}
          <ul className={`center-recent-list${activityView ? ' activity-filter-list' : ''}`}>
            {centerList.map((post) => (
              <li key={post.id}>
                <Link to={`/posts/${post.id}`} className="recent-card">
                  <span className="recent-icon" aria-hidden="true">
                    <IconChat size={16} />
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
