import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { formatWhen, snippetText } from '../components';
import {
  IconArrowRight,
  IconAt,
  IconBolt,
  IconBookmark,
  IconChat,
  IconCheck,
  IconChevronRight,
  IconDraft,
  IconHeart,
  IconHeartFilled,
  IconMessageBox,
  IconPlus,
  IconReply,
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

function YellowSparks({ className = '' }) {
  return (
    <span className={`rewards-sparks ${className}`} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

/** Soft Plum 3D gold bell for Home Notifications card */
function Bell3D({ size = 28 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="home-notif-bell-art"
    >
      <ellipse cx="20" cy="34.5" rx="8" ry="2.2" fill="#c9b5d4" opacity="0.45" />
      <path
        d="M12.2 16.5c0-5.1 3.4-9 7.8-9s7.8 3.9 7.8 9c0 6.2 2.2 8.2 2.2 8.2H10s2.2-2 2.2-8.2Z"
        fill="url(#bellGold)"
        stroke="#d4a017"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path
        d="M14.2 15.8c.6-3.8 2.8-6.4 5.8-6.4"
        stroke="#fff8e1"
        strokeWidth="1.6"
        strokeLinecap="round"
        opacity="0.85"
      />
      <path
        d="M17.2 29.2a2.8 2.8 0 0 0 5.6 0"
        fill="#79558C"
        stroke="#59396F"
        strokeWidth="1.1"
        strokeLinecap="round"
      />
      <circle cx="20" cy="8.2" r="2.1" fill="#F6C945" stroke="#d4a017" strokeWidth="1" />
      <defs>
        <linearGradient id="bellGold" x1="12" y1="8" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFE7A8" />
          <stop offset="0.45" stopColor="#F6C945" />
          <stop offset="1" stopColor="#d4a017" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function formatRelativeWhen(iso) {
  if (!iso) return '';
  const d = new Date(String(iso).endsWith('Z') ? iso : `${iso}Z`);
  const ms = Date.now() - d.getTime();
  if (!Number.isFinite(ms) || ms < 0) return '';
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

const NOTIF_ROWS = [
  {
    key: 'like',
    label: 'Someone liked your post',
    tone: 'like',
    fallbackTo: '/discussions?view=likes',
    icon: <IconHeartFilled size={18} />,
  },
  {
    key: 'reply',
    label: 'Someone replied to you',
    tone: 'reply',
    fallbackTo: '/discussions?view=mine',
    icon: <IconMessageBox size={18} />,
  },
  {
    key: 'mention',
    label: 'You were mentioned',
    tone: 'mention',
    fallbackTo: '/discussions?view=mentions',
    icon: <IconAt size={18} />,
  },
];

function HomeNotificationsCard({ summary }) {
  const navigate = useNavigate();
  const unread = Number(summary?.unreadCount || 0);

  async function openTarget(entry, fallbackTo) {
    const postId = Number(entry?.postId);
    if (entry?.id && !entry.readAt) {
      try {
        await api.markNotificationRead(entry.id);
      } catch {
        // still navigate
      }
    }
    if (postId) {
      navigate(`/posts/${postId}`);
      return;
    }
    navigate(fallbackTo);
  }

  async function openFirstUnreadOrLatest() {
    for (const key of ['reply', 'mention']) {
      const entry = summary?.[key];
      if (entry?.postId && !entry.readAt) {
        await openTarget(entry, NOTIF_ROWS.find((r) => r.key === key).fallbackTo);
        return;
      }
    }
    for (const row of NOTIF_ROWS) {
      const entry = summary?.[row.key];
      if (entry?.postId) {
        await openTarget(entry, row.fallbackTo);
        return;
      }
    }
  }

  return (
    <section className="home-notif-card" aria-label="Notifications">
      <button
        type="button"
        className="home-notif-head"
        onClick={() => {
          void openFirstUnreadOrLatest();
        }}
      >
        <span className="home-notif-title-wrap">
          <Bell3D size={30} />
          <span className="home-notif-title">
            Notifications
            <YellowSparks className="home-notif-sparks" />
          </span>
        </span>
        {unread > 0 && (
          <span className="home-notif-badge" aria-label={`${unread} unread`}>
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      <ul className="home-notif-list">
        {NOTIF_ROWS.map((row) => {
          const entry = summary?.[row.key] || null;
          const when = formatRelativeWhen(entry?.createdAt);
          return (
            <li key={row.key}>
              <button
                type="button"
                className="home-notif-row"
                onClick={() => {
                  void openTarget(entry, row.fallbackTo);
                }}
              >
                <span className={`home-notif-row-icon tone-${row.tone}`} aria-hidden="true">
                  {row.icon}
                </span>
                <span className="home-notif-row-copy">
                  <strong>{row.label}</strong>
                </span>
                <span className="home-notif-row-meta">
                  {when && <span className="home-notif-when">{when}</span>}
                  <IconChevronRight size={14} />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function StayEngagedCard() {
  return (
    <Link to="/rewards" className="home-engage-card" aria-label="Stay Engaged — View Rewards">
      <img
        className="home-engage-gift"
        src="/heroes/hero-rewards-gift.png"
        alt=""
        width={96}
        height={96}
      />
      <span className="home-engage-copy">
        <strong className="home-engage-title">Stay Engaged!</strong>
        <span className="home-engage-sub">Keep participating to earn more rewards.</span>
        <span className="home-engage-cta">
          View Rewards
          <IconArrowRight size={14} />
        </span>
      </span>
    </Link>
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

  const { stats, recent, homeRight } = data;

  return (
    <div className="overview-page">
      <section className="home-hero overview-hero">
        <div className="home-hero-copy">
          <h1 className="home-hero-title">
            <span className="hero-greeting">Welcome to Discussions!</span>
            <span className="hero-name">{user?.displayName}</span>
          </h1>
          <p className="muted hero-sub">
            Let&apos;s start exploring discussions, share ideas and grow together.
          </p>
        </div>
        <div className="home-hero-visual" aria-hidden="true">
          <img
            className="hero-illustration overview-hero-art"
            src="/heroes/hero-home-desk.png"
            alt=""
            width={400}
            height={400}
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
              to="/discussions?view=replied"
              icon={<IconReply size={15} />}
              label="My Replies"
              count={stats.repliedCount}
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
          <HomeNotificationsCard summary={homeRight} />
          <StayEngagedCard />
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
