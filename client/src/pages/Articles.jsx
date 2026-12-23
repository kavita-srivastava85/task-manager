import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, appUrl, getToken } from '../api';
import { useAuth } from '../AuthContext';
import { snippetText } from '../components';
import {
  IconArrowRight,
  IconBookmark,
  IconBookmarkFilled,
  IconBriefcase,
  IconBulb,
  IconCalendar,
  IconEdit,
  IconEye,
  IconFlame,
  IconGradCap,
  IconHeart,
  IconLaptop,
  IconMore,
  IconPaperclip,
  IconPlus,
  IconRising,
  IconSpark,
} from '../icons';
import RichTextEditor from '../RichTextEditor';
import { AppMessage, useConfirm } from '../MessageDialog';
import { plainTextFromHtml } from '../sanitizeHtml';
import UserChip from '../UserChip';

const TRENDING = [
  { id: 'liked', label: 'Most Liked', icon: IconHeart, sort: 'liked' },
  { id: 'read', label: 'Most Read', icon: IconEye, sort: 'read' },
  { id: 'rising', label: 'Rising Topics', icon: IconRising, sort: 'rising' },
  { id: 'saved', label: 'Saved Articles', icon: IconBookmarkFilled, sort: 'saved' },
];

const CATEGORY_META = [
  { id: 'All Articles', label: 'All Articles', icon: null, tone: null },
  { id: 'Technology', label: 'Technology', icon: IconLaptop, tone: 'tone-tech' },
  { id: 'Lifestyle', label: 'Lifestyle', icon: IconHeart, tone: 'tone-life' },
  { id: 'Learning', label: 'Learning', icon: IconGradCap, tone: 'tone-learn' },
  { id: 'Career', label: 'Career', icon: IconBriefcase, tone: 'tone-career' },
  { id: 'Innovation', label: 'Innovation', icon: IconBulb, tone: 'tone-innov' },
  { id: 'Other', label: 'Other', icon: IconSpark, tone: 'tone-other' },
];

const DEFAULT_COVERS = [
  '/covers/cover-1.png',
  '/covers/cover-2.png',
  '/covers/cover-3.png',
  '/covers/cover-4.png',
  '/covers/cover-5.png',
];

/** Stored cover paths stay `/covers/cover-N.png`; display URLs include the App Zone base. */
export function coverSrc(path) {
  return appUrl(path || DEFAULT_COVERS[0]);
}

function formatArticleDate(iso) {
  if (!iso) return '';
  const d = new Date(iso.endsWith('Z') ? iso : `${iso}Z`);
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatCount(n) {
  const value = Number(n) || 0;
  if (value >= 1000) {
    const k = value / 1000;
    return `${k >= 10 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')}K`;
  }
  return String(value);
}

export default function Articles() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const fileRef = useRef(null);
  const menuRef = useRef(null);
  const confirm = useConfirm();

  const initialTab =
    searchParams.get('view') === 'saved' || searchParams.get('sort') === 'saved'
      ? 'saved'
      : 'liked';
  const [articles, setArticles] = useState([]);
  const [covers, setCovers] = useState(DEFAULT_COVERS);
  const [users, setUsers] = useState([]);
  const [trending, setTrending] = useState(initialTab);
  const [category, setCategory] = useState('All Articles');
  const [showComposer, setShowComposer] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [articleCategory, setArticleCategory] = useState('Technology');
  const [coverImage, setCoverImage] = useState(DEFAULT_COVERS[0]);
  const [files, setFiles] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [openMenuId, setOpenMenuId] = useState(null);
  const [menuOpensUp, setMenuOpensUp] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [notice, setNotice] = useState('');
  const isAdmin = user?.role === 'admin';

  const sort = useMemo(
    () => TRENDING.find((t) => t.id === trending)?.sort || 'liked',
    [trending],
  );
  const savedView = sort === 'saved';

  async function load() {
    const params = savedView
      ? { sort: 'saved', saved: true }
      : { sort };
    if (!savedView && category && category !== 'All Articles') {
      params.category = category;
    }
    const [{ articles: next, covers: nextCovers }, { users: directory }] =
      await Promise.all([api.listArticles(params), api.listUsers()]);
    setArticles(next);
    if (nextCovers?.length) {
      setCovers(nextCovers);
      setCoverImage((prev) =>
        nextCovers.includes(prev) ? prev : nextCovers[0],
      );
    }
    setUsers(directory);
  }

  useEffect(() => {
    const wantsSaved =
      searchParams.get('view') === 'saved' ||
      searchParams.get('sort') === 'saved';
    if (wantsSaved) {
      setTrending('saved');
      return;
    }
    setTrending((current) => (current === 'saved' ? 'liked' : current));
  }, [searchParams]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        await load();
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sort, category]);

  useEffect(() => {
    function onDocClick(e) {
      if (!menuRef.current?.contains(e.target)) setOpenMenuId(null);
    }
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, []);

  useLayoutEffect(() => {
    if (openMenuId == null) {
      setMenuOpensUp(false);
      return undefined;
    }
    const wrap = menuRef.current;
    const menu = wrap?.querySelector('.article-menu');
    if (!wrap || !menu) return undefined;

    function placeMenu() {
      const wrapRect = wrap.getBoundingClientRect();
      const menuHeight = menu.offsetHeight;
      const gap = 8;
      let floor = window.innerHeight - gap;
      const thought = document.querySelector('.thought-widget');
      if (thought) {
        const thoughtRect = thought.getBoundingClientRect();
        const menuRect = menu.getBoundingClientRect();
        const overlapsX =
          menuRect.right > thoughtRect.left && menuRect.left < thoughtRect.right;
        if (overlapsX) floor = Math.min(floor, thoughtRect.top - gap);
      }
      const spaceBelow = floor - wrapRect.bottom;
      const spaceAbove = wrapRect.top - gap;
      setMenuOpensUp(spaceBelow < menuHeight && spaceAbove > spaceBelow);
    }

    placeMenu();
    window.addEventListener('resize', placeMenu);
    window.addEventListener('scroll', placeMenu, true);
    return () => {
      window.removeEventListener('resize', placeMenu);
      window.removeEventListener('scroll', placeMenu, true);
    };
  }, [openMenuId]);

  function resetComposer() {
    setTitle('');
    setBody('');
    setArticleCategory('Technology');
    setCoverImage(covers[0] || DEFAULT_COVERS[0]);
    setFiles(null);
    setEditingId(null);
    if (fileRef.current) fileRef.current.value = '';
  }

  function startEdit(article) {
    if (Number(user?.id) !== Number(article.author?.id)) return;
    setEditingId(article.id);
    setShowComposer(true);
    setTitle(article.title || '');
    setBody(article.body || '');
    setArticleCategory(article.category || 'Technology');
    setCoverImage(article.coverImage || covers[0] || DEFAULT_COVERS[0]);
    setFiles(null);
    if (fileRef.current) fileRef.current.value = '';
    setOpenMenuId(null);
    setError('');
    setNotice('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function onPublish(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!title.trim() || !plainTextFromHtml(body)) {
      setError('Title and body are required');
      return;
    }
    if (!articleCategory) {
      setError('Please select a category');
      return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('title', title.trim());
      fd.append('body', body);
      fd.append('category', articleCategory);
      fd.append('coverImage', coverImage);
      if (files) {
        for (const f of files) fd.append('files', f);
      }
      if (editingId) {
        await api.updateArticle(editingId, fd);
        setNotice('Article updated.');
      } else {
        const { article } = await api.createArticle(fd);
        if (article?.approvalStatus === 'pending') {
          setNotice(
            'Article submitted for admin approval. It will appear here after it is approved.',
          );
        } else {
          setNotice('Article published.');
        }
      }
      resetComposer();
      setShowComposer(false);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(id) {
    if (!(await confirm('Delete this article?'))) return;
    try {
      await api.deleteArticle(id);
      setOpenMenuId(null);
      if (Number(editingId) === Number(id)) {
        resetComposer();
        setShowComposer(false);
      }
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function onBookmark(article) {
    try {
      const { article: next } = await api.bookmarkArticle(article.id);
      if (savedView && !next.bookmarked) {
        setArticles((list) => list.filter((a) => a.id !== next.id));
      } else {
        setArticles((list) =>
          list.map((a) => (a.id === next.id ? { ...a, ...next } : a)),
        );
      }
    } catch (err) {
      setError(err.message);
    }
  }

  async function downloadArticle(article) {
    try {
      const res = await fetch(api.downloadArticleUrl(article.id), {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) throw new Error('Download failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${article.title.slice(0, 60)}.txt`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="page articles-page">
      {savedView && (
        <div className="article-detail-nav">
          <Link to="/articles" className="article-back-link">
            Back to articles
          </Link>
        </div>
      )}

      <section className="home-hero page-hero articles-hero">
        <div className="home-hero-copy">
          <h1 className="home-hero-title articles-hero-title">
            <span className="hero-greeting">Article / Blog</span>
            <span className="articles-hero-headline">
              Share Knowledge, Inspire Others
            </span>
          </h1>
          <p className="muted hero-sub">
            Read, learn and contribute to our growing knowledge base.
          </p>
        </div>
        <div className="home-hero-visual" aria-hidden="true">
          <img
            className="hero-illustration articles-hero-art"
            src={appUrl('/heroes/hero-articles-book.png')}
            alt=""
            width={1108}
            height={481}
          />
        </div>
      </section>

      <div className="articles-trending" role="tablist" aria-label="Trending and saved">
        <span className="articles-trending-label">
          <IconFlame size={16} /> Trending Topics:
        </span>
        <div className="articles-trending-tabs">
          {TRENDING.map((tab, index) => {
            const Icon = tab.icon;
            const active = trending === tab.id;
            return (
              <span key={tab.id} className="articles-trending-item">
                {index > 0 && <span className="articles-trending-divider" />}
                <button
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`articles-trend-btn${active ? ' active' : ''}${
                    tab.id === 'saved' ? ' is-saved-tab' : ''
                  }`}
                  onClick={() => {
                    setTrending(tab.id);
                    if (tab.id === 'saved') {
                      setSearchParams({ view: 'saved' });
                    } else {
                      setSearchParams({});
                    }
                  }}
                >
                  <Icon size={15} /> {tab.label}
                </button>
              </span>
            );
          })}
        </div>
      </div>

      {!savedView && (
        <div className="articles-toolbar">
          <div className="articles-categories" role="tablist" aria-label="Categories">
            {CATEGORY_META.map((cat) => {
              const Icon = cat.icon;
              const active = category === cat.id;
              const tone = cat.tone ? ` ${cat.tone}` : '';
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`articles-cat-chip${tone}${active ? ' active' : ''}`}
                  onClick={() => setCategory(cat.id)}
                >
                  {Icon ? (
                    <span className="cat-icon" aria-hidden="true">
                      <Icon size={13} />
                    </span>
                  ) : null}
                  {cat.label}
                </button>
              );
            })}
          </div>
          <div className="articles-toolbar-actions">
            <button
              type="button"
              className="articles-write-btn"
              onClick={() => {
                if (showComposer) {
                  resetComposer();
                  setShowComposer(false);
                } else {
                  setShowComposer(true);
                }
              }}
            >
              {showComposer ? (
                'Cancel'
              ) : (
                <>
                  <IconPlus size={15} /> Write Article
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {savedView && (
        <div className="articles-saved-banner">
          <IconBookmarkFilled size={16} />
          <span>Your saved articles — open any bookmark to read again.</span>
        </div>
      )}

      <AppMessage message={notice} tone="success" onDismiss={() => setNotice('')} />
      <AppMessage message={error} tone="error" onDismiss={() => setError('')} />

      {showComposer && (
        <form onSubmit={onPublish} className="stack composer article-composer">
          <h2 className="article-composer-heading">
            {editingId ? 'Edit article' : 'Write article'}
          </h2>
          <label>
            Title
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={160}
              placeholder="What did you learn?"
              required
            />
          </label>
          <label>
            Category
            <select
              value={articleCategory}
              onChange={(e) => setArticleCategory(e.target.value)}
              required
            >
              {CATEGORY_META.filter((c) => c.id !== 'All Articles').map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="cover-picker">
            <legend>Cover image</legend>
            <div className="cover-picker-grid">
              {covers.map((src) => (
                <button
                  key={src}
                  type="button"
                  className={`cover-option${coverImage === src ? ' selected' : ''}`}
                  onClick={() => setCoverImage(src)}
                  aria-pressed={coverImage === src}
                >
                  <img src={coverSrc(src)} alt="" />
                </button>
              ))}
            </div>
          </fieldset>
          <div className="field">
            <span className="field-label">Body</span>
            <RichTextEditor
              value={body}
              onChange={setBody}
              users={users}
              rows={6}
              required
              placeholder="Share a short write-up…"
            />
          </div>
          <div className="articles-file-label">
            <span className="articles-file-row">Attachments</span>
            <div className="articles-file-input-wrap">
              <button
                type="button"
                className="articles-attach-btn"
                onClick={() => fileRef.current?.click()}
              >
                <IconPaperclip size={15} /> Attach File
              </button>
              <span className="muted">
                {files?.length
                  ? `${files.length} file${files.length === 1 ? '' : 's'} selected`
                  : 'No file chosen'}
              </span>
              <input
                ref={fileRef}
                type="file"
                multiple
                onChange={(e) => setFiles(e.target.files)}
              />
            </div>
          </div>
          <div className="article-composer-actions">
            <button type="submit" disabled={busy}>
              {busy
                ? editingId
                  ? 'Saving…'
                  : isAdmin
                    ? 'Publishing…'
                    : 'Submitting…'
                : editingId
                  ? 'Save changes'
                  : isAdmin
                    ? 'Publish (+15 pts)'
                    : 'Submit for approval'}
            </button>
            {!isAdmin && !editingId && (
              <p className="muted article-approval-hint">
                New articles go to admin for approval before they are published.
              </p>
            )}
          </div>
        </form>
      )}

      {loading && <p className="muted">Loading…</p>}
      {!loading && articles.length === 0 && !showComposer && (
        <div className="mine-empty articles-empty">
          <p className="mine-empty-title">
            {savedView ? 'No saved articles yet' : 'No articles yet'}
          </p>
          <p className="muted mine-empty-sub">
            {savedView
              ? 'Tap the bookmark icon on any article to save it here.'
              : 'Share what you learned — submit an article for the team.'}
          </p>
          {!savedView && (
            <button
              type="button"
              className="mine-empty-cta"
              onClick={() => setShowComposer(true)}
            >
              <IconPlus size={15} /> Write Article
            </button>
          )}
        </div>
      )}

      <ul className="article-feed">
        {articles.map((article) => {
          const isAuthor = Number(user?.id) === Number(article.author.id);
          const canManage = user?.role === 'admin' || isAuthor;
          return (
            <li
              key={article.id}
              className={`article-feed-card${openMenuId === article.id ? ' is-menu-open' : ''}`}
            >
              <div className="article-cover-wrap">
                <img
                  className="article-cover"
                  src={coverSrc(article.coverImage)}
                  alt=""
                />
              </div>
              <div className="article-feed-body">
                <span className="article-cat-tag">{article.category}</span>
                <h2 className="article-feed-title">{article.title}</h2>
                <p className="article-excerpt muted">
                  {snippetText(article.body, 140)}
                </p>
                <div className="article-meta-row">
                  <UserChip user={article.author} />
                  <span className="article-meta-item">
                    <IconCalendar size={14} />
                    {formatArticleDate(article.createdAt)}
                  </span>
                  <span className="article-meta-item">
                    <IconEye size={14} />
                    {formatCount(article.views)} views
                  </span>
                  <span className="article-meta-item">
                    <IconHeart size={14} />
                    {formatCount(article.likes)} likes
                  </span>
                </div>
              </div>
              <div className="article-feed-actions">
                <Link
                  to={`/articles/${article.id}`}
                  className="article-read-more"
                >
                  Read More <IconArrowRight size={14} />
                </Link>
                <button
                  type="button"
                  className={`article-icon-btn${article.bookmarked ? ' active' : ''}`}
                  aria-label={article.bookmarked ? 'Remove bookmark' : 'Save article'}
                  onClick={() => {
                    void onBookmark(article);
                  }}
                >
                  {article.bookmarked ? (
                    <IconBookmarkFilled size={16} />
                  ) : (
                    <IconBookmark size={16} />
                  )}
                </button>
                <div
                  className="article-menu-wrap"
                  ref={openMenuId === article.id ? menuRef : null}
                >
                  <button
                    type="button"
                    className="article-icon-btn"
                    aria-label="Article menu"
                    aria-expanded={openMenuId === article.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenMenuId((id) =>
                        id === article.id ? null : article.id,
                      );
                    }}
                  >
                    <IconMore size={16} />
                  </button>
                  {openMenuId === article.id && (
                    <div
                      className={`article-menu${menuOpensUp ? ' opens-up' : ''}`}
                      role="menu"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenMenuId(null);
                          navigate(`/articles/${article.id}`);
                        }}
                      >
                        Open
                      </button>
                      {isAuthor && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => startEdit(article)}
                        >
                          <IconEdit size={14} /> Edit
                        </button>
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenMenuId(null);
                          void downloadArticle(article);
                        }}
                      >
                        Download
                      </button>
                      {canManage && (
                        <button
                          type="button"
                          role="menuitem"
                          className="danger"
                          onClick={() => {
                            void onDelete(article.id);
                          }}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export { formatArticleDate, formatCount, DEFAULT_COVERS };
