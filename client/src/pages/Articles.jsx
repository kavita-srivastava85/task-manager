import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { formatWhen, MentionBody } from '../components';
import { ChatBubblesArt } from '../illustrations';
import RichTextEditor from '../RichTextEditor';
import { plainTextFromHtml } from '../sanitizeHtml';
import UserChip from '../UserChip';

export default function Articles() {
  const { user } = useAuth();
  const [articles, setArticles] = useState([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [users, setUsers] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showComposer, setShowComposer] = useState(false);

  async function load() {
    const [{ articles: next }, { users: directory }] = await Promise.all([
      api.listArticles(),
      api.listUsers(),
    ]);
    setArticles(next);
    setUsers(directory);
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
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
  }, []);

  async function onPublish(e) {
    e.preventDefault();
    setError('');
    if (!title.trim() || !plainTextFromHtml(body)) {
      setError('Title and body are required');
      return;
    }
    setBusy(true);
    try {
      await api.createArticle({ title: title.trim(), body });
      setTitle('');
      setBody('');
      setShowComposer(false);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(id) {
    if (!window.confirm('Delete this article?')) return;
    try {
      await api.deleteArticle(id);
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="page articles-page">
      <section className="home-hero page-hero articles-hero">
        <div className="home-hero-copy">
          <h1 className="page-hero-title">Articles / Blog</h1>
          <p className="muted hero-sub">
            Publish what you learned. Short write-ups earn reward points and help the team.
          </p>
          <button
            type="button"
            className="page-hero-cta"
            onClick={() => setShowComposer((v) => !v)}
          >
            {showComposer ? 'Cancel' : 'Write article'}
          </button>
        </div>
        <div className="home-hero-visual" aria-hidden="true">
          <img
            className="hero-illustration"
            src="/heroes/hero-articles-book.png"
            alt=""
            width={340}
            height={340}
          />
        </div>
      </section>

      {showComposer && (
        <form onSubmit={onPublish} className="stack composer article-composer">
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
            Body
            <RichTextEditor
              value={body}
              onChange={setBody}
              users={users}
              rows={6}
              required
              placeholder="Share a short write-up…"
            />
          </label>
          {error && <p className="error">{error}</p>}
          <button type="submit" disabled={busy}>
            {busy ? 'Publishing…' : 'Publish (+15 pts)'}
          </button>
        </form>
      )}

      {loading && <p className="muted">Loading…</p>}
      {!loading && articles.length === 0 && (
        <div className="mine-empty articles-empty">
          <div className="mine-empty-art" aria-hidden="true">
            <ChatBubblesArt className="mine-bubbles-svg" />
          </div>
          <p className="mine-empty-title">No articles yet</p>
          <p className="muted">Be the first to publish a short blog post.</p>
        </div>
      )}

      <ul className="article-list">
        {articles.map((article) => {
          const canDelete =
            user?.role === 'admin' || Number(user?.id) === Number(article.author.id);
          return (
            <li key={article.id} className="article-card">
              <div className="article-card-head">
                <UserChip user={article.author} />
                <span className="muted">{formatWhen(article.createdAt)}</span>
              </div>
              <h2>{article.title}</h2>
              <MentionBody text={article.body} />
              {canDelete && (
                <button
                  type="button"
                  className="linkish"
                  onClick={() => {
                    void onDelete(article.id);
                  }}
                >
                  Delete
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
