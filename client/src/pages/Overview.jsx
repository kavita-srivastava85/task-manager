import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, appUrl } from '../api';
import { useAuth } from '../AuthContext';
import { formatWhen, snippetText } from '../components';
import { QuickLinksBubbleArt } from '../illustrations';
import { AppMessage } from '../MessageDialog';
import {
  IconArrowRight,
  IconAt,
  IconBolt,
  IconBookmarkColor,
  IconChat,
  IconChatBubbleFill,
  IconCheckColor,
  IconChevronRight,
  IconHeart,
  IconHeartFilled,
  IconMessageBox,
  IconPlus,
  IconReplyColor,
  IconStarGold,
  IconUserColor,
} from '../icons';

function QuickLink({ to, icon, label, count, tone = 'chat' }) {
  return (
    <li>
      <Link to={to} className={`quick-link-row tone-${tone}`}>
        <span className="quick-link-icon" aria-hidden="true">
          {icon}
        </span>
        <span className="quick-link-label">{label}</span>
        {count != null && Number(count) > 0 && (
          <span className="count-badge quick-link-count">{count}</span>
        )}
        <span className="quick-link-chevron" aria-hidden="true">
          <IconChevronRight size={14} />
        </span>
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
    to: '/discussions?view=likes',
    listLabel: 'hearts received',
    icon: <IconHeartFilled size={18} />,
  },
  {
    key: 'reply',
    label: 'Someone replied to you',
    tone: 'reply',
    to: '/discussions?view=replies',
    listLabel: 'replies received',
    icon: <IconMessageBox size={18} />,
  },
  {
    key: 'mention',
    label: 'You were mentioned',
    tone: 'mention',
    to: '/discussions?view=mentions',
    listLabel: 'mentions',
    icon: <IconAt size={18} />,
  },
];

function newDiscussionPrompt(count) {
  const n = Number(count || 0);
  if (n <= 1) return 'One new discussion started';
  return `${n} new discussions started`;
}

async function openNewDiscussionNotice(notice, navigate, onOpened) {
  const postId = Number(notice?.postId);
  if (!postId) return;
  try {
    if (notice?.id && !notice?.readAt) {
      await api.markNotificationRead(notice.id);
      window.dispatchEvent(new Event('notifications-changed'));
    }
  } catch {
    // still open the discussion
  }
  onOpened?.();
  navigate(`/posts/${postId}`);
}

function NewDiscussionNotice({ notice, onOpened, compact = false }) {
  const navigate = useNavigate();
  const count = Number(notice?.count || 0);
  if (count < 1 || !notice?.postId) return null;
  const prompt = newDiscussionPrompt(count);
  const actor = String(notice.actorName || '').trim();
  const when = formatRelativeWhen(notice.createdAt);

  return (
    <button
      type="button"
      className={`new-discussion-notice${compact ? ' is-compact' : ''}`}
      onClick={() => openNewDiscussionNotice(notice, navigate, onOpened)}
    >
      <span className="new-discussion-notice-icon" aria-hidden="true">
        <IconChat size={compact ? 16 : 18} />
      </span>
      <span className="new-discussion-notice-copy">
        <strong>{prompt}</strong>
        <span className="muted">
          {actor ? `${actor} started it` : 'Open the discussion'}
          {when ? ` · ${when}` : ''}
        </span>
      </span>
      <IconChevronRight size={14} />
    </button>
  );
}

/** Home right Notifications: rows show counts and open matching discussion lists. */
function HomeNotificationsCard({ summary, onNewDiscussionOpened }) {
  const unread = Number(summary?.unreadCount || 0);
  const newDiscussion = summary?.newDiscussion || null;

  return (
    <section className="home-notif-card" aria-label="Notifications">
      <header className="home-notif-head">
        <span className="home-notif-title-wrap">
          <Bell3D size={30} />
          <h2 className="home-notif-title">
            Notifications
            <YellowSparks className="home-notif-sparks" />
          </h2>
        </span>
        {unread > 0 && (
          <span className="home-notif-badge" aria-label={`${unread} unread`}>
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </header>
      <NewDiscussionNotice
        notice={newDiscussion}
        onOpened={onNewDiscussionOpened}
        compact
      />
      <ul className="home-notif-list">
        {NOTIF_ROWS.map((row) => {
          const entry = summary?.[row.key] || null;
          const count = Number(entry?.count || 0);
          const when = formatRelativeWhen(entry?.createdAt);
          const countLabel =
            count > 0
              ? `${count} ${row.listLabel}`
              : `Open ${row.listLabel}`;
          return (
            <li key={row.key}>
              <Link
                to={row.to}
                className="home-notif-row"
                aria-label={`${row.label}. ${countLabel}`}
              >
                <span className={`home-notif-row-icon tone-${row.tone}`} aria-hidden="true">
                  {row.icon}
                </span>
                <span className="home-notif-row-copy">
                  <strong>{row.label}</strong>
                  {when && <span className="home-notif-when">{when}</span>}
                </span>
                <span className="home-notif-row-meta">
                  <span className="count-badge home-notif-count" aria-hidden="true">
                    {count}
                  </span>
                  <IconChevronRight size={14} />
                </span>
              </Link>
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
        src={appUrl('/heroes/hero-rewards-gift.png')}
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

  async function loadOverview() {
    const next = await api.getOverview();
    setData(next);
    return next;
  }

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
    const timer = setInterval(() => {
      loadOverview().catch(() => {
        // keep the last successful home view
      });
    }, 15000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  if (loading) return <p className="muted">Loading home…</p>;
  if (error) {
    return (
      <>
        <AppMessage message={error} tone="error" onDismiss={() => setError('')} />
        <p className="muted">Could not load home.</p>
      </>
    );
  }
  if (!data) return null;

  const { stats, recent, homeRight } = data;
  const totalPoints = Number(stats.totalPoints || 0);

  function hideNewDiscussionNotice() {
    loadOverview().catch(() => {
      // navigation still opens the discussion
    });
  }

  return (
    <div className="overview-page">
      <section className="home-hero overview-hero">
        <div className="home-hero-copy">
          <h1 className="home-hero-title">
            <span className="hero-greeting">Welcome Back</span>
            <span className="hero-name">{user?.displayName}</span>
          </h1>
          <p className="muted hero-sub">
            Let&apos;s start exploring discussions, share ideas and grow together.
          </p>
        </div>
        <Link
          to="/rewards"
          className="home-banner-trophy"
          aria-label={`${totalPoints} reward points earned`}
        >
          <img
            className="hero-illustration overview-hero-trophy"
            src={appUrl('/heroes/hero-rewards-trophy.png')}
            alt=""
            width={400}
            height={400}
          />
          <span className="home-banner-points">
            <IconStarGold size={16} />
            <strong>{totalPoints}</strong>
            <span>pts</span>
          </span>
        </Link>
        <div className="home-hero-visual" aria-hidden="true">
          <img
            className="hero-illustration overview-hero-art"
            src={appUrl('/heroes/hero-home-welcome-desk.png')}
            alt=""
            width={982}
            height={655}
          />
        </div>
      </section>

      <NewDiscussionNotice
        notice={homeRight?.newDiscussion}
        onOpened={hideNewDiscussionNotice}
      />

      <div className="overview-stats-row">
        <Link to="/discussions?view=open" className="stat-card open">
          <span className="stat-icon" aria-hidden="true">
            <IconChatBubbleFill size={18} />
          </span>
          <span className="stat-copy">
            <span className="stat-label">Open Discussions</span>
            <strong className="stat-value">{stats.openCount}</strong>
          </span>
        </Link>
        <Link to="/discussions?view=closed" className="stat-card closed">
          <span className="stat-icon" aria-hidden="true">
            <IconCheckColor size={18} />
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
        <aside className="overview-card overview-quick-links">
          <h2 className="panel-heading">
            <IconBolt size={16} /> Quick Links
          </h2>
          <ul className="quick-links">
            <QuickLink
              to="/discussions?view=open"
              icon={<IconChatBubbleFill size={16} />}
              label="Open Discussions"
              count={stats.openCount}
              tone="open"
            />
            <QuickLink
              to="/discussions?view=mine"
              icon={<IconUserColor size={16} />}
              label="My Discussions"
              count={stats.mineCount}
              tone="mine"
            />
            <QuickLink
              to="/discussions?view=replied"
              icon={<IconReplyColor size={16} />}
              label="My Replies"
              count={stats.repliedCount}
              tone="replies"
            />
            <QuickLink
              to="/discussions?view=saved"
              icon={<IconBookmarkColor size={16} />}
              label="Saved Discussions"
              count={stats.savedCount}
              tone="saved"
            />
          </ul>
          <div className="quick-links-art" aria-hidden="true">
            <QuickLinksBubbleArt className="quick-links-bubble-svg" />
          </div>
        </aside>

        <section className="overview-card wide overview-open-recent">
          <div className="center-recent-head">
            <h2 className="panel-heading">
              <IconChat size={16} /> Open Discussions
            </h2>
            <Link to="/discussions?view=open" className="view-more-link">
              View more
              <IconArrowRight size={14} />
            </Link>
          </div>
          <ul className="center-recent-list">
            {recent.map((post) => (
              <li key={post.id}>
                <Link to={`/posts/${post.id}`} className="recent-card">
                  <span className="recent-icon tone-mint message-bubble-chip" aria-hidden="true">
                    <img
                      className="disc-clay-icon message-bubble-icon"
                      src={appUrl('/icons/discussion/message-bubble-v2.png')}
                      alt=""
                      width={32}
                      height={32}
                      draggable={false}
                    />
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
            {recent.length === 0 && <p className="muted">No open discussions yet.</p>}
          </ul>
        </section>

        <aside className="overview-side-stack">
          <HomeNotificationsCard
            summary={homeRight}
            onNewDiscussionOpened={hideNewDiscussionNotice}
          />
          <StayEngagedCard />
        </aside>
      </div>
    </div>
  );
}
