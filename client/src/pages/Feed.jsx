import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, appUrl } from '../api';
import { useAuth } from '../AuthContext';
import { discussionHeading, formatWhen, snippetText } from '../components';
import {
  IconDraft,
  IconPaperclip,
  IconPlus,
  IconSearch,
  IconSend,
} from '../icons';
import RichTextEditor from '../RichTextEditor';
import { plainTextFromHtml } from '../sanitizeHtml';

const PREVIEW_COUNT = 2; // Open + Closed side previews
const RECENT_PREVIEW = 4;
const MINE_PREVIEW = 3;

const DISC_ICON = {
  /** Exact user reference bubble for Home Open + Discussions Recent rows. */
  bubbleTeal: appUrl('/icons/discussion/message-bubble-v2.png'),
  play: appUrl('/icons/discussion/play-yellow.png'),
  bookmark: appUrl('/icons/discussion/bookmark-blue.png'),
  bubblesDecor: appUrl('/icons/discussion/bubbles-decor.png'),
  /**
   * Open/Closed/Mine *row* icons (PR #75): turquoise message-box + yellow bubble.
   * (Home Open / center Recent keep bubbleTeal.)
   */
  rowOpenClosed: appUrl('/icons/discussion/heading-open-closed.png'),
  rowMine: appUrl('/icons/discussion/heading-mine-yellow.png'),
  /** Discussions page section headings only (v3 user screenshots). */
  headingOpen: appUrl('/icons/discussion/heading-open-v3.png'),
  headingClosed: appUrl('/icons/discussion/heading-closed-v3.png'),
  headingMine: appUrl('/icons/discussion/heading-mine-person-v3.png'),
};

/** Colourful 3D clay icons for the Discussions page only. */
function DiscClayIcon({ src, size = 16, className = '' }) {
  return (
    <img
      className={`disc-clay-icon ${className}`.trim()}
      src={src}
      alt=""
      width={size}
      height={size}
      draggable={false}
    />
  );
}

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

function PublishStatusBadge({ status }) {
  const drafted = status === 'drafted';
  return (
    <span
      className={`publish-status-badge ${drafted ? 'is-drafted' : 'is-published'}`}
    >
      {drafted ? 'Drafted' : 'Published'}
    </span>
  );
}

function ChatRow({ post, active }) {
  return (
    <li>
      <Link
        to={`/posts/${post.id}`}
        className={`side-chat-link${active ? ' is-active' : ''}`}
      >
        <span
          className="side-chat-icon tone-mint row-icon-asset row-icon-open-closed"
          aria-hidden="true"
        >
          <DiscClayIcon src={DISC_ICON.rowOpenClosed} size={14} />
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
        <img
          className="mine-bubbles-png"
          src={DISC_ICON.bubblesDecor}
          alt=""
          width={148}
          height={104}
          draggable={false}
        />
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
      return 'My Discussions';
    case 'replied':
      return 'Replied by me';
    case 'new_replies':
    case 'replies':
      return 'Replies received';
    case 'mentions':
      return 'Mentions';
    case 'likes':
      return 'Hearts received';
    default:
      return '';
  }
}

function sortByUpdatedDesc(a, b) {
  const ta = new Date(a.updatedAt || a.createdAt || 0).getTime();
  const tb = new Date(b.updatedAt || b.createdAt || 0).getTime();
  return tb - ta;
}

export default function Feed() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const view = String(searchParams.get('view') || '').toLowerCase();
  const wantCompose = String(searchParams.get('compose') || '') === '1';
  // Legacy ?view=drafts opens My Discussions (drafts live there now)
  const isMineView = view === 'mine' || view === 'drafts';
  const filterView = FILTER_VIEWS.has(view) ? view : isMineView ? 'mine' : '';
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
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showComposer, setShowComposer] = useState(wantCompose);
  const [mobileTab, setMobileTab] = useState(() =>
    isMineView ? 'mine' : view === 'closed' ? 'all' : 'recent',
  );
  const [search, setSearch] = useState('');
  const [searchBusy, setSearchBusy] = useState(false);
  const [openExpanded, setOpenExpanded] = useState(false);
  const [closedExpanded, setClosedExpanded] = useState(() => view === 'closed');
  const [mineExpanded, setMineExpanded] = useState(false);

  async function load(q = '') {
    const query = String(q || '').trim();
    const [{ posts: next }, { users: directory }, { drafts: nextDrafts }] =
      await Promise.all([
        query ? api.listPosts({ q: query, mine: true }) : api.listPosts(),
        api.listUsers(),
        api.listDrafts(),
      ]);
    setPosts(next);
    setUsers(directory);
    setDrafts(nextDrafts);
  }

  async function loadFilter(nextView) {
    if (!nextView) {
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
    if (!isMineView) setNotice('');
    if (view === 'closed') {
      setClosedExpanded(true);
      setMobileTab('all');
    } else if (isMineView) {
      setMobileTab(wantCompose ? 'recent' : 'mine');
      setShowComposer(wantCompose);
      loadFilter('mine').catch((err) => setError(err.message));
      loadDrafts().catch((err) => setError(err.message));
    } else if (wantCompose || filterView) {
      setMobileTab('recent');
      setShowComposer(wantCompose);
      if (filterView) {
        loadFilter(filterView).catch((err) => setError(err.message));
      }
    } else {
      setFilterPosts([]);
    }
  }, [view, wantCompose]);

  useEffect(() => {
    if (loading) return undefined;
    if (view === 'closed' && closedSectionRef.current) {
      closedSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (isMineView && mineSectionRef.current) {
      mineSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [loading, view, posts.length, drafts.length]);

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
  const recentAll = useMemo(() => posts.slice(0, RECENT_PREVIEW), [posts]);
  const isSearching = search.trim().length > 0;

  const mineItems = useMemo(() => {
    const published = myChats.map((post) => ({
      kind: 'published',
      key: `post-${post.id}`,
      updatedAt: post.updatedAt || post.createdAt,
      post,
    }));
    const drafted = drafts.map((draft) => ({
      kind: 'drafted',
      key: `draft-${draft.id}`,
      updatedAt: draft.updatedAt || draft.createdAt,
      draft,
    }));
    return [...published, ...drafted].sort(sortByUpdatedDesc);
  }, [myChats, drafts]);

  const mineFilterItems = useMemo(() => {
    const published = filterPosts.map((post) => ({
      kind: 'published',
      key: `post-${post.id}`,
      updatedAt: post.updatedAt || post.createdAt,
      post,
    }));
    const drafted = drafts.map((draft) => ({
      kind: 'drafted',
      key: `draft-${draft.id}`,
      updatedAt: draft.updatedAt || draft.createdAt,
      draft,
    }));
    return [...published, ...drafted].sort(sortByUpdatedDesc);
  }, [filterPosts, drafts]);

  const centerHeading = isMineView
    ? 'My Discussions'
    : filterView
      ? filterTitle(filterView)
      : isSearching
        ? 'Search results'
        : 'Recent Discussions';
  const centerList = filterView && !isMineView ? filterPosts : recentAll;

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
      setNotice('');
      await load();
      if (isMineView) await loadFilter('mine');
      // Discussions publish immediately (articles alone need approval).
      navigate(`/posts/${post.id}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onSaveDraft(e) {
    e?.preventDefault?.();
    setError('');
    setNotice('');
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
        await api.createDraft(payload);
      }
      // Clear composer — saved drafts are viewed in My Discussions.
      // Copy stays clipboard-only and is never inserted into a reply.
      setDraftId(null);
      setTopic('');
      setBody('');
      setFiles(null);
      setShowComposer(false);
      await loadDrafts();
      setError('');
      setNotice('Draft saved');
      setMobileTab('mine');
      if (!isMineView) {
        navigate('/discussions?view=mine');
      } else {
        await loadFilter('mine');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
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

  function openDraftForEdit(draft) {
    setError('');
    setNotice('');
    setDraftId(draft.id);
    setTopic(draft.title || '');
    setBody(draft.body || '');
    setFiles(null);
    setShowComposer(true);
    setMobileTab('recent');
    if (isMineView) {
      navigate('/discussions?view=mine&compose=1');
    } else {
      navigate('/discussions?compose=1');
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
    setNotice('');
  }

  function renderMineRow(item) {
    if (item.kind === 'drafted') {
      const draft = item.draft;
      return (
        <li key={item.key} className="draft-card mine-discussion-row">
          <button
            type="button"
            className="draft-card-main"
            onClick={() => openDraftForEdit(draft)}
            aria-label={`Edit draft ${draft.title || 'Untitled draft'}`}
          >
            <span
              className="recent-icon tone-yellow row-icon-asset row-icon-mine"
              aria-hidden="true"
            >
              <DiscClayIcon src={DISC_ICON.rowMine} size={16} />
            </span>
            <span className="recent-body">
              <strong className="mine-row-title">
                {draft.title || 'Untitled draft'}
                <PublishStatusBadge status="drafted" />
              </strong>
              <span className="muted">
                Updated {formatWhen(draft.updatedAt || draft.createdAt)}
              </span>
              <span className="snippet">{snippetText(draft.body, 100)}</span>
            </span>
          </button>
          <div className="draft-card-actions">
            <button
              type="button"
              className="linkish draft-edit"
              disabled={busy}
              onClick={() => openDraftForEdit(draft)}
            >
              Edit
            </button>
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
      );
    }

    const post = item.post;
    return (
      <li key={item.key}>
        <Link to={`/posts/${post.id}`} className="recent-card mine-discussion-row">
          <span
            className="recent-icon tone-yellow row-icon-asset row-icon-mine"
            aria-hidden="true"
          >
            <DiscClayIcon src={DISC_ICON.rowMine} size={16} />
          </span>
          <span className="recent-body">
            <strong className="mine-row-title">
              {post.title}
              <PublishStatusBadge status="published" />
            </strong>
            <span className="muted">
              {post.author.displayName} · {formatWhen(post.updatedAt || post.createdAt)}
            </span>
            <span className="snippet">{snippetText(post.body)}</span>
          </span>
        </Link>
      </li>
    );
  }

  return (
    <div className="home-layout">
      <section className="home-hero discussion-hero">
        <div className="home-hero-copy">
          <h1 className="home-hero-title">
            <span className="hero-greeting">Welcome to Discussions</span>
            <span className="hero-name">{user?.displayName}</span>
          </h1>
          <p className="muted hero-sub hero-sub-with-spark">
            <span className="hero-line-spark" aria-hidden="true" />
            Share ideas, ask questions, and discuss what matters with your team.
          </p>
        </div>
        <div className="home-hero-visual" aria-hidden="true">
          <img
            className="hero-illustration discussion-hero-art"
            src={appUrl('/heroes/hero-discussion-desk.png')}
            alt=""
            width={1052}
            height={592}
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

      {notice && !showComposer && (
        <p className="success-banner" role="status">
          {notice}
        </p>
      )}
      {error && !showComposer && <p className="error">{error}</p>}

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
            <span className="side-heading-icon tone-mint heading-icon-asset" aria-hidden="true">
              <DiscClayIcon src={DISC_ICON.headingOpen} size={18} />
            </span>
            Open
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
              <span className="side-heading-icon tone-mint heading-icon-asset" aria-hidden="true">
                <DiscClayIcon src={DISC_ICON.headingClosed} size={18} />
              </span>
              Closed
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
          <div className="discussion-side-art" aria-hidden="true">
            <img
              className="discussion-side-bubbles"
              src={DISC_ICON.bubblesDecor}
              alt=""
              width={168}
              height={118}
              draggable={false}
            />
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
            <span className="start-discussion-icon tone-white" aria-hidden="true">
              <DiscClayIcon src={DISC_ICON.play} size={16} />
            </span>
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
              <div className="field">
                <span className="field-label">Discussion</span>
                <RichTextEditor
                  value={body}
                  onChange={setBody}
                  users={users}
                  required
                  rows={4}
                  placeholder="Write the full discussion…"
                />
              </div>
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
              {notice && <p className="success-banner">{notice}</p>}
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
                  {busy ? 'Publishing…' : 'Publish'}
                </button>
              </div>
            </form>
          )}

          <div className="center-recent-head">
            <h2 className="center-recent-title">{centerHeading}</h2>
            <Link to="/home" className="view-all-link">
              {filterView || isMineView ? 'Back to Home →' : 'View All →'}
            </Link>
          </div>
          {isMineView ? (
            <ul className="center-recent-list activity-filter-list mine-discussions-list">
              {loading && <p className="muted">Loading…</p>}
              {!loading && mineFilterItems.length === 0 && (
                <p className="muted">Nothing here yet. Start a discussion or save a draft.</p>
              )}
              {!loading &&
                mineFilterItems.map((item) => renderMineRow(item))}
            </ul>
          ) : (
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
                {centerList.map((post) => {
                  const isOpenClosedFilter =
                    view === 'open' || view === 'closed';
                  const iconSrc = view === 'saved'
                    ? DISC_ICON.bookmark
                    : isOpenClosedFilter
                      ? DISC_ICON.rowOpenClosed
                      : DISC_ICON.bubbleTeal;
                  const iconClass = view === 'saved'
                    ? 'tone-blue'
                    : isOpenClosedFilter
                      ? 'tone-mint row-icon-asset row-icon-open-closed'
                      : 'tone-mint message-bubble-chip';
                  return (
                    <li key={post.id}>
                      <Link to={`/posts/${post.id}`} className="recent-card">
                        <span className={`recent-icon ${iconClass}`} aria-hidden="true">
                          <DiscClayIcon
                            src={iconSrc}
                            size={view === 'saved' || isOpenClosedFilter ? 16 : 32}
                            className={
                              view === 'saved' || isOpenClosedFilter
                                ? ''
                                : 'message-bubble-icon'
                            }
                          />
                        </span>
                        <span className="recent-body">
                          <strong>{post.title}</strong>
                          <span className="muted">
                            {post.author.displayName} ·{' '}
                            {(post.status || 'open') === 'closed' ? 'Closed' : 'Open'} ·{' '}
                            {formatWhen(post.updatedAt || post.createdAt)}
                          </span>
                          <span className="snippet">{snippetText(post.body)}</span>
                          {post.myReplies?.length > 0 && (
                            <span className="snippet">
                              Your reply: {snippetText(post.myReplies[post.myReplies.length - 1].body)}
                              {post.myReplies.length > 1
                                ? ` · ${post.myReplies.length} replies`
                                : ''}
                            </span>
                          )}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>

        <aside
          ref={mineSectionRef}
          className={`chat-side chat-side-right mobile-panel${mobileTab === 'mine' ? ' mobile-show' : ''}${isMineView ? ' is-focused' : ''}`}
        >
          <h2 className="side-heading mine-heading">
            <span className="mine-heading-icon heading-icon-asset" aria-hidden="true">
              <DiscClayIcon src={DISC_ICON.headingMine} size={18} />
            </span>
            Mine
            <span className="count-badge soft">{mineItems.length}</span>
          </h2>
          {loading && <p className="muted">Loading…</p>}
          {!loading && mineItems.length === 0 && (
            <EmptyMine onStart={openComposer} />
          )}
          {mineItems.length > 0 && (
            <>
              <ul className={`side-chat-list mine-chat-list${mineExpanded ? ' expanded' : ''}`}>
                {(mineExpanded ? mineItems : mineItems.slice(0, MINE_PREVIEW)).map(
                  (item) => {
                  if (item.kind === 'drafted') {
                    const draft = item.draft;
                    return (
                      <li key={item.key}>
                        <button
                          type="button"
                          className="side-chat-link mine-chat-link mine-draft-side"
                          onClick={() => openDraftForEdit(draft)}
                          aria-label={`Edit draft ${draft.title || 'Untitled draft'}`}
                        >
                          <span
                            className="side-chat-icon mine tone-yellow row-icon-asset row-icon-mine"
                            aria-hidden="true"
                          >
                            <DiscClayIcon src={DISC_ICON.rowMine} size={14} />
                          </span>
                          <span className="side-chat-copy">
                            <span className="side-chat-title mine-row-title">
                              {draft.title || 'Untitled draft'}
                              <PublishStatusBadge status="drafted" />
                            </span>
                            <span className="muted side-chat-meta">
                              {formatWhen(draft.updatedAt || draft.createdAt)}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  }
                  const post = item.post;
                  return (
                    <li key={item.key}>
                      <Link to={`/posts/${post.id}`} className="side-chat-link mine-chat-link">
                        <span
                          className="side-chat-icon mine tone-yellow row-icon-asset row-icon-mine"
                          aria-hidden="true"
                        >
                          <DiscClayIcon src={DISC_ICON.rowMine} size={14} />
                        </span>
                        <span className="side-chat-copy">
                          <span className="side-chat-title mine-row-title">
                            {discussionHeading(post)}
                            <PublishStatusBadge status="published" />
                          </span>
                          <span className="muted side-chat-meta">
                            {formatWhen(post.updatedAt || post.createdAt)}
                          </span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
              {mineItems.length > MINE_PREVIEW && (
                <button
                  type="button"
                  className="linkish view-more-btn"
                  onClick={() => setMineExpanded((v) => !v)}
                >
                  {mineExpanded ? 'View less' : 'View more'}
                </button>
              )}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
