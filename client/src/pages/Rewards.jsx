import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, appUrl } from '../api';
import { formatWhen } from '../components';
import { IconChartBars, IconInfoCircle, IconStarGold } from '../icons';
import { AppMessage } from '../MessageDialog';

const BREAKDOWN_ICONS = {
  discussions: appUrl('/rewards/icon-discussions.png'),
  replies: appUrl('/rewards/icon-replies.png'),
  helpful: appUrl('/rewards/icon-helpful.png'),
  articles: appUrl('/rewards/icon-articles.png'),
  hearts: appUrl('/icons/discussion/heart-pink.png'),
};

const RULE_ROWS = [
  { key: 'discussions', label: 'Start a discussion', icon: appUrl('/rewards/icon-discussions.png') },
  { key: 'replies', label: 'Post a reply', icon: appUrl('/rewards/icon-replies.png') },
  { key: 'helpful', label: 'Reply marked Helpful', icon: appUrl('/rewards/icon-helpful.png') },
  { key: 'articles', label: 'Publish an article/blog', icon: appUrl('/rewards/icon-publish.png') },
];

function YellowSparks({ className = '' }) {
  return (
    <span className={`rewards-sparks ${className}`} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

function RewardDetail({ detailKey }) {
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setDetail(null);
    (async () => {
      try {
        const next = await api.getRewardDetail(detailKey);
        if (!cancelled) setDetail(next);
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [detailKey]);

  if (loading) return <p className="muted">Loading reward details…</p>;
  if (error) {
    return (
      <div className="page rewards-page">
        <p className="error">{error}</p>
        <p>
          <Link to="/rewards">Back to Rewards</Link>
        </p>
      </div>
    );
  }
  if (!detail) return null;

  const icon = BREAKDOWN_ICONS[detail.key] || BREAKDOWN_ICONS.discussions;
  const itemCount = detail.items?.length || 0;
  const listedPoints = (detail.items || []).reduce((sum, item) => sum + Number(item.points || 0), 0);

  return (
    <div className="page rewards-page">
      <p className="rewards-detail-back">
        <Link to="/rewards">Back to Rewards</Link>
      </p>
      <section className="overview-card rewards-panel rewards-detail-panel">
        <h1 className="rewards-panel-title">
          <span className="rewards-row-icon" aria-hidden="true">
            <img src={icon} alt="" width={40} height={40} />
          </span>
          <span className="rewards-panel-heading-text">
            {detail.label}
            <YellowSparks />
          </span>
        </h1>
        <p className="rewards-detail-summary">
          <strong>{detail.count}</strong>
          <span>
            {detail.count === 1 ? 'item' : 'items'} × {detail.pointsEach} pts
          </span>
          <span className="points-pill">+{detail.points}</span>
        </p>
        <p className="muted rewards-detail-match">
          {itemCount} listed {itemCount === 1 ? 'item adds' : 'items add'} up to {listedPoints} points.
        </p>
        {itemCount === 0 ? (
          <p className="muted rewards-detail-empty">Nothing is listed for this reward line yet.</p>
        ) : (
          <ul className="rewards-detail-list">
            {detail.items.map((item) => {
              const body = (
                <>
                  <div>
                    <strong>{item.title}</strong>
                    {item.detail ? <span className="rewards-detail-copy">{item.detail}</span> : null}
                    <span className="muted">
                      {[item.meta, formatWhen(item.createdAt)].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                  <span className="points-pill">+{item.points}</span>
                </>
              );
              return (
                <li key={item.id}>
                  {item.href ? (
                    <Link to={item.href} className="rewards-detail-item">
                      {body}
                    </Link>
                  ) : (
                    <div className="rewards-detail-item">{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

export default function Rewards() {
  const { key } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (key) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const next = await api.getRewards();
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
  }, [key]);

  if (key) return <RewardDetail detailKey={key} />;

  if (loading) return <p className="muted">Loading rewards…</p>;
  if (error) {
    return (
      <>
        <AppMessage message={error} tone="error" onDismiss={() => setError('')} />
        <p className="muted">Could not load rewards.</p>
      </>
    );
  }
  if (!data) return null;

  const byKey = Object.fromEntries(data.breakdown.map((row) => [row.key, row]));
  const earnedBreakdown = data.breakdown.filter((row) => Number(row.count) > 0);
  const likesNote =
    data.rules.find((rule) => /likes/i.test(rule)) ||
    'Likes (hearts) are for warmth and do not award points.';

  return (
    <div className="page rewards-page">
      <section className="home-hero page-hero rewards-hero" aria-label="Rewards">
        <div className="home-hero-copy rewards-hero-copy">
          <h1 className="home-hero-title rewards-hero-title">
            <span className="hero-greeting">Rewards</span>
            <span className="rewards-hero-headline">
              Earn points for helpful collaboration
            </span>
          </h1>
          <p className="muted hero-sub rewards-hero-sub">
            Discussions, replies, and articles count toward your total.
          </p>
          <p className="rewards-points-badge">
            <IconStarGold size={18} />
            <strong>{data.totalPoints}</strong>
            <span>total points</span>
          </p>
        </div>
        <div className="home-hero-visual rewards-hero-trophy" aria-hidden="true">
          <img
            className="hero-illustration rewards-hero-illus rewards-hero-illus-trophy"
            src={appUrl('/heroes/hero-rewards-trophy.png')}
            alt=""
            width={279}
            height={230}
          />
        </div>
      </section>

      <div className="rewards-grid">
        <section className="overview-card rewards-panel">
          <h2 className="rewards-panel-title">
            <span className="rewards-panel-icon" aria-hidden="true">
              <IconChartBars size={18} />
            </span>
            <span className="rewards-panel-heading-text">
              Your breakdown
              <YellowSparks />
            </span>
          </h2>
          {earnedBreakdown.length === 0 ? (
            <p className="muted rewards-breakdown-empty">No rewards earned yet.</p>
          ) : (
            <ul className="rewards-breakdown">
              {earnedBreakdown.map((row) => {
                const src = BREAKDOWN_ICONS[row.key] || BREAKDOWN_ICONS.discussions;
                return (
                  <li key={row.key}>
                    <Link
                      to={`/rewards/${row.key}`}
                      className="rewards-breakdown-link"
                      aria-label={`${row.label}: ${row.count} items, ${row.points} points. Open details`}
                    >
                      <span className="rewards-row-icon" aria-hidden="true">
                        <img src={src} alt="" width={40} height={40} />
                      </span>
                      <div>
                        <strong>{row.label}</strong>
                        <span className="muted">
                          {row.count} × {row.pointsEach} pts
                        </span>
                      </div>
                      <span className="points-pill">+{row.points}</span>
                      <span className="rewards-breakdown-chevron" aria-hidden="true">
                        ›
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          {earnedBreakdown.length > 0 ? (
            <p className="muted rewards-breakdown-hint">
              Click a line to see the discussions, replies, articles, or hearts behind those points.
            </p>
          ) : null}
        </section>

        <section className="overview-card rewards-panel rewards-panel-rules">
          <div className="rewards-rules-main">
            <h2 className="rewards-panel-title">
              <span className="rewards-panel-icon tone-bulb" aria-hidden="true">
                <img src={appUrl('/rewards/icon-bulb.png')} alt="" width={22} height={22} />
              </span>
              <span className="rewards-panel-heading-text">
                How points work
                <YellowSparks />
              </span>
            </h2>
            <div className="rewards-rules-body">
              <ul className="rewards-rules">
                {RULE_ROWS.map((rule) => {
                  const row = byKey[rule.key];
                  const pts = row?.pointsEach;
                  return (
                    <li key={rule.key}>
                      <span className="rewards-row-icon" aria-hidden="true">
                        <img src={rule.icon} alt="" width={40} height={40} />
                      </span>
                      <strong>{rule.label}</strong>
                      <span className="points-pill">+{pts} pts</span>
                    </li>
                  );
                })}
              </ul>
              <div className="rewards-rocket-wrap" aria-hidden="true">
                <img
                  className="rewards-rocket"
                  src={appUrl('/heroes/hero-rewards-rocket.png')}
                  alt=""
                  width={180}
                  height={180}
                />
              </div>
            </div>
            <p className="rewards-likes-note">
              <IconStarGold size={16} />
              <span>
                {likesNote}{' '}
                <Link to="/rewards/hearts">See hearts received</Link>
              </span>
            </p>
            <p className="muted rewards-cta-row">
              <IconInfoCircle size={15} />
              <span>
                Publish an article on the <Link to="/articles">Articles</Link> page, or mark a
                reply Helpful in a thread.
              </span>
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
