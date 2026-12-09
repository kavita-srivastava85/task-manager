import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { formatWhen, snippetText } from '../components';
import { IconBook, IconChat, IconCheck, IconShield } from '../icons';
import UserChip from '../UserChip';

export default function Approvals() {
  const { user } = useAuth();
  const [posts, setPosts] = useState([]);
  const [articles, setArticles] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState('');
  const isAdmin = user?.role === 'admin';

  async function load() {
    const data = await api.listApprovals();
    setPosts(data.posts || []);
    setArticles(data.articles || []);
  }

  useEffect(() => {
    if (!isAdmin) return undefined;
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
  }, [isAdmin]);

  if (!isAdmin) return <Navigate to="/home" replace />;

  async function decidePost(id, decision) {
    setBusyKey(`post-${id}`);
    setError('');
    try {
      await api.decidePostApproval(id, decision);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyKey('');
    }
  }

  async function decideArticle(id, decision) {
    setBusyKey(`article-${id}`);
    setError('');
    try {
      await api.decideArticleApproval(id, decision);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyKey('');
    }
  }

  const empty = !loading && posts.length === 0 && articles.length === 0;

  return (
    <div className="page approvals-page">
      <section className="approvals-header">
        <div>
          <p className="approvals-kicker">
            <IconShield size={14} /> Admin review
          </p>
          <h1>Approvals</h1>
          <p className="muted">
            New discussion posts and articles wait here until you approve them for
            publishing.
          </p>
        </div>
        <Link to="/admin/employees" className="linkish">
          Manage employees →
        </Link>
      </section>

      {error && <p className="error">{error}</p>}
      {loading && <p className="muted">Loading pending items…</p>}
      {empty && (
        <div className="mine-empty">
          <p className="mine-empty-title">Nothing pending</p>
          <p className="muted mine-empty-sub">
            When someone submits a discussion or article, it will show up here for
            approval.
          </p>
        </div>
      )}

      {posts.length > 0 && (
        <section className="approvals-section">
          <h2>
            <IconChat size={18} /> Discussion posts
            <span className="approvals-count">{posts.length}</span>
          </h2>
          <ul className="approvals-list">
            {posts.map((post) => {
              const key = `post-${post.id}`;
              return (
                <li key={post.id} className="approvals-card">
                  <div className="approvals-card-main">
                    <UserChip user={post.author} />
                    <h3>{post.title}</h3>
                    <p className="muted">{snippetText(post.body, 160)}</p>
                    <p className="muted approvals-meta">
                      Submitted {formatWhen(post.createdAt)}
                    </p>
                  </div>
                  <div className="approvals-card-actions">
                    <Link to={`/posts/${post.id}`} className="linkish">
                      Preview
                    </Link>
                    <button
                      type="button"
                      className="approvals-approve-btn"
                      disabled={busyKey === key}
                      onClick={() => void decidePost(post.id, 'approved')}
                    >
                      <IconCheck size={14} /> Approve
                    </button>
                    <button
                      type="button"
                      className="approvals-reject-btn"
                      disabled={busyKey === key}
                      onClick={() => void decidePost(post.id, 'rejected')}
                    >
                      Reject
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {articles.length > 0 && (
        <section className="approvals-section">
          <h2>
            <IconBook size={18} /> Articles
            <span className="approvals-count">{articles.length}</span>
          </h2>
          <ul className="approvals-list">
            {articles.map((article) => {
              const key = `article-${article.id}`;
              return (
                <li key={article.id} className="approvals-card">
                  <div className="approvals-card-main">
                    <span className="article-cat-tag">{article.category}</span>
                    <UserChip user={article.author} />
                    <h3>{article.title}</h3>
                    <p className="muted">{snippetText(article.body, 160)}</p>
                    <p className="muted approvals-meta">
                      Submitted {formatWhen(article.createdAt)}
                    </p>
                  </div>
                  <div className="approvals-card-actions">
                    <Link to={`/articles/${article.id}`} className="linkish">
                      Preview
                    </Link>
                    <button
                      type="button"
                      className="approvals-approve-btn"
                      disabled={busyKey === key}
                      onClick={() => void decideArticle(article.id, 'approved')}
                    >
                      <IconCheck size={14} /> Approve
                    </button>
                    <button
                      type="button"
                      className="approvals-reject-btn"
                      disabled={busyKey === key}
                      onClick={() => void decideArticle(article.id, 'rejected')}
                    >
                      Reject
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
