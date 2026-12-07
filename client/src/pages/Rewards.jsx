import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import {
  IconArticleDoc,
  IconBulb,
  IconChartBars,
  IconChatBubbleFill,
  IconHeartFillPink,
  IconInfoCircle,
  IconReplyArrowFill,
  IconStarGold,
} from '../icons';

const BREAKDOWN_ICONS = {
  discussions: IconChatBubbleFill,
  replies: IconReplyArrowFill,
  helpful: IconHeartFillPink,
  articles: IconArticleDoc,
};

const RULE_ROWS = [
  { key: 'discussions', label: 'Start a discussion', icon: IconChatBubbleFill },
  { key: 'replies', label: 'Post a reply', icon: IconReplyArrowFill },
  { key: 'helpful', label: 'Reply marked Helpful', icon: IconHeartFillPink },
  { key: 'articles', label: 'Publish an article/blog', icon: IconArticleDoc },
];

export default function Rewards() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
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
  }, []);

  if (loading) return <p className="muted">Loading rewards…</p>;
  if (error) return <p className="error">{error}</p>;
  if (!data) return null;

  const byKey = Object.fromEntries(data.breakdown.map((row) => [row.key, row]));
  const likesNote =
    data.rules.find((rule) => /likes/i.test(rule)) ||
    'Likes (hearts) are for warmth and do not award points.';

  return (
    <div className="page rewards-page">
      <section className="rewards-hero" aria-label="Rewards">
        <div className="rewards-hero-gift" aria-hidden="true">
          <img
            className="rewards-hero-illus rewards-hero-illus-gift"
            src="/heroes/hero-rewards-gift.png"
            alt=""
            width={180}
            height={180}
          />
        </div>
        <div className="rewards-hero-copy">
          <h1 className="rewards-hero-title">Rewards</h1>
          <p className="muted rewards-hero-sub">
            Earn points for helpful collaboration – discussions, replies, and articles.
          </p>
          <p className="rewards-points-badge">
            <IconStarGold size={18} />
            <strong>{data.totalPoints}</strong>
            <span>total points</span>
          </p>
        </div>
        <div className="rewards-hero-trophy" aria-hidden="true">
          <img
            className="rewards-hero-illus rewards-hero-illus-trophy"
            src="/heroes/hero-rewards-trophy.png"
            alt=""
            width={180}
            height={180}
          />
        </div>
      </section>

      <div className="rewards-grid">
        <section className="overview-card rewards-panel">
          <h2 className="rewards-panel-title">
            <span className="rewards-panel-icon" aria-hidden="true">
              <IconChartBars size={18} />
            </span>
            Your breakdown
          </h2>
          <ul className="rewards-breakdown">
            {data.breakdown.map((row) => {
              const Icon = BREAKDOWN_ICONS[row.key] || IconChatBubbleFill;
              return (
                <li key={row.key}>
                  <span className={`rewards-row-icon tone-${row.key}`} aria-hidden="true">
                    <Icon size={20} />
                  </span>
                  <div>
                    <strong>{row.label}</strong>
                    <span className="muted">
                      {row.count} × {row.pointsEach} pts
                    </span>
                  </div>
                  <span className="points-pill">+{row.points}</span>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="overview-card rewards-panel rewards-panel-rules">
          <div className="rewards-rules-main">
            <h2 className="rewards-panel-title">
              <span className="rewards-panel-icon tone-bulb" aria-hidden="true">
                <IconBulb size={18} />
              </span>
              How points work
            </h2>
            <ul className="rewards-rules">
              {RULE_ROWS.map((rule) => {
                const row = byKey[rule.key];
                const Icon = rule.icon;
                const pts = row?.pointsEach;
                return (
                  <li key={rule.key}>
                    <span className={`rewards-row-icon tone-${rule.key}`} aria-hidden="true">
                      <Icon size={20} />
                    </span>
                    <strong>{rule.label}</strong>
                    <span className="points-pill">+{pts} pts</span>
                  </li>
                );
              })}
            </ul>
            <p className="rewards-likes-note">
              <IconStarGold size={16} />
              <span>{likesNote}</span>
            </p>
            <p className="muted rewards-cta-row">
              <IconInfoCircle size={15} />
              <span>
                Publish an article on the <Link to="/articles">Articles</Link> page, or mark a
                reply Helpful in a thread.
              </span>
            </p>
          </div>
          <div className="rewards-rocket-wrap" aria-hidden="true">
            <img
              className="rewards-rocket"
              src="/heroes/hero-rewards-rocket.png"
              alt=""
              width={160}
              height={160}
            />
          </div>
        </section>
      </div>
    </div>
  );
}
