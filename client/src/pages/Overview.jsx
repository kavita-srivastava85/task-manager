import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { discussionHeading, formatWhen, snippetText } from '../components';
import {
  IconAt,
  IconChat,
  IconCheck,
  IconHeart,
  IconHeartFilled,
  IconMessageBox,
  IconPlus,
  IconSpark,
} from '../icons';

export default function Overview() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const next = await api.getOverview();
        if (!cancelled) setData(next);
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

  if (loading) return <p className="muted">Loading home…</p>;
  if (error) return <p className="error">{error}</p>;
  if (!data) return null;

  const { stats, recent, myDiscussions } = data;

  return (
    <div className="overview-page">
      <section className="home-hero overview-hero">
        <div className="home-hero-copy">
          <h1 className="home-hero-title">
            <span className="hero-greeting">Welcome Back,</span>
            <span className="hero-name">{user?.displayName}!</span>
          </h1>
          <p className="muted hero-sub">
            Share ideas, ask questions, and discuss what matters with your team.
          </p>
        </div>
        <div className="home-hero-visual" aria-hidden="true">
          <img
            className="hero-illustration"
            src="/heroes/hero-home-desk.png"
            alt=""
            width={340}
            height={340}
          />
        </div>
      </section>

      <div className="stat-row">
        <div className="stat-card open">
          <IconChat size={20} />
          <div>
            <strong>{stats.openCount}</strong>
            <span>Open Discussions</span>
          </div>
        </div>
        <div className="stat-card yellow">
          <IconSpark size={20} />
          <div>
            <strong>{stats.mineCount}</strong>
            <span>My Discussions</span>
          </div>
        </div>
        <div className="stat-card green">
          <IconCheck size={20} />
          <div>
            <strong>{stats.closedCount}</strong>
            <span>Closed Discussions</span>
          </div>
        </div>
        <Link to="/discussions" className="start-discussion-btn overview-start">
          <IconPlus size={18} />
          Start a Discussion
        </Link>
      </div>

      <div className="overview-grid">
        <aside className="overview-card">
          <h2>Quick Links</h2>
          <ul className="quick-links">
            <li>
              <Link to="/discussions">
                Open Discussions <span className="count-badge">{stats.openCount}</span>
              </Link>
            </li>
            <li>
              <Link to="/discussions?view=mine">
                My Discussions <span className="count-badge soft">{stats.mineCount}</span>
              </Link>
            </li>
            <li>
              <Link to="/discussions?view=closed">
                Closed Discussions <span className="count-badge soft">{stats.closedCount}</span>
              </Link>
            </li>
            <li>
              <Link to="/articles">
                Articles / Blog <span className="count-badge soft">{stats.articleCount}</span>
              </Link>
            </li>
            <li>
              <Link to="/rewards">Rewards</Link>
            </li>
            <li>
              <span className="muted-row">
                Mentions <span className="count-badge">{stats.mentionCount}</span>
              </span>
            </li>
          </ul>
        </aside>

        <section className="overview-card wide">
          <div className="center-recent-head">
            <h2>Recent Discussions</h2>
            <Link to="/discussions" className="view-all-link">
              View All →
            </Link>
          </div>
          <ul className="center-recent-list">
            {recent.map((post) => (
              <li key={post.id}>
                <Link to={`/posts/${post.id}`} className="recent-card">
                  <span className="recent-icon" aria-hidden="true">
                    <IconChat size={16} />
                  </span>
                  <span className="recent-body">
                    <strong>{post.title}</strong>
                    <span className="muted">
                      {post.author.displayName} · {formatWhen(post.updatedAt || post.createdAt)}
                    </span>
                    <span className="snippet">{snippetText(post.body, 100)}</span>
                  </span>
                  <span className="recent-metrics muted">
                    <IconChat size={14} /> {post.replyCount || 0}
                    <IconHeart size={14} /> {post.reactions?.heart?.count || 0}
                  </span>
                </Link>
              </li>
            ))}
            {recent.length === 0 && <p className="muted">No discussions yet.</p>}
          </ul>
        </section>

        <aside className="overview-card">
          <h2>My Activity</h2>
          <ul className="activity-list">
            <li>
              <IconMessageBox size={18} /> Replied in <strong>{stats.repliedCount}</strong>
            </li>
            <li>
              <IconAt size={18} /> Mentions <strong>{stats.mentionCount}</strong>
            </li>
            <li>
              <IconHeartFilled size={18} /> Likes received <strong>{stats.likesReceived}</strong>
            </li>
          </ul>
          <h2 className="subhead">My Discussions</h2>
          {myDiscussions.length > 0 ? (
            <ul className="side-chat-list mine-chat-list">
              {myDiscussions.map((post) => (
                <li key={post.id}>
                  <Link to={`/posts/${post.id}`} className="side-chat-link mine-chat-link">
                    <span className="side-chat-icon mine" aria-hidden="true">
                      <IconChat size={14} />
                    </span>
                    <span className="side-chat-copy">
                      <span className="side-chat-title">{discussionHeading(post)}</span>
                      <span className="muted side-chat-meta">
                        {formatWhen(post.updatedAt || post.createdAt)}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted side-empty">No discussions yet</p>
          )}
        </aside>
      </div>
    </div>
  );
}
