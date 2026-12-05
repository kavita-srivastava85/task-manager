import { useEffect, useState } from 'react';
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
  IconEye,
  IconHeart,
  IconHeartFilled,
} from '../icons';
import UserChip from '../UserChip';
import { DEFAULT_COVERS, formatArticleDate, formatCount } from './Articles';

export default function ArticleDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [article, setArticle] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const { article: next } = await api.getArticle(id);
        if (!cancelled) setArticle(next);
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
    if (!window.confirm('Delete this article?')) return;
    try {
      await api.deleteArticle(article.id);
      navigate('/articles');
    } catch (err) {
      setError(err.message);
    }
  }

  if (loading) return <p className="muted">Loading article…</p>;
  if (error && !article) return <p className="error">{error}</p>;
  if (!article) return null;

  const canManage =
    user?.role === 'admin' || Number(user?.id) === Number(article.author.id);

  return (
    <div className="page article-detail-page">
      <div className="article-detail-nav">
        <Link to="/articles" className="article-back-link">
          ← Back to Articles
        </Link>
      </div>

      <article className="article-detail-card">
        <div className="article-detail-hero">
          <img
            className="article-detail-cover"
            src={article.coverImage || DEFAULT_COVERS[0]}
            alt=""
          />
          <div className="article-detail-hero-copy">
            <span className="article-cat-tag">{article.category}</span>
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

        <div className="article-detail-actions">
          <button
            type="button"
            className={`article-action-btn${article.liked ? ' active' : ''}`}
            disabled={busy}
            onClick={() => {
              void onLike();
            }}
          >
            {article.liked ? <IconHeartFilled size={16} /> : <IconHeart size={16} />}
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
          {canManage && (
            <button type="button" className="linkish" onClick={() => void onDelete()}>
              Delete
            </button>
          )}
        </div>

        {error && <p className="error">{error}</p>}

        <div className="article-detail-body">
          <MentionBody text={article.body} />
        </div>

        <AttachmentList attachments={article.attachments} />

        <div className="article-detail-footer">
          <Link to="/articles" className="article-read-more">
            More articles <IconArrowRight size={14} />
          </Link>
        </div>
      </article>
    </div>
  );
}
