import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { getToken, api, appUrl } from './api';
import {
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

/** Postgres may lowercase aliases (originalName → originalname). */
function attachmentMeta(a = {}) {
  const lower = {};
  for (const [key, value] of Object.entries(a)) {
    lower[String(key).toLowerCase()] = value;
  }
  const pick = (...keys) => {
    for (const key of keys) {
      if (a[key] != null && a[key] !== '') return a[key];
      const fromLower = lower[String(key).toLowerCase()];
      if (fromLower != null && fromLower !== '') return fromLower;
    }
    return '';
  };
  return {
    id: a.id,
    originalName: String(
      pick('originalName', 'originalname', 'original_name', 'name') || '',
    ),
    mimeType: String(
      pick('mimeType', 'mimetype', 'mime_type', 'type') || '',
    ),
    size: Number(a.size) || 0,
    source: a.source,
  };
}

function guessImageMime(a) {
  const meta = attachmentMeta(a);
  const mime = meta.mimeType.toLowerCase();
  if (mime.startsWith('image/')) return mime;
  const name = meta.originalName.toLowerCase();
  if (name.endsWith('.png')) return 'image/png';
  if (/\.jpe?g$/.test(name)) return 'image/jpeg';
  if (name.endsWith('.gif')) return 'image/gif';
  if (name.endsWith('.webp')) return 'image/webp';
  if (name.endsWith('.bmp')) return 'image/bmp';
  if (name.endsWith('.svg')) return 'image/svg+xml';
  return '';
}

async function fetchAttachmentBlob(a, { inline }) {
  const meta = attachmentMeta(a);
  const url =
    meta.source === 'article'
      ? api.articleAttachmentUrl(a.id, { inline })
      : api.attachmentUrl(a.id, { inline });
  const token = getToken();
  if (!token) throw new Error('Not signed in');
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('Could not open file');
  const blob = await res.blob();
  // Auth'd fetch / proxies can yield application/octet-stream; <img> needs a
  // real image MIME or the thumbnail stays blank.
  const headerType = String(
    res.headers.get('Content-Type') || blob.type || '',
  )
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (headerType.startsWith('image/')) {
    if (blob.type === headerType) return blob;
    return new Blob([await blob.arrayBuffer()], { type: headerType });
  }
  if (blob.type?.startsWith('image/')) return blob;
  const guessed = guessImageMime(a);
  if (!guessed) return blob;
  return new Blob([await blob.arrayBuffer()], { type: guessed });
}

function isImageAttachment(a) {
  return Boolean(guessImageMime(a));
}

function openBlobInNewTab(blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 120_000);
}

function AttachmentItem({ a, compact = false }) {
  const [previewUrl, setPreviewUrl] = useState(null);
  const meta = attachmentMeta(a);
  const isImage = isImageAttachment(a);

  useEffect(() => {
    if (!isImage) {
      setPreviewUrl(null);
      return undefined;
    }
    let cancelled = false;
    let objectUrl = null;
    (async () => {
      try {
        const blob = await fetchAttachmentBlob(a, { inline: true });
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        if (cancelled) {
          URL.revokeObjectURL(objectUrl);
          objectUrl = null;
          return;
        }
        setPreviewUrl(objectUrl);
      } catch {
        if (!cancelled) setPreviewUrl(null);
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [a.id, meta.mimeType, meta.originalName, isImage]);

  async function openAttachment() {
    const blob = await fetchAttachmentBlob(a, { inline: true });
    openBlobInNewTab(blob);
  }

  async function downloadAttachment() {
    // Download/open must open the file in a new tab (target=_blank).
    await openAttachment();
  }

  return (
    <li
      className={`attach-item${isImage ? ' is-image' : ''}${
        compact ? ' is-compact' : ''
      }`}
    >
      {isImage && previewUrl && (
        <button
          type="button"
          className="attach-thumb-btn"
          onClick={() => {
            void openAttachment().catch(() => {});
          }}
          aria-label={`Open ${meta.originalName || 'attachment'}`}
        >
          <img
            src={previewUrl}
            alt={meta.originalName || 'Attachment preview'}
            className="attach-thumb"
            loading="lazy"
            decoding="async"
          />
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
          {meta.originalName || 'Attachment'}
        </button>
        <span className="muted">
          ({Math.max(1, Math.round(meta.size / 1024))} KB)
        </span>
        <a
          className="linkish attach-download-btn"
          href={
            meta.source === 'article'
              ? api.articleAttachmentUrl(a.id, { inline: true })
              : api.attachmentUrl(a.id, { inline: true })
          }
          target="_blank"
          rel="noopener noreferrer"
          title="Open in new tab"
          aria-label={`Download ${meta.originalName || 'attachment'}`}
          onClick={(e) => {
            e.preventDefault();
            void downloadAttachment().catch(() => {});
          }}
        >
          <IconDownload size={14} />
          Download
        </a>
      </div>
    </li>
  );
}

export function AttachmentList({ attachments = [], compact = false }) {
  if (!attachments.length) return null;
  return (
    <ul className={`attachments${compact ? ' is-compact' : ''}`}>
      {attachments.map((a) => (
        <AttachmentItem key={a.id} a={a} compact={compact} />
      ))}
    </ul>
  );
}

/** Local preview for files selected in a composer before upload. */
export function PendingAttachmentPreview({ files }) {
  const [previews, setPreviews] = useState([]);

  useEffect(() => {
    const list = Array.from(files || []);
    const next = list.map((file) => {
      const isImage = isImageAttachment({
        mimeType: file.type,
        originalName: file.name,
      });
      return {
        key: `${file.name}-${file.size}-${file.lastModified}`,
        name: file.name,
        size: file.size,
        isImage,
        url: isImage ? URL.createObjectURL(file) : null,
      };
    });
    setPreviews(next);
    return () => {
      next.forEach((p) => {
        if (p.url) URL.revokeObjectURL(p.url);
      });
    };
  }, [files]);

  if (!previews.length) return null;

  return (
    <ul className="attachments pending-attachments is-compact">
      {previews.map((p) => (
        <li
          key={p.key}
          className={`attach-item is-compact${p.isImage ? ' is-image' : ''}`}
        >
          {p.isImage && p.url && (
            <span className="attach-thumb-btn" aria-hidden="true">
              <img src={p.url} alt="" className="attach-thumb" />
            </span>
          )}
          <div className="attach-meta-row">
            <span className="attach-icon">
              <IconPaperclip />
            </span>
            <span className="attach-open-btn">{p.name}</span>
            <span className="muted">
              ({Math.max(1, Math.round(p.size / 1024))} KB)
            </span>
          </div>
        </li>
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
                ? appUrl(`/api/users/${m.id || m.userId}/avatar`)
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

export function BrandLogo({ className = '', size = 28 }) {
  return (
    <img
      className={`brand-logo ${className}`.trim()}
      src={appUrl('/logo/discussions-logo.png')}
      alt=""
      width={size}
      height={size}
    />
  );
}

function BrandMark({ className = '' }) {
  return (
    <span className={`brand brand-static ${className}`.trim()}>
      <span className="brand-icon">
        <BrandLogo size={28} />
      </span>
      <span className="brand-text brand-name">Discussions App</span>
    </span>
  );
}

export function Shell({ user, onLogout, children }) {
  const isAdmin = user?.role === 'admin';
  const [pendingApprovals, setPendingApprovals] = useState(0);

  useEffect(() => {
    if (!isAdmin) {
      setPendingApprovals(0);
      return undefined;
    }
    let cancelled = false;
    async function loadPending() {
      try {
        const data = await api.listApprovals();
        if (!cancelled) {
          setPendingApprovals(Number(data.pendingCount || data.articles?.length || 0));
        }
      } catch {
        // ignore transient errors while navigating
      }
    }
    loadPending();
    const timer = setInterval(loadPending, 15000);
    window.addEventListener('approvals-changed', loadPending);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener('approvals-changed', loadPending);
    };
  }, [isAdmin]);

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
              <img className="nav-clay-icon" src={appUrl('/nav/nav-home.png')} alt="" width={22} height={22} />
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
                src={appUrl('/nav/nav-discussion.png')}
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
                src={appUrl('/nav/nav-articles.png')}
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
                src={appUrl('/nav/nav-rewards.png')}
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
                to="/admin/approvals"
                className={({ isActive }) =>
                  `nav-link nav-link-admin${isActive ? ' active' : ''}`
                }
              >
                <IconShield size={16} />
                Approvals
                {pendingApprovals > 0 && (
                  <span className="nav-approval-badge">
                    {pendingApprovals > 99 ? '99+' : pendingApprovals}
                  </span>
                )}
              </NavLink>
              <NavLink
                to="/admin/employees"
                className={({ isActive }) =>
                  `nav-link nav-link-admin${isActive ? ' active' : ''}`
                }
              >
                <IconUsers size={16} />
                Admin Console
              </NavLink>
              <NavLink
                to="/discussions"
                className={({ isActive }) =>
                  `nav-link nav-link-admin${isActive ? ' active' : ''}`
                }
              >
                <IconUsers size={16} />
                Employee View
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
