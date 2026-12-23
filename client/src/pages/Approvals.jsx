import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { formatWhen, snippetText } from '../components';
import { IconBook, IconCheck, IconShield } from '../icons';
import UserChip from '../UserChip';
import { AppMessage } from '../MessageDialog';

export default function Approvals() {
  const { user } = useAuth();
  const [articles, setArticles] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState('');
  const isAdmin = user?.role === 'admin';

  async function load() {
    const data = await api.listApprovals();
    setArticles(data.articles || []);
    window.dispatchEvent(new Event('approvals-changed'));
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

  const empty = !loading && articles.length === 0;

  return (
    <div className="page approvals-page">
      <section className="approvals-header">
        <div>
          <p className="approvals-kicker">
            <IconShield size={14} /> Admin review
          </p>
          <h1>Approvals</h1>
          <p className="muted">
            New articles wait here until you approve them for publishing.
            Discussions publish immediately and do not need approval.
          </p>
        </div>
        <Link to="/admin/employees" className="linkish">
          Manage employees →
        </Link>
      </section>

      <AppMessage message={error} tone="error" onDismiss={() => setError('')} />
      {loading && <p className="muted">Loading pending items…</p>}
      {empty && (
        <div className="mine-empty">
          <p className="mine-empty-title">Nothing pending</p>
          <p className="muted mine-empty-sub">
            When someone submits an article, it will show up here for approval.
          </p>
        </div>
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
