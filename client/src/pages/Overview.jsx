import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { formatWhen, snippetText } from '../components';
import {
  IconActivity,
  IconBell,
  IconBolt,
  IconBookmark,
  IconChat,
  IconCheck,
  IconChevronRight,
  IconDraft,
  IconHeart,
  IconHeartFilled,
  IconMention,
  IconMessageBox,
  IconPlus,
  IconProgress,
  IconUser,
} from '../icons';

function QuickLink({ to, icon, label, count, soft }) {
  return (
    <li>
      <Link to={to} className="quick-link-row">
        <span className="quick-link-icon" aria-hidden="true">
          {icon}
        </span>
        <span className="quick-link-label">{label}</span>
        {count != null && Number(count) > 0 && (
          <span className={`count-badge${soft ? ' soft' : ''}`}>{count}</span>
        )}
        <IconChevronRight size={14} />
      </Link>
    </li>
  );
}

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

  const { stats, recent } = data;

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
            className="hero-illustration overview-hero-art"
            src="/heroes/hero-home-desk.png"
            alt=""
            width={340}
            height={340}
          />
        </div>
      </section>

      <div className="overview-stats-row">
        <Link to="/discussions?view=open" className="stat-card open">
          <span className="stat-icon" aria-hidden="true">
            <IconChat size={18} />
          </span>
          <span className="stat-copy">
            <span className="stat-label">Open Discussions</span>
            <strong className="stat-value">{stats.openCount}</strong>
          </span>
        </Link>
        <Link to="/discussions?view=progress" className="stat-card progress">
          <span className="stat-icon" aria-hidden="true">
            <IconProgress size={18} />
          </span>
          <span className="stat-copy">
            <span className="stat-label">In Progress</span>
            <strong className="stat-value">{stats.inProgressCount}</strong>
          </span>
        </Link>
        <Link to="/discussions?view=closed" className="stat-card closed">
          <span className="stat-icon" aria-hidden="true">
            <IconCheck size={18} />
          </span>
          <span className="stat-copy">
            <span className="stat-label">Closed Discussions</span>
            <strong className="stat-value">{stats.closedCount}</strong>
          </span>
        </Link>
        <Link to="/discussions?compose=1" className="start-discussion-btn overview-start">
          <IconChat size={18} />
          Start a Discussion
          <IconPlus size={18} />
        </Link>
      </div>

      <div className="overview-grid">
        <aside className="overview-card">
          <h2 className="panel-heading">
            <IconBolt size={16} /> Quick Links
          </h2>
          <ul className="quick-links">
            <QuickLink
              to="/discussions?view=open"
              icon={<IconChat size={15} />}
              label="Open Discussions"
              count={stats.openCount}
            />
            <QuickLink
              to="/discussions?view=mine"
              icon={<IconUser size={15} />}
              label="My Discussions"
              count={stats.mineCount}
              soft
            />
            <QuickLink
              to="/discussions?view=mentions"
              icon={<IconMention size={15} />}
              label="Mentions"
              count={stats.mentionCount}
            />
            <QuickLink
              to="/discussions?view=saved"
              icon={<IconBookmark size={15} />}
              label="Saved Discussions"
              count={stats.savedCount}
              soft
            />
            <QuickLink
              to="/discussions?view=drafts"
              icon={<IconDraft size={15} />}
              label="Drafts"
              count={stats.draftCount}
              soft
            />
          </ul>
        </aside>

        <section className="overview-card wide">
          <div className="center-recent-head">
            <h2 className="panel-heading">
              <IconChat size={16} /> Recent Discussions
            </h2>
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

        <aside className="overview-side-stack">
          <section className="overview-card">
            <div className="center-recent-head">
              <h2 className="panel-heading">
                <IconActivity size={16} /> My Activity
              </h2>
              <Link to="/discussions?view=new_replies" className="view-all-link">
                View All →
              </Link>
            </div>
            <ul className="activity-list">
              <li>
                <Link to="/discussions?view=new_replies" className="activity-link">
                  <IconMessageBox size={18} />
                  <span>
                    <strong>{stats.newReplyCount}</strong> New Replies
                  </span>
                </Link>
              </li>
              <li>
                <Link to="/discussions?view=mentions" className="activity-link">
                  <IconBell size={18} />
                  <span>
                    <strong>{stats.mentionCount}</strong> Mentions
                  </span>
                </Link>
              </li>
              <li>
                <Link to="/discussions?view=likes" className="activity-link">
                  <IconHeartFilled size={18} />
                  <span>
                    <strong>{stats.likesReceived}</strong> Likes received
                  </span>
                </Link>
              </li>
            </ul>
          </section>

          <section className="overview-card">
            <h2 className="panel-heading">
              <IconUser size={16} /> My Discussions
            </h2>
            <ul className="my-discussions-counts">
              <li>
                <Link to="/discussions?view=mine" className="mine-count-row">
                  <span className="mine-count-box started">{stats.mineCount}</span>
                  <span className="mine-count-label">Started by me</span>
                  <IconChevronRight size={14} />
                </Link>
              </li>
              <li>
                <Link to="/discussions?view=replied" className="mine-count-row">
                  <span className="mine-count-box replied">{stats.repliedCount}</span>
                  <span className="mine-count-label">Replied by me</span>
                  <IconChevronRight size={14} />
                </Link>
              </li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
