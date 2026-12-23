import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, getToken } from '../api';
import { useAuth } from '../AuthContext';
import { AttachmentList, MentionBody } from '../components';
import {
  IconArrowRight,
  IconBookmark,
  IconBookmarkFilled,
  IconCalendar,
  IconDownload,
  IconEdit,
  IconEye,
  IconHeart,
  IconHeartFilled,
  IconMore,
} from '../icons';
import RichTextEditor from '../RichTextEditor';
import { AppMessage, useConfirm } from '../MessageDialog';
import { plainTextFromHtml } from '../sanitizeHtml';
import UserChip from '../UserChip';
import { DEFAULT_COVERS, coverSrc, formatArticleDate, formatCount } from './Articles';

const CATEGORY_OPTIONS = [
  'Technology',
  'Lifestyle',
  'Learning',
  'Career',
  'Innovation',
  'Other',
];

export default function ArticleDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const menuRef = useRef(null);
  const [article, setArticle] = useState(null);
  const [users, setUsers] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState('Technology');
  const [coverImage, setCoverImage] = useState(DEFAULT_COVERS[0]);
  const [covers, setCovers] = useState(DEFAULT_COVERS);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const [{ article: next }, { users: directory }, meta] = await Promise.all([
          api.getArticle(id),
          api.listUsers(),
          api.listArticles({ sort: 'liked' }).catch(() => ({ covers: DEFAULT_COVERS })),
        ]);
        if (cancelled) return;
        setArticle(next);
        setUsers(directory);
        if (meta?.covers?.length) setCovers(meta.covers);
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    function onDocClick(e) {
      if (!menuRef.current?.contains(e.target)) setMenuOpen(false);
    }
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, []);

  function beginEdit() {
    if (!article) return;
    setTitle(article.title || '');
    setBody(article.body || '');
    setCategory(article.category || 'Technology');
    setCoverImage(article.coverImage || covers[0] || DEFAULT_COVERS[0]);
    setEditing(true);
    setMenuOpen(false);
    setError('');
  }

  async function onSaveEdit(e) {
    e.preventDefault();
    if (!article || busy) return;
    if (!title.trim() || !plainTextFromHtml(body)) {
      setError('Title and body are required');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('title', title.trim());
      fd.append('body', body);
      fd.append('category', category);
      fd.append('coverImage', coverImage);
      const { article: next } = await api.updateArticle(article.id, fd);
      setArticle(next);
      setEditing(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onLike() {
    if (!article || busy) return;
    setBusy(true);
    try {
      const { article: next } = await api.likeArticle(article.id);
      setArticle(next);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onBookmark() {
    if (!article || busy) return;
    setBusy(true);
    try {
      const { article: next } = await api.bookmarkArticle(article.id);
      setArticle(next);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onDownload() {
    if (!article) return;
    setMenuOpen(false);
    try {
      const res = await fetch(api.downloadArticleUrl(article.id), {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) throw new Error('Download failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(url), 120_000);
    } catch (err) {
      setError(err.message);
    }
  }

  async function onDelete() {
    if (!article) return;
    if (!(await confirm('Delete this article?'))) return;
    setMenuOpen(false);
    try {
      await api.deleteArticle(article.id);
      navigate('/articles');
    } catch (err) {
      setError(err.message);
    }
  }

  if (loading) return <p className="muted">Loading article…</p>;
  if (error && !article) {
    return (
      <>
        <AppMessage message={error} tone="error" onDismiss={() => setError('')} />
        <p className="muted">{error}</p>
      </>
    );
  }
  if (!article) return null;

  const canManage =
    user?.role === 'admin' || Number(user?.id) === Number(article.author.id);
  const isAuthor = Number(user?.id) === Number(article.author.id);
  const pending = article.approvalStatus === 'pending';
  const rejected = article.approvalStatus === 'rejected';
  const published = !pending && !rejected;

  return (
    <div className="page article-detail-page">
      <div className="article-detail-nav">
        <Link to="/articles" className="article-back-link">
          ← Back to Articles
        </Link>
      </div>

      {(pending || rejected) && (
        <p className={`approval-status-banner ${pending ? 'is-pending' : 'is-rejected'}`}>
          {pending
            ? 'This article is awaiting admin approval and is not public yet.'
            : 'This article was rejected by an admin and is not published.'}
        </p>
      )}

      <article className="article-detail-card">
        <div className="article-detail-hero">
          <img
            className="article-detail-cover"
            src={coverSrc(article.coverImage)}
            alt=""
          />
          <div className="article-detail-hero-copy">
            <div className="article-detail-title-row">
              <span className="article-cat-tag">{article.category}</span>
              {canManage && (
                <div className="article-menu-wrap" ref={menuRef}>
                  <button
                    type="button"
                    className="article-icon-btn"
                    aria-label="Article menu"
                    aria-expanded={menuOpen}
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuOpen((v) => !v);
                    }}
                  >
                    <IconMore size={18} />
                  </button>
                  {menuOpen && (
                    <div className="article-menu" role="menu">
                      {(isAuthor || user?.role === 'admin') && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={beginEdit}
                        >
                          <IconEdit size={14} /> Edit
                        </button>
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          void onDownload();
                        }}
                      >
                        <IconDownload size={14} /> Download
                      </button>
                      {canManage && (
                        <button
                          type="button"
                          role="menuitem"
                          className="danger"
                          onClick={() => {
                            void onDelete();
                          }}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
            <h1>{article.title}</h1>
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
        </div>

        {editing ? (
          <form onSubmit={onSaveEdit} className="stack composer article-composer">
            <h2 className="article-composer-heading">Edit article</h2>
            <label>
              Title
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={160}
                required
              />
            </label>
            <label>
              Category
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                required
              >
                {CATEGORY_OPTIONS.map((c) => (
                  <option key={c} value={c}>
                    {c}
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
                rows={8}
                required
              />
            </div>
            <AppMessage message={error} tone="error" onDismiss={() => setError('')} />
            <div className="article-composer-actions row">
              <button type="submit" disabled={busy}>
                {busy ? 'Saving…' : 'Save changes'}
              </button>
              <button
                type="button"
                className="linkish"
                disabled={busy}
                onClick={() => {
                  setEditing(false);
                  setError('');
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <>
            {published && (
              <div className="article-detail-actions">
                <button
                  type="button"
                  className={`article-action-btn${article.liked ? ' active' : ''}`}
                  disabled={busy}
                  onClick={() => {
                    void onLike();
                  }}
                >
                  {article.liked ? (
                    <IconHeartFilled size={16} />
                  ) : (
                    <IconHeart size={16} />
                  )}
                  {article.liked ? 'Liked' : 'Like'}
                </button>
                <button
                  type="button"
                  className={`article-action-btn${article.bookmarked ? ' active' : ''}`}
                  disabled={busy}
                  onClick={() => {
                    void onBookmark();
                  }}
                >
                  {article.bookmarked ? (
                    <IconBookmarkFilled size={16} />
                  ) : (
                    <IconBookmark size={16} />
                  )}
                  {article.bookmarked ? 'Saved' : 'Save'}
                </button>
                <button
                  type="button"
                  className="article-action-btn"
                  onClick={() => {
                    void onDownload();
                  }}
                >
                  <IconDownload size={16} /> Download
                </button>
              </div>
            )}

            <AppMessage message={error} tone="error" onDismiss={() => setError('')} />

            <div className="article-detail-body">
              <MentionBody text={article.body} />
            </div>

            <AttachmentList attachments={article.attachments} />
          </>
        )}

        <div className="article-detail-footer">
          <Link to="/articles" className="article-read-more">
            More articles <IconArrowRight size={14} />
          </Link>
          <Link to="/articles?view=saved" className="article-read-more muted-link">
            Saved Articles <IconBookmarkFilled size={14} />
          </Link>
        </div>
      </article>
    </div>
  );
}
