import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { getToken, api } from './api';
import {
  IconChat,
  IconDownload,
  IconLogout,
  IconPaperclip,
  IconShield,
  IconSpark,
  IconUsers,
} from './icons';
import NotificationBell from './NotificationBell';
import ThoughtOfTheDay from './ThoughtOfTheDay';
import UserChip from './UserChip';
import { looksLikeHtml, plainTextFromHtml, sanitizeHtml } from './sanitizeHtml';

export function formatWhen(iso) {
  if (!iso) return '';
  const d = new Date(iso.endsWith('Z') ? iso : `${iso}Z`);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function MentionBody({ text, mentions = [] }) {
  if (!text) return null;

  if (looksLikeHtml(text)) {
    return (
      <div
        className="body-text rich-body"
        dangerouslySetInnerHTML={{ __html: sanitizeHtml(text) }}
      />
    );
  }

  const tokens = mentions
    .flatMap((m) => [m.email, m.email?.split('@')[0], m.displayName])
    .filter(Boolean);

  if (!tokens.length) return <p className="body-text">{text}</p>;

  const unique = [...new Set(tokens)].sort((a, b) => b.length - a.length);
  const re = new RegExp(
    `(@(?:${unique.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}))`,
    'gi',
  );
  const parts = text.split(re);

  return (
    <p className="body-text">
      {parts.map((part, i) =>
        part.startsWith('@') &&
        unique.some((t) => part.slice(1).toLowerCase() === t.toLowerCase()) ? (
          <span key={i} className="mention">
            {part}
          </span>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </p>
  );
}

async function fetchAttachmentBlob(a, { inline }) {
  const url =
    a.source === 'article'
      ? api.articleAttachmentUrl(a.id, { inline })
      : api.attachmentUrl(a.id, { inline });
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${getToken()}` },
  });
  if (!res.ok) throw new Error('Could not open file');
  return res.blob();
}

function isImageAttachment(a) {
  return String(a.mimeType || '').startsWith('image/');
}

function AttachmentItem({ a }) {
  const [previewUrl, setPreviewUrl] = useState(null);

  useEffect(() => {
    if (!isImageAttachment(a)) return undefined;
    let revoked = false;
    let objectUrl = null;
    (async () => {
      try {
        const blob = await fetchAttachmentBlob(a, { inline: true });
        if (revoked) return;
        objectUrl = URL.createObjectURL(blob);
        setPreviewUrl(objectUrl);
      } catch {
        // ignore preview errors
      }
    })();
    return () => {
      revoked = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [a.id, a.mimeType]);

  async function openAttachment() {
    const blob = await fetchAttachmentBlob(a, { inline: true });
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank', 'noopener,noreferrer');
    setTimeout(() => URL.revokeObjectURL(url), 120_000);
  }

  async function downloadAttachment() {
    // Brief: download/open should open the file in a new tab.
    await openAttachment();
  }

  return (
    <li className={`attach-item${isImageAttachment(a) ? ' is-image' : ''}`}>
      {isImageAttachment(a) && previewUrl && (
        <button
          type="button"
          className="attach-thumb-btn"
          onClick={() => {
            void openAttachment().catch(() => {});
          }}
          aria-label={`Open ${a.originalName}`}
        >
          <img src={previewUrl} alt={a.originalName} className="attach-thumb" />
        </button>
      )}
      <div className="attach-meta-row">
        <span className="attach-icon">
          <IconPaperclip />
        </span>
        <button
          type="button"
          className="attach-open-btn"
          onClick={() => {
            void openAttachment().catch(() => {});
          }}
        >
          {a.originalName}
        </button>
        <span className="muted">
          ({Math.max(1, Math.round(a.size / 1024))} KB)
        </span>
        <button
          type="button"
          className="linkish attach-download-btn"
          onClick={() => {
            void downloadAttachment().catch(() => {});
          }}
          title="Open in new tab"
          aria-label={`Download ${a.originalName}`}
        >
          <IconDownload size={14} />
          Download
        </button>
      </div>
    </li>
  );
}

export function AttachmentList({ attachments = [] }) {
  if (!attachments.length) return null;
  return (
    <ul className="attachments">
      {attachments.map((a) => (
        <AttachmentItem key={a.id} a={a} />
      ))}
    </ul>
  );
}

export function MentionChips({ mentions = [] }) {
  if (!mentions.length) return null;
  return (
    <div className="mention-meta">
      Mentioned:{' '}
      {mentions.map((m) => (
        <UserChip
          key={m.id || m.email}
          user={{
            id: m.id || m.userId,
            displayName: m.displayName || m.email,
            avatarUrl:
              m.avatarUrl ||
              (m.id || m.userId
                ? `/api/users/${m.id || m.userId}/avatar`
                : null),
          }}
          className="mention-chip"
        />
      ))}
    </div>
  );
}

export function snippetText(text, max = 120) {
  const clean = plainTextFromHtml(text).replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max)}…`;
}

/** First few words used as a discussion heading in lists. */
export function discussionHeading(post, maxWords = 5) {
  const source = post?.body || post?.title || '';
  const words = plainTextFromHtml(source)
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  if (!words.length) return post?.title || 'Discussion';
  return words.slice(0, maxWords).join(' ');
}

function BrandMark({ className = '' }) {
  return (
    <span className={`brand brand-static ${className}`.trim()}>
      <span className="brand-icon">
        <IconChat size={18} />
      </span>
      <span className="brand-text brand-name">Discussions App</span>
    </span>
  );
}

export function Shell({ user, onLogout, children }) {
  const isAdmin = user?.role === 'admin';
  return (
    <div className="shell">
      <header className="topbar">
        <BrandMark />
        <nav className="topbar-nav" aria-label="Primary">
          <div className="topbar-nav-pill" role="presentation">
            <NavLink
              to="/home"
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            >
              <img className="nav-clay-icon" src="/nav/nav-home.png" alt="" width={22} height={22} />
              Home
            </NavLink>
            <span className="nav-sep" aria-hidden="true" />
            <NavLink
              to="/discussions"
              end
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            >
              <img
                className="nav-clay-icon"
                src="/nav/nav-discussion.png"
                alt=""
                width={22}
                height={22}
              />
              Discussion
            </NavLink>
            <span className="nav-sep" aria-hidden="true" />
            <NavLink
              to="/articles"
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            >
              <img
                className="nav-clay-icon"
                src="/nav/nav-articles.png"
                alt=""
                width={22}
                height={22}
              />
              Articles
            </NavLink>
            <span className="nav-sep" aria-hidden="true" />
            <NavLink
              to="/rewards"
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            >
              <img
                className="nav-clay-icon"
                src="/nav/nav-rewards.png"
                alt=""
                width={22}
                height={22}
              />
              Rewards
            </NavLink>
          </div>
          {isAdmin && (
            <>
              <NavLink
                to="/admin/employees"
                className={({ isActive }) =>
                  `nav-link nav-link-admin${isActive ? ' active' : ''}`
                }
              >
                <IconShield size={16} />
                Admin
              </NavLink>
              <NavLink
                to="/discussions"
                className={({ isActive }) =>
                  `nav-link nav-link-admin${isActive ? ' active' : ''}`
                }
              >
                <IconUsers size={16} />
                Employee
              </NavLink>
            </>
          )}
        </nav>
        <div className="user-slot">
          <NotificationBell />
          {user && <UserChip user={user} />}
          <button type="button" className="linkish logout-btn" onClick={onLogout}>
            <IconLogout />
            Log out
          </button>
        </div>
      </header>
      <main className="main">{children}</main>
      <ThoughtOfTheDay />
    </div>
  );
}
