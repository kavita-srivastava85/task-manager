import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import multer from 'multer';
import db from './db.js';
import './ensureAccounts.js';
import './clearSampleArticles.js';
import {
  authRequired,
  adminRequired,
  hashPassword,
  verifyPassword,
  signToken,
  publicUser,
  composeDisplayName,
} from './auth.js';
import { verifyAppLaunchToken } from './appLaunch.js';
import {
  assertSeatAvailable,
  findAppsubsForSubscriberEmail,
  primaryLoginForUser,
  reconcileUsageForPrimary,
  validateSubscriptionForUser,
} from './subscription.js';
import {
  provisionFirstTimeAppZoneUser,
  syncLocalUserPasswordFromAppsubs,
} from './appsubs-auth.js';
import { parseMentions } from './mentions.js';
import {
  createNotification,
  notifyMentions,
  notifyThreadStarter,
  notifyAdminsOfPendingArticle,
  notifyNewDiscussion,
  mapNotification,
} from './notifications.js';
import { sanitizeHtml, plainTextFromHtml } from './sanitizeHtml.js';

/** Organization key: stored primary login, or the account email when that key is empty. */
function orgKeySql(alias = '') {
  const col = alias ? `${alias}.` : '';
  return `LOWER(COALESCE(NULLIF(TRIM(${col}primary_user), ''), ${col}email))`;
}
import { isValidEmail, normalizeEmail } from './emailValidation.js';
import {
  isMailConfigured,
  isProductionRuntime,
  sendPasswordResetCode,
} from './mailer.js';

function normalizeBody(raw) {
  const sanitized = sanitizeHtml(String(raw || ''));
  const plain = plainTextFromHtml(sanitized);
  return { html: sanitized.trim(), plain: plain.trim() };
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 4000;
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
const CLIENT_DIST = path.resolve(__dirname, '../../client/dist');
const uploadSetting = process.env.UPLOAD_DIR || 'uploads';
const UPLOAD_DIR = path.isAbsolute(uploadSetting)
  ? uploadSetting
  : process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR, uploadSetting)
    : path.resolve(__dirname, '..', uploadSetting);

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safe}`);
  },
});

const ALLOWED_UPLOAD_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
  'text/plain',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024, files: 5 },
  fileFilter: (_req, file, cb) => {
    const mime = String(file.mimetype || '').toLowerCase();
    if (!ALLOWED_UPLOAD_MIME.has(mime)) {
      return cb(
        new Error(
          'Unsupported file type. Use images (PNG/JPEG/GIF/WebP), PDF, or Office documents.',
        ),
      );
    }
    cb(null, true);
  },
});

const app = express();
// Express 4 does not catch rejected promises from async handlers.
for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
  const original = app[method].bind(app);
  app[method] = (route, ...handlers) =>
    original(
      route,
      ...handlers.map((handler) => {
        if (typeof handler !== 'function' || handler.length >= 4) return handler;
        return (req, res, next) => {
          const result = handler(req, res, next);
          if (result && typeof result.then === 'function') result.catch(next);
        };
      }),
    );
}

// CLIENT_ORIGIN=* must not crash boot on Render. Reflect the request Origin
// (cors `origin: true`) so the app can start; prefer an explicit public URL.
if (CLIENT_ORIGIN === '*' && isProductionRuntime()) {
  console.warn(
    'CLIENT_ORIGIN=* in production; reflecting request Origin. Set CLIENT_ORIGIN to your public app URL (e.g. https://task-manager-21jg.onrender.com).',
  );
}
const corsOrigin =
  CLIENT_ORIGIN === '*'
    ? true
    : CLIENT_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean);
app.use(
  cors({
    origin: Array.isArray(corsOrigin)
      ? corsOrigin.length
        ? corsOrigin
        : false
      : corsOrigin,
    credentials: true,
  }),
);
app.use(express.json({ limit: '1mb' }));
app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'no-store, private, max-age=0');
  res.set('Pragma', 'no-cache');
  next();
});

/** Simple sliding-window rate limit for auth-sensitive routes. */
const rateBuckets = new Map();
function rateLimit({ key, limit, windowMs }) {
  const now = Date.now();
  let bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs };
    rateBuckets.set(key, bucket);
  }
  bucket.count += 1;
  return bucket.count <= limit;
}
function clientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '')
    .split(',')[0]
    .trim();
  return fwd || req.ip || req.socket?.remoteAddress || 'unknown';
}

async function listUsersForMentions(company) {
  return await db
    .prepare(
      `SELECT id, email, display_name FROM users
       WHERE ${orgKeySql()} = ?
       ORDER BY email`,
    )
    .all(company);
}

async function loadPostRow(id, company) {
  const params = [id];
  let companySql = '';
  if (company) {
    companySql = ` AND ${orgKeySql('u')} = ?`;
    params.push(company);
  }
  return await db
    .prepare(
      `SELECT p.*,
              u.email AS author_email,
              u.display_name AS author_display_name,
              u.role AS author_role,
              u.avatar_path AS author_avatar_path,
              u.primary_user AS author_primary_user,
              (SELECT COUNT(*) FROM replies r WHERE r.post_id = p.id) AS reply_count
       FROM posts p JOIN users u ON u.id = p.author_id
       WHERE p.id = ?${companySql}`,
    )
    .get(...params);
}

/** Postgres folds unquoted aliases to lowercase; normalize for the client. */
function mapAttachmentRow(row, extra = {}) {
  if (!row) return row;
  return {
    id: row.id,
    originalName:
      row.originalName ?? row.originalname ?? row.original_name ?? '',
    mimeType: row.mimeType ?? row.mimetype ?? row.mime_type ?? '',
    size: Number(row.size) || 0,
    storedName: row.storedName ?? row.storedname ?? row.stored_name ?? '',
    createdAt: row.createdAt ?? row.createdat ?? row.created_at ?? null,
    ...extra,
  };
}

async function attachmentsFor(postId = null, replyId = null) {
  const rows =
    postId != null
      ? await db
          .prepare(
            `SELECT id, original_name AS originalName, mime_type AS mimeType,
                    size, stored_name AS storedName, created_at AS createdAt
             FROM attachments WHERE post_id = ?`,
          )
          .all(postId)
      : await db
          .prepare(
            `SELECT id, original_name AS originalName, mime_type AS mimeType,
                    size, stored_name AS storedName, created_at AS createdAt
             FROM attachments WHERE reply_id = ?`,
          )
          .all(replyId);
  return (rows || []).map((row) => mapAttachmentRow(row));
}

async function articleAttachmentsFor(articleId) {
  const rows = await db
    .prepare(
      `SELECT id, original_name AS originalName, mime_type AS mimeType,
              size, stored_name AS storedName, created_at AS createdAt
       FROM article_attachments WHERE article_id = ?`,
    )
    .all(articleId);
  return (rows || []).map((row) => mapAttachmentRow(row, { source: 'article' }));
}

async function saveArticleAttachments({ articleId, files = [] }) {
  const insert = db.prepare(
    `INSERT INTO article_attachments
      (article_id, stored_name, original_name, mime_type, size, content)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  const saved = [];
  for (const file of files) {
    const info = await insert.run(
      articleId,
      file.filename,
      file.originalname,
      file.mimetype,
      file.size,
      fs.readFileSync(file.path),
    );
    saved.push({
      id: info.lastInsertRowid,
      originalName: file.originalname,
      mimeType: file.mimetype,
      size: file.size,
      storedName: file.filename,
    });
  }
  return saved;
}

async function mentionsFor(postId = null, replyId = null) {
  const rows =
    postId != null
      ? await db
          .prepare(
            `SELECT m.id, u.id AS userId, u.email, u.display_name AS displayName,
                    u.avatar_path AS avatarPath
             FROM mentions m JOIN users u ON u.id = m.mentioned_user_id
             WHERE m.post_id = ?`,
          )
          .all(postId)
      : await db
          .prepare(
            `SELECT m.id, u.id AS userId, u.email, u.display_name AS displayName,
                    u.avatar_path AS avatarPath
             FROM mentions m JOIN users u ON u.id = m.mentioned_user_id
             WHERE m.reply_id = ?`,
          )
          .all(replyId);
  return rows.map((m) => ({
    id: m.userId,
    userId: m.userId,
    email: m.email,
    displayName: m.displayName,
    avatarUrl: m.avatarPath ? `/api/users/${m.userId}/avatar` : null,
  }));
}

async function saveMentions({ postId = null, replyId = null, body, company }) {
  const users = await listUsersForMentions(company);
  const mentioned = parseMentions(plainTextFromHtml(body), users);
  const insert = db.prepare(
    `INSERT INTO mentions (post_id, reply_id, mentioned_user_id)
     VALUES (?, ?, ?)`,
  );
  for (const user of mentioned) {
    await insert.run(postId, replyId, user.id);
  }
  return mentioned.map((u) => ({
    userId: u.id,
    email: u.email,
    displayName: u.display_name,
  }));
}

async function saveAttachments({ postId = null, replyId = null, files = [] }) {
  const insert = db.prepare(
    `INSERT INTO attachments
      (post_id, reply_id, stored_name, original_name, mime_type, size, content)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const saved = [];
  for (const file of files) {
    const info = await insert.run(
      postId,
      replyId,
      file.filename,
      file.originalname,
      file.mimetype,
      file.size,
      fs.readFileSync(file.path),
    );
    saved.push({
      id: info.lastInsertRowid,
      originalName: file.originalname,
      mimeType: file.mimetype,
      size: file.size,
      storedName: file.filename,
    });
  }
  return saved;
}

const REACTION_KINDS = new Set(['heart', 'broken_heart']);

async function reactionsFor(postId = null, replyId = null, viewerId = null) {
  const rows =
    postId != null
      ? await db
          .prepare(
            `SELECT kind, COUNT(*) AS count,
                    SUM(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS mine
             FROM reactions
             WHERE post_id = ? AND kind IN ('heart', 'broken_heart')
             GROUP BY kind`,
          )
          .all(viewerId ?? -1, postId)
      : await db
          .prepare(
            `SELECT kind, COUNT(*) AS count,
                    SUM(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS mine
             FROM reactions
             WHERE reply_id = ? AND kind IN ('heart', 'broken_heart')
             GROUP BY kind`,
          )
          .all(viewerId ?? -1, replyId);

  const base = {
    heart: { count: 0, reacted: false },
    broken_heart: { count: 0, reacted: false },
  };
  for (const row of rows) {
    if (!REACTION_KINDS.has(row.kind)) continue;
    base[row.kind] = {
      count: Number(row.count || 0),
      reacted: Number(row.mine || 0) > 0,
    };
  }
  return base;
}

function mapAuthor(row) {
  const id = row.author_id ?? row.id;
  const avatarPath = row.author_avatar_path ?? row.avatar_path;
  return {
    id,
    email: row.author_email ?? row.email,
    displayName: row.author_display_name ?? row.display_name,
    role: row.author_role ?? row.role,
    avatarUrl: avatarPath ? `/api/users/${id}/avatar` : null,
  };
}

async function mapReply(r, _acceptedReplyId, viewerId) {
  return {
    id: r.id,
    body: r.body,
    createdAt: r.created_at,
    parentReplyId: r.parent_reply_id ?? null,
    isAccepted: Number(r.is_accepted || 0) === 1,
    author: mapAuthor(r),
    attachments: await attachmentsFor(null, r.id),
    mentions: await mentionsFor(null, r.id),
    reactions: await reactionsFor(null, r.id, viewerId),
  };
}

function postApprovalStatus(row) {
  return row.approval_status || 'approved';
}

function articleApprovalStatus(row) {
  return row.approval_status || 'approved';
}

function canViewUnapproved(row, viewer) {
  if (!viewer) return false;
  if (viewer.role === 'admin') return true;
  return Number(row.author_id) === Number(viewer.id);
}

function isPubliclyVisibleApproval(status) {
  return (status || 'approved') === 'approved';
}

async function mapPost(row, viewerId = null) {
  let bookmarked = row.bookmarked_by_me != null
    ? Number(row.bookmarked_by_me) > 0
    : false;
  if (row.bookmarked_by_me == null && viewerId) {
    bookmarked = Boolean(
      await db
        .prepare(
          `SELECT 1 AS ok FROM post_bookmarks WHERE post_id = ? AND user_id = ?`,
        )
        .get(row.id, viewerId),
    );
  }
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    status: row.status || 'open',
    approvalStatus: postApprovalStatus(row),
    acceptedReplyId: row.accepted_reply_id ?? null,
    author: mapAuthor(row),
    replyCount: Number(row.reply_count || 0),
    bookmarked,
    attachments: await attachmentsFor(row.id, null),
    mentions: await mentionsFor(row.id, null),
    reactions: await reactionsFor(row.id, null, viewerId),
  };
}

function mapDraft(row) {
  return {
    id: row.id,
    title: row.title || '',
    body: row.body || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'discussions-app', storage: db.driver });
});

async function subscriptionBlockedResponse(res, check) {
  return res.status(403).json({
    error: check.message,
    code: check.code,
    isPrimary: check.isPrimary,
    upgradeUrl: check.upgradeUrl,
  });
}

async function finishAuthResponse(res, userRow, extras = {}) {
  const sub = await validateSubscriptionForUser(userRow);
  if (!sub.ok) {
    return subscriptionBlockedResponse(res, sub);
  }
  return res.json({
    token: signToken(userRow),
    user: publicUser(userRow),
    ...extras,
  });
}

/** App Zone workspace launch — primary subscriber first sign-in. */
app.post('/api/auth/launch', async (req, res) => {
  const launchToken = String(req.body?.launchToken || '').trim();
  const payload = verifyAppLaunchToken(launchToken);
  if (!payload) {
    return res.status(401).json({
      error: 'Invalid or expired launch link. Open the app from App Zone workspace.',
    });
  }

  const email = normalizeEmail(payload.email || '');
  if (!email) {
    return res.status(400).json({
      error: 'Launch token is missing subscriber email. Open the app again from App Zone.',
    });
  }

  const appsubs = await findAppsubsForSubscriberEmail(email);
  if (!appsubs) {
    return res.status(403).json({
      error:
        'No subscription was found for this App Zone account. Subscribe to Discussions App before opening.',
      code: 'SUBSCRIPTION_MISSING',
      isPrimary: true,
    });
  }

  const provisional = {
    email,
    primary_user: email,
  };
  const subCheck = await validateSubscriptionForUser(provisional);
  if (!subCheck.ok) {
    return subscriptionBlockedResponse(res, { ...subCheck, isPrimary: true });
  }

  let user = await db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user) {
    const displayName = email.split('@')[0] || 'Admin';
    const randomSecret = crypto.randomBytes(32).toString('hex');
    try {
      const result = await db
        .prepare(
          `INSERT INTO users (email, password_hash, role, display_name, primary_user)
           VALUES (?, ?, 'admin', ?, ?)`,
        )
        .run(email, hashPassword(randomSecret), displayName, email);
      user = await db.prepare('SELECT * FROM users WHERE id = ?').get(
        result.lastInsertRowid,
      );
      await reconcileUsageForPrimary(email);
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        user = await db.prepare('SELECT * FROM users WHERE email = ?').get(email);
      } else {
        throw err;
      }
    }
  } else if (!user.primary_user) {
    await db
      .prepare(`UPDATE users SET primary_user = ? WHERE id = ?`)
      .run(email, user.id);
    user = await db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  }

  return finishAuthResponse(res, user, {
    message: 'Signed in from App Zone.',
    launchedFromAppZone: true,
  });
});

app.get('/api/auth/status', async (_req, res) => {
  const row = await db
    .prepare(`SELECT COUNT(*) AS count FROM users WHERE role = 'admin'`)
    .get();
  res.json({
    hasAdmin: Number(row?.count || 0) > 0,
    needsAdminSignup: Number(row?.count || 0) === 0,
  });
});

/** First-time admin creates their own login ID (sign up). */
app.post('/api/auth/admin/signup', async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const password = String(req.body?.password || '');
  const displayName = String(
    req.body?.displayName || email.split('@')[0] || 'admin',
  ).trim();

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password required' });
  }
  if (!isValidEmail(email)) {
    return res.status(400).json({ error: 'Enter a valid email address' });
  }
  if (password.length < 6) {
    return res
      .status(400)
      .json({ error: 'Password must be at least 6 characters' });
  }

  const existingAdmins = await db
    .prepare(`SELECT COUNT(*) AS count FROM users WHERE role = 'admin'`)
    .get();
  if (Number(existingAdmins?.count || 0) > 0) {
    return res.status(403).json({
      error: 'An admin account already exists. Please sign in to the admin console.',
    });
  }

  try {
    const result = await db
      .prepare(
        `INSERT INTO users (email, password_hash, role, display_name, primary_user)
         VALUES (?, ?, 'admin', ?, ?)`,
      )
      .run(email, hashPassword(password), displayName, email);
    const user = await db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(result.lastInsertRowid);
    await reconcileUsageForPrimary(email);
    const sub = await validateSubscriptionForUser(user);
    if (!sub.ok) {
      return res.status(201).json({
        token: signToken(user),
        user: publicUser(user),
        message: 'Admin account created. You are signed in.',
        subscriptionWarning: sub.message,
        code: sub.code,
      });
    }
    res.status(201).json({
      token: signToken(user),
      user: publicUser(user),
      message: 'Admin account created. You are signed in.',
    });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Email already registered' });
    }
    throw err;
  }
});

app.post('/api/auth/login', async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const password = String(req.body?.password || '');
  const expectedRole = String(req.body?.role || '').trim().toLowerCase();

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password required' });
  }

  let user = await db.prepare('SELECT * FROM users WHERE email = ?').get(email);

  if (!user) {
    const firstLogin = await provisionFirstTimeAppZoneUser(email, password);
    if (firstLogin?.error) {
      return res.status(firstLogin.error.status).json({
        error: firstLogin.error.message,
        code: firstLogin.error.code,
        isPrimary: firstLogin.error.isPrimary,
        upgradeUrl: firstLogin.error.upgradeUrl,
      });
    }
    if (firstLogin?.user) {
      user = firstLogin.user;
    }
  } else if (!verifyPassword(password, user.password_hash)) {
    const synced = await syncLocalUserPasswordFromAppsubs(email, password);
    if (synced?.error) {
      return res.status(synced.error.status).json({
        error: synced.error.message,
        code: synced.error.code,
        isPrimary: synced.error.isPrimary,
        upgradeUrl: synced.error.upgradeUrl,
      });
    }
    if (synced?.user) {
      user = synced.user;
    }
  }

  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  if (expectedRole === 'admin' && user.role !== 'admin') {
    return res.status(403).json({
      error: 'This is the admin console. Employees must use Employee login.',
    });
  }
  if (expectedRole === 'employee' && user.role !== 'employee') {
    return res.status(403).json({
      error: 'This is the employee console. Admins must use Admin login.',
    });
  }

  return finishAuthResponse(res, user);
});

app.get('/api/auth/me', authRequired, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

app.post('/api/auth/forgot-password', async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const ip = clientIp(req);
  if (
    !rateLimit({ key: `forgot-ip:${ip}`, limit: 8, windowMs: 15 * 60 * 1000 }) ||
    (email &&
      !rateLimit({
        key: `forgot-email:${email}`,
        limit: 5,
        windowMs: 15 * 60 * 1000,
      }))
  ) {
    return res.status(429).json({
      error: 'Too many reset requests. Try again in a few minutes.',
    });
  }
  if (!email) {
    return res.status(400).json({ error: 'Email required' });
  }
  if (!isValidEmail(email)) {
    return res.status(400).json({ error: 'Enter a valid email address' });
  }

  // Production (Render / NODE_ENV=production) must send real mail — do not
  // stub or return a code in the API body when SMTP_* is missing.
  if (!isMailConfigured() && isProductionRuntime()) {
    console.error(
      'Forgot password: SMTP_HOST is not configured in production',
    );
    return res.status(503).json({
      error:
        'Password reset email is not configured on this server. An admin must set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM.',
    });
  }

  const genericMessage =
    'If an account exists for that email, a reset code has been sent.';

  const user = await db
    .prepare('SELECT id, email, role FROM users WHERE email = ?')
    .get(email);

  // Always return a generic success when the address format is valid so we
  // do not leak whether the mailbox is registered — but still deliver a code
  // to the registered address when the account exists.
  if (!user) {
    return res.json({ ok: true, message: genericMessage });
  }

  // 6-digit code for email entry; also works as the reset token in the URL.
  const code = String(crypto.randomInt(100000, 1000000));
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();

  await db
    .prepare(
      `UPDATE password_resets SET used_at = datetime('now')
     WHERE user_id = ? AND used_at IS NULL`,
    )
    .run(user.id);

  await db
    .prepare(
      `INSERT INTO password_resets (user_id, token, expires_at)
     VALUES (?, ?, ?)`,
    )
    .run(user.id, code, expiresAt);

  const publicBase = String(
    process.env.APP_URL || process.env.PUBLIC_URL || CLIENT_ORIGIN || '',
  )
    .split(',')[0]
    .trim()
    .replace(/\/$/, '');
  const resetUrl =
    publicBase && publicBase !== '*'
      ? `${publicBase}/reset-password?token=${encodeURIComponent(code)}`
      : null;

  try {
    const delivery = await sendPasswordResetCode({
      to: user.email,
      code,
      resetUrl,
    });

    const payload = {
      ok: true,
      message: genericMessage,
      mailed: !delivery.stubbed,
    };
    // Dev-only: when SMTP is not configured, expose the code so local smoke
    // tests can continue without a real mailbox. Production never returns the
    // code in the API body (SMTP required above).
    if (
      delivery.stubbed &&
      !isMailConfigured() &&
      !isProductionRuntime()
    ) {
      payload.devCode = code;
      payload.role = user.role;
    }
    return res.json(payload);
  } catch (err) {
    console.error('Failed to send password reset email:', err);
    return res.status(502).json({
      error:
        'Could not send the reset code to that email. Try again later or contact an admin.',
    });
  }
});

app.post('/api/auth/reset-password', async (req, res) => {
  const token = String(req.body?.token || '').trim();
  const password = String(req.body?.password || '');
  const ip = clientIp(req);
  if (
    !rateLimit({ key: `reset-ip:${ip}`, limit: 20, windowMs: 15 * 60 * 1000 }) ||
    (token &&
      !rateLimit({
        key: `reset-token:${token}`,
        limit: 8,
        windowMs: 15 * 60 * 1000,
      }))
  ) {
    return res.status(429).json({
      error: 'Too many reset attempts. Try again in a few minutes.',
    });
  }

  if (!token || !password) {
    return res.status(400).json({ error: 'Token and new password required' });
  }
  if (password.length < 6) {
    return res
      .status(400)
      .json({ error: 'Password must be at least 6 characters' });
  }

  const row = await db
    .prepare(
      `SELECT pr.*, u.role, u.email
       FROM password_resets pr
       JOIN users u ON u.id = pr.user_id
       WHERE pr.token = ?`,
    )
    .get(token);

  if (!row || row.used_at) {
    return res.status(400).json({ error: 'Invalid or expired reset link' });
  }
  if (new Date(row.expires_at).getTime() < Date.now()) {
    return res.status(400).json({ error: 'Reset link has expired' });
  }

  const update = db.transaction(async () => {
    await db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(
      hashPassword(password),
      row.user_id,
    );
    await db.prepare(
      `UPDATE password_resets SET used_at = datetime('now') WHERE id = ?`,
    ).run(row.id);
  });
  await update();

  res.json({
    ok: true,
    role: row.role,
    email: row.email,
  });
});

const notificationCompanySql = `
  (
    (
      n.post_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM posts p
        JOIN users u ON u.id = p.author_id
        WHERE p.id = n.post_id AND ${orgKeySql('u')} = ?
      )
    )
    OR (
      n.article_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM articles art
        JOIN users u ON u.id = art.author_id
        WHERE art.id = n.article_id AND ${orgKeySql('u')} = ?
      )
    )
  )`;

app.get('/api/notifications', authRequired, async (req, res) => {
  const rows = await db
    .prepare(
      `SELECT n.*,
              a.display_name AS actor_display_name,
              a.email AS actor_email
       FROM notifications n
       LEFT JOIN users a ON a.id = n.actor_id
       WHERE n.user_id = ?
         AND ${notificationCompanySql}
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT 50`,
    )
    .all(req.user.id, req.company, req.company);
  const unreadCount = await db
    .prepare(
      `SELECT COUNT(*) AS count FROM notifications n
       WHERE n.user_id = ? AND n.read_at IS NULL
         AND ${notificationCompanySql}`,
    )
    .get(req.user.id, req.company, req.company);
  res.json({
    notifications: rows.map(mapNotification),
    unreadCount: Number(unreadCount?.count || 0),
  });
});

app.post('/api/notifications/:id/read', authRequired, async (req, res) => {
  const id = Number(req.params.id);
  const row = await db
    .prepare(
      `SELECT n.* FROM notifications n
       WHERE n.id = ? AND n.user_id = ?
         AND ${notificationCompanySql}`,
    )
    .get(id, req.user.id, req.company, req.company);
  if (!row) return res.status(404).json({ error: 'Notification not found' });
  await db.prepare(
    `UPDATE notifications SET read_at = datetime('now')
     WHERE id = ? AND read_at IS NULL`,
  ).run(id);
  const updated = await db
    .prepare(
      `SELECT n.*,
              a.display_name AS actor_display_name,
              a.email AS actor_email
       FROM notifications n
       LEFT JOIN users a ON a.id = n.actor_id
       WHERE n.id = ?`,
    )
    .get(id);
  res.json({ notification: mapNotification(updated) });
});

app.post('/api/notifications/read-all', authRequired, async (req, res) => {
  await db.prepare(
    `UPDATE notifications SET read_at = datetime('now')
     WHERE user_id = ? AND read_at IS NULL`,
  ).run(req.user.id);
  res.json({ ok: true });
});

app.get('/api/admin/employees', authRequired, adminRequired, async (req, res) => {
  const rows = await db
    .prepare(
      `SELECT id, email, role, display_name, created_at, avatar_path, primary_user
       FROM users
       WHERE ${orgKeySql()} = ?
       ORDER BY role DESC, email ASC`,
    )
    .all(req.company);
  res.json({ employees: rows.map(publicUser) });
});

app.post('/api/admin/employees', authRequired, adminRequired, async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const password = String(req.body?.password || '');
  const displayName = String(
    req.body?.displayName || email.split('@')[0] || 'employee',
  ).trim();

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password required' });
  }
  if (!isValidEmail(email)) {
    return res.status(400).json({ error: 'Enter a valid email address' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }

  const primaryLogin = primaryLoginForUser(req.user);

  try {
    const created = await db.transaction(async () => {
      const seat = await assertSeatAvailable({
        primaryLogin,
        extraUsers: 1,
        extraAdmins: 0,
      });
      if (!seat.ok) {
        const err = new Error(seat.message);
        err.status = 403;
        err.code = seat.code;
        err.upgradeUrl = seat.upgradeUrl;
        throw err;
      }
      const result = await db
        .prepare(
          `INSERT INTO users (email, password_hash, role, display_name, primary_user)
           VALUES (?, ?, 'employee', ?, ?)`,
        )
        .run(email, hashPassword(password), displayName, primaryLogin);
      return await db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(result.lastInsertRowid);
    })();

    await reconcileUsageForPrimary(primaryLogin);

    res.status(201).json({ employee: publicUser(created) });
  } catch (err) {
    if (
      err.code === 'USER_LIMIT_REACHED' ||
      err.code === 'SUBSCRIPTION_INACTIVE' ||
      err.code === 'SUBSCRIPTION_MISSING' ||
      err.code === 'ADMIN_LIMIT_REACHED'
    ) {
      return res.status(err.status || 403).json({
        error: err.message,
        code: err.code,
        upgradeUrl: err.upgradeUrl,
      });
    }
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Email already registered' });
    }
    if (err.status) {
      return res.status(err.status).json({
        error: err.message,
        code: err.code,
        upgradeUrl: err.upgradeUrl,
      });
    }
    throw err;
  }
});

async function deleteEmployeeById(employeeId, company) {
  const user = await db
    .prepare(
      `SELECT id, role, primary_user, email FROM users
       WHERE id = ? AND ${orgKeySql()} = ?`,
    )
    .get(employeeId, company);
  if (!user) return { error: 'Account not found', status: 404 };
  if (user.role !== 'employee') {
    return { error: 'Only employee accounts can be deleted', status: 400 };
  }

  const login = primaryLoginForUser(user);

  await db.transaction(async () => {
    // Clear reply acceptance links before cascading deletes.
    await db.prepare(
      `UPDATE posts SET accepted_reply_id = NULL
       WHERE accepted_reply_id IN (SELECT id FROM replies WHERE author_id = ?)`,
    ).run(employeeId);
    await db.prepare(
      `UPDATE posts SET accepted_reply_id = NULL WHERE author_id = ?`,
    ).run(employeeId);
    await db.prepare('DELETE FROM users WHERE id = ?').run(employeeId);
  })();

  if (login) await reconcileUsageForPrimary(login);

  return { ok: true };
}

app.delete(
  '/api/admin/employees/:id',
  authRequired,
  adminRequired,
  async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ error: 'Invalid account id' });
    }
    const result = await deleteEmployeeById(id, req.company);
    if (result.error) {
      return res.status(result.status).json({ error: result.error });
    }
    res.json({ ok: true, deletedId: id });
  },
);

app.delete('/api/admin/employees', authRequired, adminRequired, async (req, res) => {
  const employees = await db
    .prepare(
      `SELECT id FROM users WHERE role = 'employee' AND ${orgKeySql()} = ?`,
    )
    .all(req.company);
  const deletedIds = [];
  await db.transaction(async () => {
    for (const row of employees) {
      const result = await deleteEmployeeById(row.id, req.company);
      if (!result.error) deletedIds.push(row.id);
    }
  })();
  res.json({ ok: true, deletedCount: deletedIds.length, deletedIds });
});

app.get('/api/users', authRequired, async (req, res) => {
  const users = await db
    .prepare(
      `SELECT id, email, role, display_name, created_at, avatar_path, primary_user
       FROM users
       WHERE ${orgKeySql()} = ?
       ORDER BY email`,
    )
    .all(req.company);
  res.json({ users: users.map(publicUser) });
});

app.get('/api/posts', authRequired, async (req, res) => {
  const q = String(req.query?.q || '')
    .trim()
    .toLowerCase();
  const mine = String(req.query?.mine || '') === '1';
  const view = String(req.query?.view || '')
    .trim()
    .toLowerCase();
  const uid = req.user.id;

  let rows = await db
    .prepare(
      `SELECT p.*,
              u.email AS author_email,
              u.display_name AS author_display_name,
              u.role AS author_role,
              u.avatar_path AS author_avatar_path,
              (SELECT COUNT(*) FROM replies r WHERE r.post_id = p.id) AS reply_count
       FROM posts p
       JOIN users u ON u.id = p.author_id
       WHERE ${orgKeySql('u')} = ?
       ORDER BY p.updated_at DESC, p.created_at DESC`,
    )
    .all(req.company);

  // Public discussion lists hide unapproved rows. Saved always returns the
  // viewer's bookmarks (approval never blocks a saved discussion). Mine still
  // shows the author's own items. Articles alone require admin approval.
  if (view !== 'mine' && view !== 'saved') {
    rows = rows.filter((row) => isPubliclyVisibleApproval(postApprovalStatus(row)));
  }

  if (view === 'open') {
    // Open = all non-closed (Home no longer splits In Progress)
    rows = rows.filter((row) => (row.status || 'open') !== 'closed');
  } else if (view === 'progress' || view === 'in_progress') {
    rows = rows.filter(
      (row) =>
        (row.status || 'open') !== 'closed' && Number(row.reply_count || 0) > 0,
    );
  } else if (view === 'closed') {
    rows = rows.filter((row) => (row.status || 'open') === 'closed');
  } else if (view === 'saved') {
    const ids = new Set(
      (
        await db
          .prepare(`SELECT post_id AS id FROM post_bookmarks WHERE user_id = ?`)
          .all(uid)
      ).map((r) => Number(r.id)),
    );
    rows = rows.filter((row) => ids.has(Number(row.id)));
  } else if (view === 'mine') {
    rows = rows.filter((row) => Number(row.author_id) === Number(uid));
  } else if (view === 'replied') {
    const ids = new Set(
      (
        await db
          .prepare(`SELECT DISTINCT post_id AS id FROM replies WHERE author_id = ?`)
          .all(uid)
      ).map((r) => Number(r.id)),
    );
    rows = rows.filter((row) => ids.has(Number(row.id)));
  } else if (view === 'new_replies' || view === 'replies') {
    // Discussions you started that received at least one reply from someone else
    const ids = new Set(
      (
        await db
          .prepare(
            `SELECT DISTINCT p.id AS id
             FROM posts p
             JOIN replies r ON r.post_id = p.id
             WHERE p.author_id = ? AND r.author_id != ?`,
          )
          .all(uid, uid)
      ).map((r) => Number(r.id)),
    );
    rows = rows.filter((row) => ids.has(Number(row.id)));
  } else if (view === 'mentions') {
    const ids = new Set(
      (
        await db
          .prepare(
            `SELECT DISTINCT COALESCE(m.post_id, r.post_id) AS id
             FROM mentions m
             LEFT JOIN replies r ON r.id = m.reply_id
             WHERE m.mentioned_user_id = ?`,
          )
          .all(uid)
      )
        .map((r) => Number(r.id))
        .filter(Boolean),
    );
    rows = rows.filter((row) => ids.has(Number(row.id)));
  } else if (view === 'likes') {
    const ids = new Set(
      (
        await db
          .prepare(
            `SELECT DISTINCT COALESCE(re.post_id, r.post_id) AS id
             FROM reactions re
             LEFT JOIN replies r ON r.id = re.reply_id
             WHERE re.kind = 'heart' AND (
               re.post_id IN (SELECT id FROM posts WHERE author_id = ?)
               OR re.reply_id IN (SELECT id FROM replies WHERE author_id = ?)
             )`,
          )
          .all(uid, uid)
      )
        .map((r) => Number(r.id))
        .filter(Boolean),
    );
    rows = rows.filter((row) => ids.has(Number(row.id)));
  } else if (mine || q) {
    const filtered = [];
    for (const row of rows) {
      const isAuthor = Number(row.author_id) === Number(uid);
      const participated =
        isAuthor ||
        Boolean(
          await db
            .prepare(
              `SELECT 1 AS ok FROM replies WHERE post_id = ? AND author_id = ? LIMIT 1`,
            )
            .get(row.id, uid),
        );
      if ((mine || q) && !participated) continue;
      if (!q) {
        filtered.push(row);
        continue;
      }
      const hay = `${row.title || ''} ${row.body || ''} ${row.author_display_name || ''}`.toLowerCase();
      if (hay.includes(q)) filtered.push(row);
    }
    rows = filtered;
  }

  const posts = await Promise.all(
    rows.map(async (row) => {
      const post = await mapPost(row, req.user.id);
      if (view === 'replied') {
        post.myReplies = await repliesWrittenBy(row.id, uid);
      }
      return post;
    }),
  );
  res.json({ posts });
});

async function repliesWrittenBy(postId, userId) {
  const rows = await db
    .prepare(
      `SELECT id, body, created_at
       FROM replies
       WHERE post_id = ? AND author_id = ?
       ORDER BY created_at ASC`,
    )
    .all(postId, userId);
  return rows.map((row) => ({
    id: row.id,
    body: row.body,
    createdAt: row.created_at,
  }));
}

function titleFromBody(body, maxWords = 5) {
  const words = plainTextFromHtml(body)
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  if (!words.length) return 'Discussion';
  if (words.length <= maxWords) return words.join(' ');
  return `${words.slice(0, maxWords).join(' ')}…`;
}

app.post('/api/posts', authRequired, upload.array('files', 5), async (req, res) => {
  const { html: body, plain } = normalizeBody(req.body?.body);
  if (!plain) {
    return res.status(400).json({ error: 'Message required' });
  }
  const topic = String(req.body?.title || req.body?.topic || '')
    .trim()
    .slice(0, 120);
  const title = topic || titleFromBody(body);
  // Discussions publish immediately. Only articles require admin approval.
  const approvalStatus = 'approved';

  const create = db.transaction(async () => {
    const result = await db
      .prepare(
        `INSERT INTO posts (author_id, title, body, approval_status)
         VALUES (?, ?, ?, ?)`,
      )
      .run(req.user.id, title, body, approvalStatus);
    const postId = result.lastInsertRowid;
      const mentioned = await saveMentions({ postId, body, company: req.company });
    await saveAttachments({ postId, files: req.files || [] });
    await notifyMentions({
      mentionedUsers: mentioned,
      postId,
      actorId: req.user.id,
    });
    return postId;
  });

  const postId = await create();
  await notifyNewDiscussion({
    postId,
    actorId: req.user.id,
    company: req.company,
  });
  const row = await db
    .prepare(
      `SELECT p.*,
              u.email AS author_email,
              u.display_name AS author_display_name,
              u.role AS author_role,
              u.avatar_path AS author_avatar_path,
              0 AS reply_count
       FROM posts p JOIN users u ON u.id = p.author_id
       WHERE p.id = ?`,
    )
    .get(postId);
  res.status(201).json({ post: await mapPost(row, req.user.id) });
});

app.get('/api/posts/:id', authRequired, async (req, res) => {
  const id = Number(req.params.id);
  const row = await db
    .prepare(
      `SELECT p.*,
              u.email AS author_email,
              u.display_name AS author_display_name,
              u.role AS author_role,
              u.avatar_path AS author_avatar_path,
              (SELECT COUNT(*) FROM replies r WHERE r.post_id = p.id) AS reply_count
       FROM posts p
       JOIN users u ON u.id = p.author_id
       WHERE p.id = ? AND ${orgKeySql('u')} = ?`,
    )
    .get(id, req.company);
  if (!row) return res.status(404).json({ error: 'Post not found' });
  if (
    !isPubliclyVisibleApproval(postApprovalStatus(row)) &&
    !canViewUnapproved(row, req.user)
  ) {
    return res.status(404).json({ error: 'Post not found' });
  }

  const replies = await Promise.all((await db
    .prepare(
      `SELECT r.*,
              u.email AS author_email,
              u.display_name AS author_display_name,
              u.role AS author_role,
              u.avatar_path AS author_avatar_path
       FROM replies r
       JOIN users u ON u.id = r.author_id
       WHERE r.post_id = ?
         AND (${orgKeySql('u')} = ? OR r.author_id = ?)
       ORDER BY r.created_at ASC`,
    )
    .all(id, req.company, req.user.id))
    .map(async (r) => await mapReply(r, row.accepted_reply_id, req.user.id)));

  res.json({ post: await mapPost(row, req.user.id), replies });
});

function canCloseOrReopen(reqUser, post) {
  return (
    reqUser.role === 'admin' || Number(reqUser.id) === Number(post.author_id)
  );
}

app.post('/api/posts/:id/close', authRequired, async (req, res) => {
  const id = Number(req.params.id);
  const post = await loadPostRow(id, req.company);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  if (!canCloseOrReopen(req.user, post)) {
    return res.status(403).json({
      error: 'Only the starter or an admin can close this discussion',
    });
  }
  await db.prepare(
    `UPDATE posts SET status = 'closed', updated_at = datetime('now') WHERE id = ?`,
  ).run(id);
  res.json({ post: await mapPost(await loadPostRow(id, req.company), req.user.id) });
});

app.post('/api/posts/:id/reopen', authRequired, async (req, res) => {
  const id = Number(req.params.id);
  const post = await loadPostRow(id, req.company);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  if (!canCloseOrReopen(req.user, post)) {
    return res.status(403).json({
      error: 'Only the starter or an admin can reopen this discussion',
    });
  }
  await db.prepare(
    `UPDATE posts SET status = 'open', updated_at = datetime('now') WHERE id = ?`,
  ).run(id);
  res.json({ post: await mapPost(await loadPostRow(id, req.company), req.user.id) });
});

function canModifyContent(reqUser, authorId) {
  // Author or admin can edit/delete messages
  return (
    reqUser.role === 'admin' || Number(reqUser.id) === Number(authorId)
  );
}

function parseRemoveAttachmentIds(raw) {
  if (raw == null || raw === '') return [];
  if (Array.isArray(raw)) {
    return raw.map(Number).filter((n) => Number.isFinite(n));
  }
  try {
    const parsed = JSON.parse(String(raw));
    if (Array.isArray(parsed)) {
      return parsed.map(Number).filter((n) => Number.isFinite(n));
    }
  } catch {
    // comma-separated fallback
  }
  return String(raw)
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n));
}

async function removeAttachmentsByIds(ids, { postId = null, replyId = null }) {
  for (const attId of ids) {
    const att = await db.prepare('SELECT * FROM attachments WHERE id = ?').get(attId);
    if (!att) continue;
    if (postId != null && Number(att.post_id) !== Number(postId)) continue;
    if (replyId != null && Number(att.reply_id) !== Number(replyId)) continue;
    const filePath = path.join(UPLOAD_DIR, att.stored_name);
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // ignore disk cleanup errors
    }
    await db.prepare('DELETE FROM attachments WHERE id = ?').run(attId);
  }
}

async function updatePost(req, res) {
  const id = Number(req.params.id);
  const post = await loadPostRow(id, req.company);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  if (!canModifyContent(req.user, post.author_id)) {
    return res.status(403).json({ error: 'Not allowed to edit this message' });
  }
  if ((post.status || 'open') === 'closed') {
    return res.status(400).json({ error: 'This discussion is closed' });
  }
  const { html: body, plain } = normalizeBody(req.body?.body);
  if (!plain) return res.status(400).json({ error: 'Message required' });
  const topic = String(req.body?.title || req.body?.topic || '').trim();
  const title = topic || titleFromBody(body);
  const removeIds = parseRemoveAttachmentIds(req.body?.removeAttachmentIds);

  await db.transaction(async () => {
    await db.prepare(
      `UPDATE posts SET body = ?, title = ?, updated_at = datetime('now') WHERE id = ?`,
    ).run(body, title, id);
    await db.prepare(`DELETE FROM mentions WHERE post_id = ?`).run(id);
    await saveMentions({ postId: id, body, company: req.company });
    await removeAttachmentsByIds(removeIds, { postId: id });
    await saveAttachments({ postId: id, files: req.files || [] });
  })();

  res.json({ post: await mapPost(await loadPostRow(id, req.company), req.user.id) });
}

// POST is accepted as well as PATCH. The live App Zone proxy rebuilds multipart
// bodies from PHP $_POST/$_FILES, which stay empty on PATCH, so an edit save
// arrived with no message and the API answered "Message required".
app.patch('/api/posts/:id', authRequired, upload.array('files', 5), updatePost);
app.post('/api/posts/:id', authRequired, upload.array('files', 5), updatePost);

app.delete('/api/posts/:id', authRequired, async (req, res) => {
  const id = Number(req.params.id);
  const post = await loadPostRow(id, req.company);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  // Author can delete their own discussion; admin can delete any
  if (!canModifyContent(req.user, post.author_id)) {
    return res
      .status(403)
      .json({ error: 'Not allowed to delete this discussion' });
  }
  const atts = await db
    .prepare(`SELECT stored_name FROM attachments WHERE post_id = ?`)
    .all(id);
  const replyAtts = await db
    .prepare(
      `SELECT a.stored_name FROM attachments a
       JOIN replies r ON r.id = a.reply_id
       WHERE r.post_id = ?`,
    )
    .all(id);
  for (const att of [...atts, ...replyAtts]) {
    const filePath = path.join(UPLOAD_DIR, att.stored_name);
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // ignore
    }
  }
  await db.prepare(`DELETE FROM posts WHERE id = ?`).run(id);
  res.json({ ok: true });
});

async function updateReply(req, res) {
  const postId = Number(req.params.postId);
  const replyId = Number(req.params.replyId);
  const post = await loadPostRow(postId, req.company);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  if ((post.status || 'open') === 'closed') {
    return res.status(400).json({ error: 'This discussion is closed' });
  }
  const reply = await db.prepare('SELECT * FROM replies WHERE id = ?').get(replyId);
  if (!reply || Number(reply.post_id) !== postId) {
    return res.status(404).json({ error: 'Reply not found' });
  }
  if (!canModifyContent(req.user, reply.author_id)) {
    return res.status(403).json({ error: 'Not allowed to edit this message' });
  }
  const { html: body, plain } = normalizeBody(req.body?.body);
  if (!plain) return res.status(400).json({ error: 'Message required' });
  const removeIds = parseRemoveAttachmentIds(req.body?.removeAttachmentIds);

  await db.transaction(async () => {
    await db.prepare(`UPDATE replies SET body = ? WHERE id = ?`).run(body, replyId);
    await db.prepare(`DELETE FROM mentions WHERE reply_id = ?`).run(replyId);
    await saveMentions({ replyId, body, company: req.company });
    await removeAttachmentsByIds(removeIds, { replyId });
    await saveAttachments({ replyId, files: req.files || [] });
    await db.prepare(
      `UPDATE posts SET updated_at = datetime('now') WHERE id = ?`,
    ).run(postId);
  })();

  const r = await db
    .prepare(
      `SELECT r.*,
              u.email AS author_email,
              u.display_name AS author_display_name,
              u.role AS author_role,
              u.avatar_path AS author_avatar_path
       FROM replies r
       JOIN users u ON u.id = r.author_id
       WHERE r.id = ?`,
    )
    .get(replyId);
  const accepted = (await db
    .prepare('SELECT accepted_reply_id FROM posts WHERE id = ?')
    .get(postId))?.accepted_reply_id;
  res.json({ reply: await mapReply(r, accepted, req.user.id) });
}

app.patch(
  '/api/posts/:postId/replies/:replyId',
  authRequired,
  upload.array('files', 5),
  updateReply,
);
app.post(
  '/api/posts/:postId/replies/:replyId',
  authRequired,
  upload.array('files', 5),
  updateReply,
);

app.delete('/api/posts/:postId/replies/:replyId', authRequired, async (req, res) => {
  const postId = Number(req.params.postId);
  const replyId = Number(req.params.replyId);
  const post = await loadPostRow(postId, req.company);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  const reply = await db.prepare('SELECT * FROM replies WHERE id = ?').get(replyId);
  if (!reply || Number(reply.post_id) !== postId) {
    return res.status(404).json({ error: 'Reply not found' });
  }
  if (!canModifyContent(req.user, reply.author_id)) {
    return res.status(403).json({ error: 'Not allowed to delete this message' });
  }
  await db.transaction(async () => {
    await db.prepare(
      `UPDATE posts SET accepted_reply_id = NULL WHERE id = ? AND accepted_reply_id = ?`,
    ).run(postId, replyId);
    await db.prepare(`DELETE FROM replies WHERE id = ?`).run(replyId);
    await db.prepare(
      `UPDATE posts SET updated_at = datetime('now') WHERE id = ?`,
    ).run(postId);
  })();
  res.json({ ok: true });
});

app.post('/api/reactions', authRequired, async (req, res) => {
  const kind = String(req.body?.kind || '').trim();
  const postId = req.body?.postId != null ? Number(req.body.postId) : null;
  const replyId = req.body?.replyId != null ? Number(req.body.replyId) : null;

  if (!REACTION_KINDS.has(kind)) {
    return res.status(400).json({ error: 'Unsupported reaction kind' });
  }
  if (
    (postId == null && replyId == null) ||
    (postId != null && replyId != null)
  ) {
    return res.status(400).json({ error: 'Provide postId or replyId' });
  }

  const opposite = kind === 'heart' ? 'broken_heart' : 'heart';

  if (postId != null) {
    const post = await loadPostRow(postId, req.company);
    if (!post) return res.status(404).json({ error: 'Post not found' });
    const existing = await db
      .prepare(
        `SELECT id FROM reactions WHERE user_id = ? AND post_id = ? AND kind = ?`,
      )
      .get(req.user.id, postId, kind);
    if (existing) {
      await db.prepare(`DELETE FROM reactions WHERE id = ?`).run(existing.id);
    } else {
      await db.transaction(async () => {
        await db
          .prepare(
            `DELETE FROM reactions WHERE user_id = ? AND post_id = ? AND kind = ?`,
          )
          .run(req.user.id, postId, opposite);
        await db
          .prepare(`INSERT INTO reactions (user_id, post_id, kind) VALUES (?, ?, ?)`)
          .run(req.user.id, postId, kind);
      })();
    }
    return res.json({ reactions: await reactionsFor(postId, null, req.user.id) });
  }

  const reply = await db
    .prepare('SELECT id, post_id FROM replies WHERE id = ?')
    .get(replyId);
  if (!reply) return res.status(404).json({ error: 'Reply not found' });
  const replyPost = await loadPostRow(reply.post_id, req.company);
  if (!replyPost) return res.status(404).json({ error: 'Reply not found' });
  const existing = await db
    .prepare(
      `SELECT id FROM reactions WHERE user_id = ? AND reply_id = ? AND kind = ?`,
    )
    .get(req.user.id, replyId, kind);
  if (existing) {
    await db.prepare(`DELETE FROM reactions WHERE id = ?`).run(existing.id);
  } else {
    await db.transaction(async () => {
      await db
        .prepare(
          `DELETE FROM reactions WHERE user_id = ? AND reply_id = ? AND kind = ?`,
        )
        .run(req.user.id, replyId, opposite);
      await db
        .prepare(`INSERT INTO reactions (user_id, reply_id, kind) VALUES (?, ?, ?)`)
        .run(req.user.id, replyId, kind);
    })();
  }
  res.json({ reactions: await reactionsFor(null, replyId, req.user.id) });
});

app.post(
  '/api/posts/:id/replies',
  authRequired,
  upload.array('files', 5),
  async (req, res) => {
    const postId = Number(req.params.id);
    const post = await loadPostRow(postId, req.company);
    if (!post) return res.status(404).json({ error: 'Post not found' });
    if (!isPubliclyVisibleApproval(postApprovalStatus(post))) {
      return res
        .status(400)
        .json({ error: 'This discussion is awaiting admin approval' });
    }
    if ((post.status || 'open') === 'closed') {
      return res.status(400).json({ error: 'This discussion is closed' });
    }

    const { html: body, plain } = normalizeBody(req.body?.body);
    if (!plain) return res.status(400).json({ error: 'Body required' });

    let parentReplyId =
      req.body?.parentReplyId != null && String(req.body.parentReplyId) !== ''
        ? Number(req.body.parentReplyId)
        : null;
    if (parentReplyId != null) {
      const parent = await db
        .prepare('SELECT id, post_id FROM replies WHERE id = ?')
        .get(parentReplyId);
      if (!parent || Number(parent.post_id) !== postId) {
        return res.status(400).json({ error: 'Invalid parent reply' });
      }
    } else {
      parentReplyId = null;
    }

    const create = db.transaction(async () => {
      const result = await db
        .prepare(
          `INSERT INTO replies (post_id, author_id, body, parent_reply_id)
           VALUES (?, ?, ?, ?)`,
        )
        .run(postId, req.user.id, body, parentReplyId);
      const replyId = result.lastInsertRowid;
      await db.prepare(
        `UPDATE posts SET updated_at = datetime('now') WHERE id = ?`,
      ).run(postId);
      const mentioned = await saveMentions({ replyId, body, company: req.company });
      await saveAttachments({ replyId, files: req.files || [] });
      await notifyMentions({
        mentionedUsers: mentioned,
        postId,
        replyId,
        actorId: req.user.id,
      });
      await notifyThreadStarter({
        starterUserId: post.author_id,
        postId,
        replyId,
        actorId: req.user.id,
        alreadyNotifiedIds: mentioned.map((u) => u.userId ?? u.id),
      });
      return replyId;
    });

    const replyId = await create();
    const r = await db
      .prepare(
        `SELECT r.*,
                u.email AS author_email,
                u.display_name AS author_display_name,
                u.role AS author_role,
                u.avatar_path AS author_avatar_path
         FROM replies r
         JOIN users u ON u.id = r.author_id
         WHERE r.id = ?`,
      )
      .get(replyId);

    res.status(201).json({
      reply: await mapReply(r, null, req.user.id),
    });
  },
);

app.post(
  '/api/posts/:postId/replies/:replyId/accept',
  authRequired,
  async (req, res) => {
    const postId = Number(req.params.postId);
    const replyId = Number(req.params.replyId);
    const post = await loadPostRow(postId, req.company);
    if (!post) return res.status(404).json({ error: 'Post not found' });

    const canAccept =
      req.user.role === 'admin' || req.user.id === post.author_id;
    if (!canAccept) {
      return res
        .status(403)
        .json({ error: 'Only the thread author or an admin can mark a reply as helpful' });
    }

    const reply = await db
      .prepare(
        'SELECT id, author_id, post_id, is_accepted FROM replies WHERE id = ?',
      )
      .get(replyId);
    if (!reply || reply.post_id !== postId) {
      return res.status(404).json({ error: 'Reply not found' });
    }

    const nextAccepted = Number(reply.is_accepted || 0) === 1 ? 0 : 1;
    await db.transaction(async () => {
      await db.prepare(`UPDATE replies SET is_accepted = ? WHERE id = ?`).run(
        nextAccepted,
        replyId,
      );
      // Keep legacy column pointing at latest helpful reply (nullable if none)
      if (nextAccepted === 1) {
        await db.prepare(
          `UPDATE posts SET accepted_reply_id = ?, updated_at = datetime('now') WHERE id = ?`,
        ).run(replyId, postId);
      } else if (Number(post.accepted_reply_id) === Number(replyId)) {
        const other = await db
          .prepare(
            `SELECT id FROM replies WHERE post_id = ? AND is_accepted = 1 ORDER BY id DESC LIMIT 1`,
          )
          .get(postId);
        await db.prepare(
          `UPDATE posts SET accepted_reply_id = ?, updated_at = datetime('now') WHERE id = ?`,
        ).run(other?.id ?? null, postId);
      } else {
        await db.prepare(
          `UPDATE posts SET updated_at = datetime('now') WHERE id = ?`,
        ).run(postId);
      }
    })();

    if (nextAccepted === 1) {
      await createNotification({
        userId: reply.author_id,
        type: 'accepted_solution',
        postId,
        replyId,
        actorId: req.user.id,
        message: 'Marked your reply as Helpful',
      });
    }

    res.json({
      ok: true,
      postId,
      replyId,
      isAccepted: nextAccepted === 1,
    });
  },
);

const AVATAR_DIR = path.join(UPLOAD_DIR, 'avatars');
fs.mkdirSync(AVATAR_DIR, { recursive: true });

const avatarUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, AVATAR_DIR),
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
      cb(null, `user-${req.user.id}-${Date.now()}${ext}`);
    },
  }),
  limits: { fileSize: 3 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const mime = String(file.mimetype || '').toLowerCase();
    if (!['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(mime)) {
      return cb(new Error('Only PNG, JPEG, GIF, or WebP photos are allowed'));
    }
    cb(null, true);
  },
});

app.get('/api/users/:id/profile', authRequired, async (req, res) => {
  const id = Number(req.params.id);
  const row = await db
    .prepare(
      `SELECT id, email, role, display_name, first_name, last_name, created_at, avatar_path, primary_user
       FROM users WHERE id = ? AND ${orgKeySql()} = ?`,
    )
    .get(id, req.company);
  if (!row) return res.status(404).json({ error: 'User not found' });
  const startedCount = (await db
    .prepare(`SELECT COUNT(*) AS c FROM posts WHERE author_id = ?`)
    .get(id)).c;
  const replyCount = (await db
    .prepare(`SELECT COUNT(*) AS c FROM replies WHERE author_id = ?`)
    .get(id)).c;
  res.json({
    user: publicUser(row),
    isSelf: Number(req.user.id) === Number(id),
    stats: {
      startedCount: Number(startedCount || 0),
      replyCount: Number(replyCount || 0),
    },
  });
});

app.get('/api/users/:id/avatar', authRequired, async (req, res) => {
  const id = Number(req.params.id);
  const row = await db
    .prepare(
      `SELECT avatar_path, avatar_data FROM users
       WHERE id = ? AND ${orgKeySql()} = ?`,
    )
    .get(id, req.company);
  if (!row?.avatar_path && !row?.avatar_data) {
    return res.status(404).json({ error: 'No photo' });
  }
  const filePath = row?.avatar_path
    ? path.isAbsolute(row.avatar_path)
      ? row.avatar_path
      : path.join(AVATAR_DIR, path.basename(row.avatar_path))
    : null;
  if (filePath && fs.existsSync(filePath)) {
    return res.sendFile(filePath);
  }
  if (row?.avatar_data) {
    const ext = path.extname(row.avatar_path || '') || '.jpg';
    res.type(ext);
    return res.send(row.avatar_data);
  }
  return res.status(404).json({ error: 'Photo missing' });
});

app.post(
  '/api/account/avatar',
  authRequired,
  avatarUpload.single('avatar'),
  async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: 'Photo required' });
    }
    const prev = await db
      .prepare(`SELECT avatar_path FROM users WHERE id = ?`)
      .get(req.user.id);
    await db.prepare(
      `UPDATE users SET avatar_path = ?, avatar_data = ? WHERE id = ?`,
    ).run(req.file.filename, fs.readFileSync(req.file.path), req.user.id);
    if (prev?.avatar_path) {
      const oldPath = path.join(AVATAR_DIR, path.basename(prev.avatar_path));
      try {
        if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
      } catch {
        // ignore
      }
    }
    const user = await db
      .prepare(
        `SELECT id, email, role, display_name, first_name, last_name, created_at, avatar_path
         FROM users WHERE id = ?`,
      )
      .get(req.user.id);
    res.json({ user: publicUser(user) });
  },
);

const SAFE_INLINE_IMAGE_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);

function attachmentContentType(att) {
  const mime = String(
    att.mime_type || att.mimeType || att.mimetype || '',
  ).toLowerCase();
  if (mime && mime !== 'application/octet-stream') return mime;
  const name = String(
    att.original_name ||
      att.originalName ||
      att.originalname ||
      att.stored_name ||
      att.storedName ||
      att.storedname ||
      '',
  ).toLowerCase();
  if (name.endsWith('.png')) return 'image/png';
  if (/\.jpe?g$/.test(name)) return 'image/jpeg';
  if (name.endsWith('.gif')) return 'image/gif';
  if (name.endsWith('.webp')) return 'image/webp';
  if (name.endsWith('.pdf')) return 'application/pdf';
  return mime || 'application/octet-stream';
}

function attachmentBytes(content) {
  if (!content) return null;
  if (Buffer.isBuffer(content)) return content;
  if (content instanceof ArrayBuffer) return Buffer.from(content);
  if (ArrayBuffer.isView(content)) {
    return Buffer.from(content.buffer, content.byteOffset, content.byteLength);
  }
  return Buffer.from(content);
}

function wantsInlineAttachment(req, contentType) {
  if (String(req.query?.inline || '') !== '1') return false;
  return SAFE_INLINE_IMAGE_MIME.has(String(contentType || '').toLowerCase());
}

async function assertCanAccessDiscussionAttachment(att, viewer) {
  let postId = Number(att.post_id || att.postId || 0);
  const replyId = Number(att.reply_id || att.replyId || 0);
  if (!postId && replyId) {
    const reply = await db
      .prepare('SELECT post_id FROM replies WHERE id = ?')
      .get(replyId);
    postId = Number(reply?.post_id || 0);
  }
  if (!postId) return false;
  const post = await loadPostRow(postId, primaryLoginForUser(viewer));
  if (!post) return false;
  if (
    !isPubliclyVisibleApproval(postApprovalStatus(post)) &&
    !canViewUnapproved(post, viewer)
  ) {
    return false;
  }
  return true;
}

async function assertCanAccessArticleAttachment(att, viewer) {
  const articleId = Number(att.article_id || att.articleId || 0);
  if (!articleId) return false;
  const article = await db
    .prepare(
      `SELECT a.*
       FROM articles a
       JOIN users u ON u.id = a.author_id
       WHERE a.id = ? AND ${orgKeySql('u')} = ?`,
    )
    .get(articleId, primaryLoginForUser(viewer));
  if (!article) return false;
  if (
    !isPubliclyVisibleApproval(articleApprovalStatus(article)) &&
    !canViewUnapproved(article, viewer)
  ) {
    return false;
  }
  return true;
}

async function sendStoredAttachment(att, req, res) {
  const storedName = att.stored_name || att.storedName || att.storedname;
  const originalName =
    att.original_name || att.originalName || att.originalname || 'download';
  const filePath = path.join(UPLOAD_DIR, storedName);
  const contentType = attachmentContentType(att);
  const inline = wantsInlineAttachment(req, contentType);
  const safeName = String(originalName).replace(/"/g, '');

  if (!fs.existsSync(filePath)) {
    const bytes = attachmentBytes(att.content);
    if (!bytes?.length) {
      return res.status(404).json({ error: 'File missing on disk' });
    }
    res.setHeader('Content-Type', contentType);
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename="${safeName}"`,
    );
    return res.send(bytes);
  }

  // Set Content-Type before sendFile/download so Express does not fall back to
  // octet-stream when the stored filename is missing a usable extension.
  res.setHeader('Content-Type', contentType);
  if (inline) {
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
    return res.sendFile(filePath);
  }
  return res.download(filePath, originalName);
}

app.get('/api/attachments/:id', authRequired, async (req, res) => {
  const id = Number(req.params.id);
  const att = await db.prepare('SELECT * FROM attachments WHERE id = ?').get(id);
  if (!att) return res.status(404).json({ error: 'Attachment not found' });
  if (!(await assertCanAccessDiscussionAttachment(att, req.user))) {
    return res.status(404).json({ error: 'Attachment not found' });
  }
  return sendStoredAttachment(att, req, res);
});

app.get('/api/article-attachments/:id', authRequired, async (req, res) => {
  const id = Number(req.params.id);
  const att = await db
    .prepare('SELECT * FROM article_attachments WHERE id = ?')
    .get(id);
  if (!att) return res.status(404).json({ error: 'Attachment not found' });
  if (!(await assertCanAccessArticleAttachment(att, req.user))) {
    return res.status(404).json({ error: 'Attachment not found' });
  }
  return sendStoredAttachment(att, req, res);
});

/**
 * Thought of the day — scoped to the current UTC calendar day.
 * "Today" means [00:00:00Z, 24:00:00Z) based on UTC (not server local timezone).
 * SQLite stores datetime('now') as UTC text; Postgres uses TIMESTAMPTZ;
 * MySQL uses DATETIME stored in UTC.
 */
const THOUGHT_MAX_LEN = 180;

function utcDayLabel() {
  return new Date().toISOString().slice(0, 10);
}

function mapThought(row) {
  return {
    id: row.thought_id ?? row.id,
    body: row.body,
    createdAt: row.created_at,
    author: {
      id: row.author_id,
      displayName: row.author_display_name,
      email: row.author_email,
    },
  };
}

async function listTodaysThoughts(company) {
  const select = `SELECT t.id AS thought_id, t.body, t.created_at, t.author_id,
              u.display_name AS author_display_name,
              u.email AS author_email
       FROM thoughts t
       JOIN users u ON u.id = t.author_id`;
  if (db.driver === 'sqlite') {
    // date('now') is UTC in SQLite; matches datetime('now') storage.
    return await db
      .prepare(
        `${select}
         WHERE date(t.created_at) = date('now')
           AND ${orgKeySql('u')} = ?
         ORDER BY t.created_at ASC, t.id ASC`,
      )
      .all(company);
  }
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return await db
    .prepare(
      `${select}
       WHERE t.created_at >= ? AND t.created_at < ?
         AND ${orgKeySql('u')} = ?
       ORDER BY t.created_at ASC, t.id ASC`,
    )
    .all(start.toISOString(), end.toISOString(), company);
}

app.get('/api/thoughts/today', authRequired, async (req, res) => {
  const rows = await listTodaysThoughts(req.company);
  res.json({
    thoughts: rows.map(mapThought),
    day: utcDayLabel(),
    timezone: 'UTC',
  });
});

app.post('/api/thoughts', authRequired, async (req, res) => {
  const body = String(req.body?.body || '').trim();
  if (!body) {
    return res.status(400).json({ error: 'Thought text required' });
  }
  if (body.length > THOUGHT_MAX_LEN) {
    return res.status(400).json({
      error: `Thought must be ${THOUGHT_MAX_LEN} characters or fewer`,
    });
  }

  const result = await db
    .prepare(`INSERT INTO thoughts (author_id, body) VALUES (?, ?)`)
    .run(req.user.id, body);
  const row = await db
    .prepare(
      `SELECT t.id AS thought_id, t.body, t.created_at, t.author_id,
              u.display_name AS author_display_name,
              u.email AS author_email
       FROM thoughts t
       JOIN users u ON u.id = t.author_id
       WHERE t.id = ?`,
    )
    .get(result.lastInsertRowid);
  res.status(201).json({ thought: mapThought(row) });
});

app.get('/api/account', authRequired, async (req, res) => {
  const uid = req.user.id;
  const started = await Promise.all((await db
    .prepare(
      `SELECT p.*,
              u.email AS author_email,
              u.display_name AS author_display_name,
              u.role AS author_role,
              u.avatar_path AS author_avatar_path,
              (SELECT COUNT(*) FROM replies r WHERE r.post_id = p.id) AS reply_count
       FROM posts p
       JOIN users u ON u.id = p.author_id
       WHERE p.author_id = ?
       ORDER BY p.updated_at DESC`,
    )
    .all(uid))
    .map(async (row) => await mapPost(row, uid)));

  const repliedIds = (await db
    .prepare(
      `SELECT DISTINCT post_id FROM replies WHERE author_id = ? ORDER BY post_id DESC`,
    )
    .all(uid))
    .map((r) => r.post_id);

  const participated = [];
  for (const postId of repliedIds) {
    const row = await loadPostRow(postId, req.company);
    if (!row) continue;
    const post = await mapPost(row, uid);
    post.myReplies = await repliesWrittenBy(postId, uid);
    participated.push(post);
  }

  res.json({
    user: publicUser(
      await db
        .prepare(
          'SELECT id, email, role, display_name, created_at FROM users WHERE id = ?',
        )
        .get(uid),
    ),
    started,
    participated,
    stats: {
      startedCount: started.length,
      repliedCount: repliedIds.length,
      participatedCount: participated.length,
    },
  });
});

app.post('/api/account/password', authRequired, async (req, res) => {
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');
  if (!currentPassword || !newPassword) {
    return res
      .status(400)
      .json({ error: 'Current and new password required' });
  }
  if (newPassword.length < 6) {
    return res
      .status(400)
      .json({ error: 'Password must be at least 6 characters' });
  }
  const user = await db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!user || !verifyPassword(currentPassword, user.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect' });
  }
  await db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(
    hashPassword(newPassword),
    req.user.id,
  );
  res.json({ ok: true });
});

app.patch('/api/account/profile', authRequired, async (req, res) => {
  const firstName = String(req.body?.firstName ?? '').trim().slice(0, 80);
  const lastName = String(req.body?.lastName ?? '').trim().slice(0, 80);
  if (!firstName) {
    return res.status(400).json({ error: 'First name is required' });
  }
  const displayName = composeDisplayName(firstName, lastName);
  if (!displayName) {
    return res.status(400).json({ error: 'Name is required' });
  }
  await db
    .prepare(
      `UPDATE users SET first_name = ?, last_name = ?, display_name = ? WHERE id = ?`,
    )
    .run(firstName, lastName, displayName, req.user.id);
  const row = await db
    .prepare(
      `SELECT id, email, role, display_name, first_name, last_name, created_at, avatar_path
       FROM users WHERE id = ?`,
    )
    .get(req.user.id);
  res.json({ user: publicUser(row) });
});

app.patch(
  '/api/admin/employees/:id/role',
  authRequired,
  adminRequired,
  async (req, res) => {
    const id = Number(req.params.id);
    const role = String(req.body?.role || '').trim().toLowerCase();
    if (!['admin', 'employee'].includes(role)) {
      return res.status(400).json({ error: 'Role must be admin or employee' });
    }
    const target = await db
      .prepare(
        `SELECT * FROM users WHERE id = ? AND ${orgKeySql()} = ?`,
      )
      .get(id, req.company);
    if (!target) return res.status(404).json({ error: 'Account not found' });
    if (Number(target.id) === Number(req.user.id) && role !== 'admin') {
      return res
        .status(400)
        .json({ error: 'You cannot remove your own admin access' });
    }
    const targetEmail = String(target.email || '')
      .trim()
      .toLowerCase();
    const targetPrimary = String(target.primary_user || target.email || '')
      .trim()
      .toLowerCase();
    if (
      target.role === 'admin' &&
      role === 'employee' &&
      targetEmail &&
      targetEmail === targetPrimary
    ) {
      return res.status(400).json({
        error: 'The original admin account must stay an admin',
      });
    }
    if (target.role === 'admin' && role === 'employee') {
      const adminCount = (await db
        .prepare(
          `SELECT COUNT(*) AS c FROM users
           WHERE role = 'admin' AND ${orgKeySql()} = ?`,
        )
        .get(req.company)).c;
      if (Number(adminCount) <= 1) {
        return res
          .status(400)
          .json({ error: 'At least one admin must remain' });
      }
    }

    const primaryLogin = primaryLoginForUser(req.user);
    if (target.role === 'employee' && role === 'admin') {
      const seat = await assertSeatAvailable({
        primaryLogin,
        extraUsers: 0,
        extraAdmins: 1,
      });
      if (!seat.ok) {
        return res.status(403).json({
          error: seat.message,
          code: seat.code,
          upgradeUrl: seat.upgradeUrl,
        });
      }
    }

    await db.prepare(`UPDATE users SET role = ? WHERE id = ?`).run(role, id);
    await reconcileUsageForPrimary(primaryLogin);
    const user = await db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(id);
    res.json({ employee: publicUser(user) });
  },
);

const ARTICLE_CATEGORIES = [
  'Technology',
  'Lifestyle',
  'Learning',
  'Career',
  'Innovation',
  'Other',
];

const ARTICLE_COVERS = [
  '/covers/cover-1.png',
  '/covers/cover-2.png',
  '/covers/cover-3.png',
  '/covers/cover-4.png',
  '/covers/cover-5.png',
];

function migrateArticleCoverPath(raw) {
  const value = String(raw || '').trim();
  if (!value) return value;
  // Older rows stored flat SVG cover paths; map them onto the clay PNG set.
  if (value.endsWith('.svg') && value.startsWith('/covers/cover-')) {
    return value.replace(/\.svg$/, '.png');
  }
  return value;
}

function normalizeArticleCategory(raw) {
  const value = String(raw || '').trim();
  return ARTICLE_CATEGORIES.includes(value) ? value : null;
}

function normalizeArticleCover(raw) {
  const value = migrateArticleCoverPath(raw);
  return ARTICLE_COVERS.includes(value) ? value : ARTICLE_COVERS[0];
}

async function mapArticle(row, viewerId = null, { includeAttachments = true } = {}) {
  const liked =
    row.liked_by_me != null
      ? Number(row.liked_by_me) > 0
      : viewerId
        ? Number(
            (
              await db
                .prepare(
                  `SELECT COUNT(*) AS c FROM article_likes
                   WHERE article_id = ? AND user_id = ?`,
                )
                .get(row.id, viewerId)
            )?.c || 0,
          ) > 0
        : false;
  const bookmarked =
    row.bookmarked_by_me != null
      ? Number(row.bookmarked_by_me) > 0
      : viewerId
        ? Number(
            (
              await db
                .prepare(
                  `SELECT COUNT(*) AS c FROM article_bookmarks
                   WHERE article_id = ? AND user_id = ?`,
                )
                .get(row.id, viewerId)
            )?.c || 0,
          ) > 0
        : false;
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    category: row.category || 'Other',
    coverImage: migrateArticleCoverPath(row.cover_image) || ARTICLE_COVERS[0],
    views: Number(row.views || 0),
    likes: Number(row.likes || 0),
    liked,
    bookmarked,
    approvalStatus: articleApprovalStatus(row),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    author: mapAuthor(row),
    attachments: includeAttachments ? await articleAttachmentsFor(row.id) : [],
  };
}

function articleSelectSql(viewerId) {
  const uid = Number(viewerId) || -1;
  return `SELECT a.*,
              u.email AS author_email,
              u.display_name AS author_display_name,
              u.role AS author_role,
              u.avatar_path AS author_avatar_path,
              (SELECT COUNT(*) FROM article_likes al
                 WHERE al.article_id = a.id AND al.user_id = ${uid}) AS liked_by_me,
              (SELECT COUNT(*) FROM article_bookmarks ab
                 WHERE ab.article_id = a.id AND ab.user_id = ${uid}) AS bookmarked_by_me
       FROM articles a
       JOIN users u ON u.id = a.author_id`;
}

async function fetchArticleRow(id, viewerId) {
  return await db
    .prepare(`${articleSelectSql(viewerId)} WHERE a.id = ?`)
    .get(id);
}

const REWARD_POINTS = {
  discussion: 3,
  reply: 2,
  helpful: 10,
  article: 15,
  heart: 0,
};

function rewardSnippet(html, max = 160) {
  const clean = plainTextFromHtml(html).replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max)}…`;
}

function rewardDiscussionTitle(row) {
  const fromBody = titleFromBody(row?.post_body || row?.body || '');
  if (fromBody && fromBody !== 'Discussion') return fromBody;
  const title = String(row?.post_title || row?.title || '').trim();
  return title || 'Discussion';
}

async function loadRewardCounts(uid) {
  const discussions = Number(
    (
      await db
        .prepare(
          `SELECT COUNT(*) AS c FROM posts
           WHERE author_id = ?
             AND COALESCE(approval_status, 'approved') = 'approved'`,
        )
        .get(uid)
    )?.c || 0,
  );
  const replies = Number(
    (await db.prepare(`SELECT COUNT(*) AS c FROM replies WHERE author_id = ?`).get(uid))?.c || 0,
  );
  const helpful = Number(
    (await db
      .prepare(`SELECT COUNT(*) AS c FROM replies WHERE author_id = ? AND is_accepted = 1`)
      .get(uid))?.c || 0,
  );
  const articles = Number(
    (
      await db
        .prepare(
          `SELECT COUNT(*) AS c FROM articles
           WHERE author_id = ?
             AND COALESCE(approval_status, 'approved') = 'approved'`,
        )
        .get(uid)
    )?.c || 0,
  );
  const hearts = Number(
    (
      await db
        .prepare(
          `SELECT COUNT(*) AS c FROM reactions r
           WHERE r.kind = 'heart' AND (
             r.post_id IN (SELECT id FROM posts WHERE author_id = ?)
             OR r.reply_id IN (SELECT id FROM replies WHERE author_id = ?)
           )`,
        )
        .get(uid, uid)
    )?.c || 0,
  );
  return { discussions, replies, helpful, articles, hearts };
}

function buildRewardBreakdown(counts) {
  return [
    {
      key: 'discussions',
      label: 'Discussions started',
      count: counts.discussions,
      pointsEach: REWARD_POINTS.discussion,
      points: counts.discussions * REWARD_POINTS.discussion,
    },
    {
      key: 'replies',
      label: 'Replies posted',
      count: counts.replies,
      pointsEach: REWARD_POINTS.reply,
      points: counts.replies * REWARD_POINTS.reply,
    },
    {
      key: 'helpful',
      label: 'Replies marked Helpful',
      count: counts.helpful,
      pointsEach: REWARD_POINTS.helpful,
      points: counts.helpful * REWARD_POINTS.helpful,
    },
    {
      key: 'articles',
      label: 'Articles published',
      count: counts.articles,
      pointsEach: REWARD_POINTS.article,
      points: counts.articles * REWARD_POINTS.article,
    },
    {
      key: 'hearts',
      label: 'Hearts received',
      count: counts.hearts,
      pointsEach: REWARD_POINTS.heart,
      points: counts.hearts * REWARD_POINTS.heart,
    },
  ];
}

async function loadRewardItems(uid, key) {
  if (key === 'discussions') {
    const rows = await db
      .prepare(
        `SELECT id, title, body, status, created_at
         FROM posts
         WHERE author_id = ?
           AND COALESCE(approval_status, 'approved') = 'approved'
         ORDER BY created_at DESC, id DESC`,
      )
      .all(uid);
    return rows.map((row) => ({
      id: `discussion-${row.id}`,
      title: rewardDiscussionTitle(row),
      detail: rewardSnippet(row.body) || 'Discussion you started',
      meta: row.status === 'closed' ? 'Closed discussion' : 'Open discussion',
      createdAt: row.created_at,
      points: REWARD_POINTS.discussion,
      href: `/posts/${row.id}`,
    }));
  }

  if (key === 'replies' || key === 'helpful') {
    const helpfulOnly = key === 'helpful';
    const rows = await db
      .prepare(
        `SELECT r.id, r.body, r.created_at, r.post_id,
                p.title AS post_title, p.body AS post_body
         FROM replies r
         JOIN posts p ON p.id = r.post_id
         WHERE r.author_id = ?
           ${helpfulOnly ? 'AND r.is_accepted = 1' : ''}
         ORDER BY r.created_at DESC, r.id DESC`,
      )
      .all(uid);
    return rows.map((row) => ({
      id: `${key}-${row.id}`,
      title: rewardDiscussionTitle(row),
      detail: rewardSnippet(row.body) || 'Your reply',
      meta: helpfulOnly ? 'Marked Helpful' : 'Reply you posted',
      createdAt: row.created_at,
      points: helpfulOnly ? REWARD_POINTS.helpful : REWARD_POINTS.reply,
      href: `/posts/${row.post_id}`,
    }));
  }

  if (key === 'articles') {
    const rows = await db
      .prepare(
        `SELECT id, title, body, category, created_at
         FROM articles
         WHERE author_id = ?
           AND COALESCE(approval_status, 'approved') = 'approved'
         ORDER BY created_at DESC, id DESC`,
      )
      .all(uid);
    return rows.map((row) => ({
      id: `article-${row.id}`,
      title: String(row.title || '').trim() || 'Article',
      detail: rewardSnippet(row.body) || 'Article you published',
      meta: row.category ? `${row.category} article` : 'Published article',
      createdAt: row.created_at,
      points: REWARD_POINTS.article,
      href: `/articles/${row.id}`,
    }));
  }

  if (key === 'hearts') {
    const rows = await db
      .prepare(
        `SELECT re.id, re.created_at, re.post_id, re.reply_id,
                u.display_name AS actor_name,
                p.title AS post_title, p.body AS post_body,
                rp.body AS reply_body,
                COALESCE(re.post_id, rp.post_id) AS discussion_id
         FROM reactions re
         JOIN users u ON u.id = re.user_id
         LEFT JOIN replies rp ON rp.id = re.reply_id
         LEFT JOIN posts p ON p.id = COALESCE(re.post_id, rp.post_id)
         WHERE re.kind = 'heart' AND (
           re.post_id IN (SELECT id FROM posts WHERE author_id = ?)
           OR re.reply_id IN (SELECT id FROM replies WHERE author_id = ?)
         )
         ORDER BY re.created_at DESC, re.id DESC`,
      )
      .all(uid, uid);
    return rows.map((row) => {
      const onReply = row.reply_id != null;
      const actor = String(row.actor_name || '').trim() || 'Someone';
      const discussionId = Number(row.discussion_id);
      return {
        id: `heart-${row.id}`,
        title: rewardDiscussionTitle(row),
        detail: onReply
          ? rewardSnippet(row.reply_body) || 'Heart on your reply'
          : rewardSnippet(row.post_body) || 'Heart on your discussion',
        meta: onReply ? `${actor} hearted your reply` : `${actor} hearted your discussion`,
        createdAt: row.created_at,
        points: REWARD_POINTS.heart,
        href: Number.isFinite(discussionId) && discussionId > 0 ? `/posts/${discussionId}` : null,
      };
    });
  }

  return null;
}

app.get('/api/overview', authRequired, async (req, res) => {
  const uid = req.user.id;
  // Open = all non-closed approved discussions (matches Home center + View more)
  const openCount = Number(
    (
      await db
        .prepare(
          `SELECT COUNT(*) AS c FROM posts p
           JOIN users u ON u.id = p.author_id
           WHERE (p.status = 'open' OR p.status IS NULL)
             AND COALESCE(p.approval_status, 'approved') = 'approved'
             AND ${orgKeySql('u')} = ?`,
        )
        .get(req.company)
    )?.c || 0,
  );
  const inProgressCount = Number(
    (
      await db
        .prepare(
          `SELECT COUNT(*) AS c FROM posts p
           JOIN users u ON u.id = p.author_id
           WHERE (p.status = 'open' OR p.status IS NULL)
             AND COALESCE(p.approval_status, 'approved') = 'approved'
             AND ${orgKeySql('u')} = ?
             AND (SELECT COUNT(*) FROM replies r WHERE r.post_id = p.id) > 0`,
        )
        .get(req.company)
    )?.c || 0,
  );
  const closedCount = Number(
    (
      await db
        .prepare(
          `SELECT COUNT(*) AS c FROM posts p
           JOIN users u ON u.id = p.author_id
           WHERE p.status = 'closed'
             AND COALESCE(p.approval_status, 'approved') = 'approved'
             AND ${orgKeySql('u')} = ?`,
        )
        .get(req.company)
    )?.c || 0,
  );
  const minePostCount = Number(
    (await db.prepare(`SELECT COUNT(*) AS c FROM posts WHERE author_id = ?`).get(uid))
      ?.c || 0,
  );
  const mineApprovedPostCount = Number(
    (
      await db
        .prepare(
          `SELECT COUNT(*) AS c FROM posts
           WHERE author_id = ?
             AND COALESCE(approval_status, 'approved') = 'approved'`,
        )
        .get(uid)
    )?.c || 0,
  );
  const repliedCount = Number(
    (await db
      .prepare(`SELECT COUNT(DISTINCT post_id) AS c FROM replies WHERE author_id = ?`)
      .get(uid))?.c || 0,
  );
  // Unread @mention notifications (legacy stats field; Home uses total mentions below)
  const mentionCount = Number(
    (await db
      .prepare(
        `SELECT COUNT(*) AS c FROM notifications
         WHERE user_id = ? AND type = 'mention' AND read_at IS NULL`,
      )
      .get(uid))?.c || 0,
  );
  // Total replies the signed-in user has written (own reply activity / rewards)
  const newReplyCount = Number(
    (await db
      .prepare(`SELECT COUNT(*) AS c FROM replies WHERE author_id = ?`)
      .get(uid))?.c || 0,
  );
  const likesReceived = Number(
    (await db
      .prepare(
        `SELECT COUNT(*) AS c FROM reactions r
         WHERE r.kind = 'heart' AND (
           r.post_id IN (SELECT id FROM posts WHERE author_id = ?)
           OR r.reply_id IN (SELECT id FROM replies WHERE author_id = ?)
         )`,
      )
      .get(uid, uid))?.c || 0,
  );
  // Replies others left on discussions you started
  const repliesReceived = Number(
    (await db
      .prepare(
        `SELECT COUNT(*) AS c FROM replies r
         JOIN posts p ON p.id = r.post_id
         WHERE p.author_id = ? AND r.author_id != ?`,
      )
      .get(uid, uid))?.c || 0,
  );
  // Times you were @mentioned (posts + replies)
  const mentionsReceived = Number(
    (await db
      .prepare(`SELECT COUNT(*) AS c FROM mentions WHERE mentioned_user_id = ?`)
      .get(uid))?.c || 0,
  );
  const savedCount = Number(
    (await db
      .prepare(`SELECT COUNT(*) AS c FROM post_bookmarks WHERE user_id = ?`)
      .get(uid))?.c || 0,
  );
  const draftCount = Number(
    (await db
      .prepare(`SELECT COUNT(*) AS c FROM discussion_drafts WHERE user_id = ?`)
      .get(uid))?.c || 0,
  );
  // My Discussions = published posts started by me + drafts
  const mineCount = minePostCount + draftCount;
  // Home center: latest 4 open discussions only (View more → full open list)
  const recent = await Promise.all(
    (
      await db
        .prepare(
          `SELECT p.*,
                  u.email AS author_email,
                  u.display_name AS author_display_name,
                  u.role AS author_role,
                  u.avatar_path AS author_avatar_path,
                  (SELECT COUNT(*) FROM replies r WHERE r.post_id = p.id) AS reply_count
           FROM posts p
           JOIN users u ON u.id = p.author_id
           WHERE (p.status = 'open' OR p.status IS NULL)
             AND COALESCE(p.approval_status, 'approved') = 'approved'
             AND ${orgKeySql('u')} = ?
           ORDER BY p.updated_at DESC
           LIMIT 4`,
        )
        .all(req.company)
    ).map(async (row) => await mapPost(row, uid)),
  );
  const articleCount = Number(
    (
      await db
        .prepare(
          `SELECT COUNT(*) AS c FROM articles a
           JOIN users u ON u.id = a.author_id
           WHERE COALESCE(a.approval_status, 'approved') = 'approved'
             AND ${orgKeySql('u')} = ?`,
        )
        .get(req.company)
    )?.c || 0,
  );
  const helpfulCount = Number(
    (await db
      .prepare(`SELECT COUNT(*) AS c FROM replies WHERE author_id = ? AND is_accepted = 1`)
      .get(uid))?.c || 0,
  );
  const myArticleCount = Number(
    (
      await db
        .prepare(
          `SELECT COUNT(*) AS c FROM articles
           WHERE author_id = ?
             AND COALESCE(approval_status, 'approved') = 'approved'`,
        )
        .get(uid)
    )?.c || 0,
  );
  const totalPoints =
    mineApprovedPostCount * REWARD_POINTS.discussion +
    newReplyCount * REWARD_POINTS.reply +
    helpfulCount * REWARD_POINTS.helpful +
    myArticleCount * REWARD_POINTS.article;

  const unreadNotifCount = Number(
    (
      await db
        .prepare(
          `SELECT COUNT(*) AS c FROM notifications n
           WHERE n.user_id = ? AND n.read_at IS NULL
             AND ${notificationCompanySql}`,
        )
        .get(uid, req.company, req.company)
    )?.c || 0,
  );

  async function latestNotifOfType(type) {
    const row = await db
      .prepare(
        `SELECT n.id, n.post_id, n.created_at, n.read_at
         FROM notifications n
         WHERE n.user_id = ? AND n.type = ?
           AND EXISTS (
             SELECT 1 FROM posts p
             JOIN users u ON u.id = p.author_id
             WHERE p.id = n.post_id AND ${orgKeySql('u')} = ?
           )
         ORDER BY n.created_at DESC, n.id DESC
         LIMIT 1`,
      )
      .get(uid, type, req.company);
    if (!row) return null;
    return {
      id: row.id,
      postId: row.post_id,
      createdAt: row.created_at,
      readAt: row.read_at,
    };
  }

  const latestLike = await db
    .prepare(
      `SELECT r.created_at AS created_at,
              COALESCE(r.post_id, (SELECT post_id FROM replies WHERE id = r.reply_id)) AS post_id
       FROM reactions r
       WHERE r.kind = 'heart'
         AND r.user_id != ?
         AND (
           r.post_id IN (SELECT id FROM posts WHERE author_id = ?)
           OR r.reply_id IN (SELECT id FROM replies WHERE author_id = ?)
         )
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT 1`,
    )
    .get(uid, uid, uid);

  const latestReply = await latestNotifOfType('reply');
  const latestMention = await latestNotifOfType('mention');
  const unreadNewDiscussionCount = Number(
    (
      await db
        .prepare(
          `SELECT COUNT(*) AS c FROM notifications n
           WHERE n.user_id = ? AND n.type = 'new_discussion' AND n.read_at IS NULL
             AND EXISTS (
               SELECT 1 FROM posts p
               JOIN users u ON u.id = p.author_id
               WHERE p.id = n.post_id AND ${orgKeySql('u')} = ?
             )`,
        )
        .get(uid, req.company)
    )?.c || 0,
  );
  const latestNewDiscussion = await db
    .prepare(
      `SELECT n.id, n.post_id, n.created_at, n.read_at,
              a.display_name AS actor_display_name
       FROM notifications n
       LEFT JOIN users a ON a.id = n.actor_id
       WHERE n.user_id = ? AND n.type = 'new_discussion' AND n.read_at IS NULL
         AND EXISTS (
           SELECT 1 FROM posts p
           JOIN users u ON u.id = p.author_id
           WHERE p.id = n.post_id AND ${orgKeySql('u')} = ?
         )
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT 1`,
    )
    .get(uid, req.company);

  res.json({
    stats: {
      openCount,
      inProgressCount,
      closedCount,
      mineCount,
      repliedCount,
      mentionCount,
      newReplyCount,
      likesReceived,
      repliesReceived,
      mentionsReceived,
      savedCount,
      draftCount,
      articleCount,
      totalPoints,
      totalCount: openCount + closedCount,
    },
    recent,
    homeRight: {
      unreadCount: unreadNotifCount,
      like: {
        postId: latestLike?.post_id || null,
        createdAt: latestLike?.created_at || null,
        count: likesReceived,
      },
      reply: {
        id: latestReply?.id || null,
        postId: latestReply?.postId || null,
        createdAt: latestReply?.createdAt || null,
        readAt: latestReply?.readAt || null,
        count: repliesReceived,
      },
      mention: {
        id: latestMention?.id || null,
        postId: latestMention?.postId || null,
        createdAt: latestMention?.createdAt || null,
        readAt: latestMention?.readAt || null,
        count: mentionsReceived,
      },
      newDiscussion: latestNewDiscussion
        ? {
            id: latestNewDiscussion.id,
            postId: latestNewDiscussion.post_id,
            createdAt: latestNewDiscussion.created_at,
            readAt: latestNewDiscussion.read_at,
            actorName: latestNewDiscussion.actor_display_name || null,
            count: unreadNewDiscussionCount,
          }
        : {
            id: null,
            postId: null,
            createdAt: null,
            readAt: null,
            actorName: null,
            count: 0,
          },
    },
  });
});

app.post('/api/posts/:id/bookmark', authRequired, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid id' });
  const post = await loadPostRow(id, req.company);
  if (!post) return res.status(404).json({ error: 'Post not found' });

  const mine = await db
    .prepare(`SELECT 1 AS ok FROM post_bookmarks WHERE post_id = ? AND user_id = ?`)
    .get(id, req.user.id);

  if (mine) {
    await db
      .prepare(`DELETE FROM post_bookmarks WHERE post_id = ? AND user_id = ?`)
      .run(id, req.user.id);
  } else {
    // Any discussion can be saved (own or others'; open or closed)
    await db
      .prepare(`INSERT INTO post_bookmarks (user_id, post_id) VALUES (?, ?)`)
      .run(req.user.id, id);
  }

  const row = await db
    .prepare(
      `SELECT p.*,
              u.email AS author_email,
              u.display_name AS author_display_name,
              u.role AS author_role,
              u.avatar_path AS author_avatar_path,
              (SELECT COUNT(*) FROM replies r WHERE r.post_id = p.id) AS reply_count
       FROM posts p
       JOIN users u ON u.id = p.author_id
       WHERE p.id = ?`,
    )
    .get(id);
  res.json({ post: await mapPost(row, req.user.id) });
});

app.get('/api/drafts', authRequired, async (req, res) => {
  const rows = await db
    .prepare(
      `SELECT * FROM discussion_drafts
       WHERE user_id = ?
       ORDER BY updated_at DESC, created_at DESC`,
    )
    .all(req.user.id);
  res.json({ drafts: rows.map(mapDraft) });
});

app.post('/api/drafts', authRequired, async (req, res) => {
  const title = String(req.body?.title || '').trim().slice(0, 120);
  const body = String(req.body?.body || '');
  if (!title && !plainTextFromHtml(body).trim()) {
    return res.status(400).json({ error: 'Write a draft first' });
  }
  const info = await db
    .prepare(
      `INSERT INTO discussion_drafts (user_id, title, body) VALUES (?, ?, ?)`,
    )
    .run(req.user.id, title, body);
  const row = await db
    .prepare(`SELECT * FROM discussion_drafts WHERE id = ?`)
    .get(info.lastInsertRowid);
  res.status(201).json({ draft: mapDraft(row) });
});

app.patch('/api/drafts/:id', authRequired, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid id' });
  const existing = await db
    .prepare(`SELECT * FROM discussion_drafts WHERE id = ?`)
    .get(id);
  if (!existing) return res.status(404).json({ error: 'Draft not found' });
  if (Number(existing.user_id) !== Number(req.user.id)) {
    return res.status(403).json({ error: 'Not allowed to edit this draft' });
  }
  const title =
    req.body?.title != null
      ? String(req.body.title || '').trim().slice(0, 120)
      : existing.title;
  const body = req.body?.body != null ? String(req.body.body || '') : existing.body;
  if (!title && !plainTextFromHtml(body).trim()) {
    return res.status(400).json({ error: 'Draft cannot be empty' });
  }
  await db
    .prepare(
      `UPDATE discussion_drafts
       SET title = ?, body = ?, updated_at = datetime('now')
       WHERE id = ?`,
    )
    .run(title, body, id);
  const row = await db.prepare(`SELECT * FROM discussion_drafts WHERE id = ?`).get(id);
  res.json({ draft: mapDraft(row) });
});

app.delete('/api/drafts/:id', authRequired, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid id' });
  const existing = await db
    .prepare(`SELECT * FROM discussion_drafts WHERE id = ?`)
    .get(id);
  if (!existing) return res.status(404).json({ error: 'Draft not found' });
  if (Number(existing.user_id) !== Number(req.user.id)) {
    return res.status(403).json({ error: 'Not allowed to delete this draft' });
  }
  await db.prepare(`DELETE FROM discussion_drafts WHERE id = ?`).run(id);
  res.json({ ok: true });
});

app.get('/api/articles/meta', authRequired, async (_req, res) => {
  res.json({
    categories: ARTICLE_CATEGORIES,
    covers: ARTICLE_COVERS,
  });
});

app.get('/api/articles', authRequired, async (req, res) => {
  const sort = String(req.query.sort || 'recent').toLowerCase();
  const category = String(req.query.category || '').trim();
  const savedOnly = sort === 'saved' || String(req.query.saved || '') === '1';
  const mineOnly = String(req.query.mine || '') === '1';
  let orderBy = 'a.created_at DESC';
  if (sort === 'liked' || sort === 'most_liked') {
    orderBy = 'a.likes DESC, a.created_at DESC';
  } else if (sort === 'read' || sort === 'most_read') {
    orderBy = 'a.views DESC, a.created_at DESC';
  } else if (sort === 'rising') {
    // Rising: high views relative to age (recent velocity)
    orderBy =
      db.driver === 'postgres'
        ? `(a.views::float / GREATEST(EXTRACT(EPOCH FROM (NOW() - a.created_at)) / 3600.0, 1)) DESC, a.views DESC`
        : db.driver === 'mysql'
          ? `(a.views / GREATEST(TIMESTAMPDIFF(SECOND, a.created_at, UTC_TIMESTAMP()) / 3600.0, 1)) DESC, a.views DESC`
          : `(CAST(a.views AS REAL) / CASE
             WHEN (julianday('now') - julianday(a.created_at)) * 24.0 < 1 THEN 1
             ELSE (julianday('now') - julianday(a.created_at)) * 24.0
           END) DESC, a.views DESC`;
  } else if (savedOnly) {
    orderBy = 'a.created_at DESC';
  }

  const params = [req.company];
  const whereParts = [`${orgKeySql('u')} = ?`];
  if (mineOnly) {
    whereParts.push('a.author_id = ?');
    params.push(req.user.id);
  } else {
    whereParts.push(`COALESCE(a.approval_status, 'approved') = 'approved'`);
  }
  if (category && category !== 'All Articles' && ARTICLE_CATEGORIES.includes(category)) {
    whereParts.push('a.category = ?');
    params.push(category);
  }
  if (savedOnly) {
    whereParts.push(
      `EXISTS (
         SELECT 1 FROM article_bookmarks ab
         WHERE ab.article_id = a.id AND ab.user_id = ?
       )`,
    );
    params.push(req.user.id);
  }
  const where = whereParts.length ? ` WHERE ${whereParts.join(' AND ')}` : '';

  const rows = await db
    .prepare(`${articleSelectSql(req.user.id)}${where} ORDER BY ${orderBy}`)
    .all(...params);

  res.json({
    articles: await Promise.all(
      rows.map((row) => mapArticle(row, req.user.id, { includeAttachments: false })),
    ),
    categories: ARTICLE_CATEGORIES,
    covers: ARTICLE_COVERS,
  });
});

app.get('/api/articles/:id', authRequired, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid id' });

  const existing = await db
    .prepare(
      `SELECT a.*
       FROM articles a
       JOIN users u ON u.id = a.author_id
       WHERE a.id = ? AND ${orgKeySql('u')} = ?`,
    )
    .get(id, req.company);
  if (!existing) return res.status(404).json({ error: 'Article not found' });
  if (
    !isPubliclyVisibleApproval(articleApprovalStatus(existing)) &&
    !canViewUnapproved(existing, req.user)
  ) {
    return res.status(404).json({ error: 'Article not found' });
  }

  // Only count views for publicly published articles.
  if (isPubliclyVisibleApproval(articleApprovalStatus(existing))) {
    await db
      .prepare(`UPDATE articles SET views = COALESCE(views, 0) + 1 WHERE id = ?`)
      .run(id);
  }

  const row = await fetchArticleRow(id, req.user.id);
  if (!row) return res.status(404).json({ error: 'Article not found' });
  res.json({ article: await mapArticle(row, req.user.id) });
});

app.post('/api/articles', authRequired, upload.array('files', 5), async (req, res) => {
  const title = String(req.body?.title || '').trim().slice(0, 160);
  const { html: body, plain } = normalizeBody(req.body?.body);
  const category = normalizeArticleCategory(req.body?.category);
  const coverImage = normalizeArticleCover(req.body?.coverImage);
  if (!title) return res.status(400).json({ error: 'Title required' });
  if (!plain) return res.status(400).json({ error: 'Article body required' });
  if (!category) {
    return res.status(400).json({
      error: `Category required (${ARTICLE_CATEGORIES.join(', ')})`,
    });
  }
  const approvalStatus = req.user.role === 'admin' ? 'approved' : 'pending';

  const create = db.transaction(async () => {
    const result = await db
      .prepare(
        `INSERT INTO articles
           (author_id, title, body, category, cover_image, views, likes, approval_status)
         VALUES (?, ?, ?, ?, ?, 0, 0, ?)`,
      )
      .run(req.user.id, title, body, category, coverImage, approvalStatus);
    const articleId = result.lastInsertRowid;
    await saveArticleAttachments({ articleId, files: req.files || [] });
    return articleId;
  });

  const articleId = await create();
  if (approvalStatus === 'pending') {
    await notifyAdminsOfPendingArticle({
      articleId,
      actorId: req.user.id,
      company: req.company,
    });
  }
  const row = await fetchArticleRow(articleId, req.user.id);
  res.status(201).json({ article: await mapArticle(row, req.user.id) });
});

app.patch(
  '/api/articles/:id',
  authRequired,
  upload.array('files', 5),
  async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid id' });
    const existing = await db
      .prepare(
        `SELECT a.*
         FROM articles a
         JOIN users u ON u.id = a.author_id
         WHERE a.id = ? AND ${orgKeySql('u')} = ?`,
      )
      .get(id, req.company);
    if (!existing) return res.status(404).json({ error: 'Article not found' });
    const isAuthor = Number(existing.author_id) === Number(req.user.id);
    if (!isAuthor) {
      return res.status(403).json({ error: 'Not allowed to edit this article' });
    }

    const titleRaw = req.body?.title;
    const title =
      titleRaw != null
        ? String(titleRaw).trim().slice(0, 160)
        : existing.title;
    const bodyInput = req.body?.body;
    let body = existing.body;
    if (bodyInput != null) {
      const normalized = normalizeBody(bodyInput);
      if (!normalized.plain) {
        return res.status(400).json({ error: 'Article body required' });
      }
      body = normalized.html;
    }
    if (!String(title || '').trim()) {
      return res.status(400).json({ error: 'Title required' });
    }
    const category =
      req.body?.category != null
        ? normalizeArticleCategory(req.body.category)
        : existing.category || 'Other';
    if (req.body?.category != null && !category) {
      return res.status(400).json({
        error: `Category required (${ARTICLE_CATEGORIES.join(', ')})`,
      });
    }
    const coverImage =
      req.body?.coverImage != null
        ? normalizeArticleCover(req.body.coverImage)
        : existing.cover_image;

    await db
      .prepare(
        `UPDATE articles
         SET title = ?, body = ?, category = ?, cover_image = ?,
             updated_at = datetime('now')
         WHERE id = ?`,
      )
      .run(title, body, category || existing.category, coverImage, id);

    if (req.files?.length) {
      await saveArticleAttachments({ articleId: id, files: req.files });
    }

    const row = await fetchArticleRow(id, req.user.id);
    res.json({ article: await mapArticle(row, req.user.id) });
  },
);

app.post('/api/articles/:id/like', authRequired, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await db
    .prepare(
      `SELECT a.*
       FROM articles a
       JOIN users u ON u.id = a.author_id
       WHERE a.id = ? AND ${orgKeySql('u')} = ?`,
    )
    .get(id, req.company);
  if (!existing) return res.status(404).json({ error: 'Article not found' });
  if (!isPubliclyVisibleApproval(articleApprovalStatus(existing))) {
    return res.status(403).json({ error: 'Article is not published yet' });
  }

  const mine = await db
    .prepare(
      `SELECT 1 AS ok FROM article_likes WHERE article_id = ? AND user_id = ?`,
    )
    .get(id, req.user.id);

  if (mine) {
    await db
      .prepare(`DELETE FROM article_likes WHERE article_id = ? AND user_id = ?`)
      .run(id, req.user.id);
    await db
      .prepare(
        db.driver === 'postgres' || db.driver === 'mysql'
          ? `UPDATE articles SET likes = GREATEST(COALESCE(likes, 0) - 1, 0) WHERE id = ?`
          : `UPDATE articles SET likes = MAX(COALESCE(likes, 0) - 1, 0) WHERE id = ?`,
      )
      .run(id);
  } else {
    await db
      .prepare(`INSERT INTO article_likes (user_id, article_id) VALUES (?, ?)`)
      .run(req.user.id, id);
    await db
      .prepare(`UPDATE articles SET likes = COALESCE(likes, 0) + 1 WHERE id = ?`)
      .run(id);
  }

  const row = await fetchArticleRow(id, req.user.id);
  res.json({ article: await mapArticle(row, req.user.id) });
});

app.post('/api/articles/:id/bookmark', authRequired, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await db
    .prepare(
      `SELECT a.*
       FROM articles a
       JOIN users u ON u.id = a.author_id
       WHERE a.id = ? AND ${orgKeySql('u')} = ?`,
    )
    .get(id, req.company);
  if (!existing) return res.status(404).json({ error: 'Article not found' });
  if (!isPubliclyVisibleApproval(articleApprovalStatus(existing))) {
    return res.status(403).json({ error: 'Article is not published yet' });
  }

  const mine = await db
    .prepare(
      `SELECT 1 AS ok FROM article_bookmarks WHERE article_id = ? AND user_id = ?`,
    )
    .get(id, req.user.id);

  if (mine) {
    await db
      .prepare(
        `DELETE FROM article_bookmarks WHERE article_id = ? AND user_id = ?`,
      )
      .run(id, req.user.id);
  } else {
    await db
      .prepare(
        `INSERT INTO article_bookmarks (user_id, article_id) VALUES (?, ?)`,
      )
      .run(req.user.id, id);
  }

  const row = await fetchArticleRow(id, req.user.id);
  res.json({ article: await mapArticle(row, req.user.id) });
});

app.get('/api/articles/:id/download', authRequired, async (req, res) => {
  const id = Number(req.params.id);
  const owned = await db
    .prepare(
      `SELECT a.id, a.author_id, a.approval_status
       FROM articles a
       JOIN users u ON u.id = a.author_id
       WHERE a.id = ? AND ${orgKeySql('u')} = ?`,
    )
    .get(id, req.company);
  if (!owned) return res.status(404).json({ error: 'Article not found' });
  if (
    !isPubliclyVisibleApproval(articleApprovalStatus(owned)) &&
    !canViewUnapproved(owned, req.user)
  ) {
    return res.status(404).json({ error: 'Article not found' });
  }
  const row = await fetchArticleRow(id, req.user.id);
  if (!row) return res.status(404).json({ error: 'Article not found' });
  const article = await mapArticle(row, req.user.id);
  const plain = plainTextFromHtml(article.body);
  const lines = [
    article.title,
    `Category: ${article.category}`,
    `Author: ${article.author.displayName}`,
    `Date: ${article.createdAt}`,
    `Views: ${article.views}  Likes: ${article.likes}`,
    '',
    plain,
  ];
  const filename = `${String(article.title)
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80) || 'article'}.txt`;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${filename}"`,
  );
  res.send(lines.join('\n'));
});

app.delete('/api/articles/:id', authRequired, async (req, res) => {
  const id = Number(req.params.id);
  const row = await db
    .prepare(
      `SELECT a.*
       FROM articles a
       JOIN users u ON u.id = a.author_id
       WHERE a.id = ? AND ${orgKeySql('u')} = ?`,
    )
    .get(id, req.company);
  if (!row) return res.status(404).json({ error: 'Article not found' });
  if (
    Number(row.author_id) !== Number(req.user.id) &&
    req.user.role !== 'admin'
  ) {
    return res.status(403).json({ error: 'Not allowed to delete this article' });
  }
  await db.prepare('DELETE FROM article_attachments WHERE article_id = ?').run(id);
  await db.prepare('DELETE FROM article_likes WHERE article_id = ?').run(id);
  await db.prepare('DELETE FROM article_bookmarks WHERE article_id = ?').run(id);
  await db.prepare('DELETE FROM articles WHERE id = ?').run(id);
  res.json({ ok: true });
});

app.get('/api/admin/approvals', authRequired, adminRequired, async (_req, res) => {
  // Discussions publish immediately — Approvals is articles-only.
  const pendingArticles = await Promise.all(
    (
      await db
        .prepare(
          `${articleSelectSql(_req.user.id)}
           WHERE COALESCE(a.approval_status, 'approved') = 'pending'
             AND ${orgKeySql('u')} = ?
           ORDER BY a.created_at ASC`,
        )
        .all(_req.company)
    ).map((row) => mapArticle(row, _req.user.id, { includeAttachments: false })),
  );
  res.json({
    posts: [],
    articles: pendingArticles,
    pendingCount: pendingArticles.length,
  });
});

app.post(
  '/api/admin/approvals/posts/:id',
  authRequired,
  adminRequired,
  async (req, res) => {
    const id = Number(req.params.id);
    const decision = String(req.body?.decision || req.body?.status || '')
      .trim()
      .toLowerCase();
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid id' });
    if (decision !== 'approved' && decision !== 'rejected') {
      return res.status(400).json({ error: 'decision must be approved or rejected' });
    }
    const existing = await loadPostRow(id, req.company);
    if (!existing) return res.status(404).json({ error: 'Post not found' });
    if (postApprovalStatus(existing) !== 'pending') {
      return res.status(400).json({ error: 'Post is not pending approval' });
    }

    await db
      .prepare(
        `UPDATE posts SET approval_status = ?, updated_at = datetime('now') WHERE id = ?`,
      )
      .run(decision, id);

    if (decision === 'approved') {
      const mentioned = (
        await db
          .prepare(
            `SELECT mentioned_user_id AS id FROM mentions WHERE post_id = ?`,
          )
          .all(id)
      ).map((m) => ({ userId: m.id, id: m.id }));
      if (mentioned.length) {
        await notifyMentions({
          mentionedUsers: mentioned,
          postId: id,
          actorId: existing.author_id,
        });
      }
    }

    const row = await db
      .prepare(
        `SELECT p.*,
                u.email AS author_email,
                u.display_name AS author_display_name,
                u.role AS author_role,
                u.avatar_path AS author_avatar_path,
                (SELECT COUNT(*) FROM replies r WHERE r.post_id = p.id) AS reply_count
         FROM posts p
         JOIN users u ON u.id = p.author_id
         WHERE p.id = ?`,
      )
      .get(id);
    res.json({ post: await mapPost(row, req.user.id) });
  },
);

app.post(
  '/api/admin/approvals/articles/:id',
  authRequired,
  adminRequired,
  async (req, res) => {
    const id = Number(req.params.id);
    const decision = String(req.body?.decision || req.body?.status || '')
      .trim()
      .toLowerCase();
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid id' });
    if (decision !== 'approved' && decision !== 'rejected') {
      return res.status(400).json({ error: 'decision must be approved or rejected' });
    }
    const existing = await db
      .prepare(
        `SELECT a.*
         FROM articles a
         JOIN users u ON u.id = a.author_id
         WHERE a.id = ? AND ${orgKeySql('u')} = ?`,
      )
      .get(id, req.company);
    if (!existing) return res.status(404).json({ error: 'Article not found' });
    if (articleApprovalStatus(existing) !== 'pending') {
      return res.status(400).json({ error: 'Article is not pending approval' });
    }

    await db
      .prepare(
        `UPDATE articles
         SET approval_status = ?, updated_at = datetime('now')
         WHERE id = ?`,
      )
      .run(decision, id);

    const row = await fetchArticleRow(id, req.user.id);
    res.json({ article: await mapArticle(row, req.user.id) });
  },
);

app.get('/api/rewards', authRequired, async (req, res) => {
  const counts = await loadRewardCounts(req.user.id);
  const breakdown = buildRewardBreakdown(counts);
  const totalPoints = breakdown.reduce((sum, row) => sum + row.points, 0);

  res.json({
    totalPoints,
    breakdown,
    rules: [
      `Start a discussion: +${REWARD_POINTS.discussion} pts`,
      `Post a reply: +${REWARD_POINTS.reply} pts`,
      `Reply marked Helpful: +${REWARD_POINTS.helpful} pts`,
      `Publish an article/blog: +${REWARD_POINTS.article} pts`,
      'Likes (hearts) are for warmth and do not award points.',
    ],
  });
});

app.get('/api/rewards/:key', authRequired, async (req, res) => {
  const key = String(req.params.key || '').trim();
  const counts = await loadRewardCounts(req.user.id);
  const row = buildRewardBreakdown(counts).find((entry) => entry.key === key);
  if (!row) return res.status(404).json({ error: 'Reward line not found' });

  const items = await loadRewardItems(req.user.id, key);
  res.json({
    key: row.key,
    label: row.label,
    count: row.count,
    pointsEach: row.pointsEach,
    points: row.points,
    items: items || [],
  });
});

app.use((err, _req, res, _next) => {
  console.error(err);
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: err.message });
  }
  res.status(500).json({ error: 'Internal server error' });
});

if (fs.existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(CLIENT_DIST, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`Discussions App API listening on http://localhost:${PORT}`);
  console.log(`Database storage: ${db.driver}`);
});
