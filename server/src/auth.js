import 'dotenv/config';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import db from './db.js';
import {
  primaryLoginForUser,
  validateSubscriptionForUser,
} from './subscription.js';

const WEAK_JWT_SECRETS = new Set([
  'dev-insecure-secret',
  'change-me-to-a-long-random-string',
  'secret',
  'jwt-secret',
]);

function makeEphemeralJwtSecret(reason) {
  // Process-local random secret. Sessions reset on restart until a strong
  // JWT_SECRET is bound in the environment.
  const ephemeral = crypto.randomBytes(48).toString('hex');
  console.warn(
    `${reason} Using an ephemeral in-memory JWT secret for this process only. Set JWT_SECRET to a strong random value (≥32 characters) for stable sessions across restarts.`,
  );
  return ephemeral;
}

function resolveJwtSecret() {
  const secret = String(process.env.JWT_SECRET || '').trim();
  if (!secret) {
    return makeEphemeralJwtSecret('JWT_SECRET is unset.');
  }
  if (secret.length < 32 || WEAK_JWT_SECRETS.has(secret)) {
    // Do not crash boot (e.g. Render with a short/placeholder secret). Strong
    // secrets still win when set correctly.
    return makeEphemeralJwtSecret(
      'JWT_SECRET is missing, too short, or a known weak placeholder.',
    );
  }
  return secret;
}

const JWT_SECRET = resolveJwtSecret();
const TOKEN_TTL = '7d';

export function hashPassword(password) {
  return bcrypt.hashSync(password, 10);
}

export function verifyPassword(password, hash) {
  return bcrypt.compareSync(password, hash);
}

export function signToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: TOKEN_TTL },
  );
}

export async function authRequired(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
  const user = await db
    .prepare(
      `SELECT id, email, role, display_name, created_at, avatar_path,
              first_name, last_name, primary_user
       FROM users WHERE id = ?`,
    )
    .get(payload.sub);
  if (!user) {
    return res.status(401).json({ error: 'User no longer exists' });
  }
  const sub = await validateSubscriptionForUser(user);
  if (!sub.ok) {
    return res.status(403).json({
      error: sub.message,
      code: sub.code,
      isPrimary: sub.isPrimary,
      upgradeUrl: sub.upgradeUrl,
    });
  }
  if (!String(user.primary_user || '').trim()) {
    const company = primaryLoginForUser(user);
    await db
      .prepare(`UPDATE users SET primary_user = ? WHERE id = ?`)
      .run(company, user.id);
    user.primary_user = company;
  }
  req.user = user;
  req.company = primaryLoginForUser(user);
  next();
}

export function adminRequired(req, res, next) {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

export function splitDisplayName(displayName = '') {
  const raw = String(displayName || '').trim().replace(/\s+/g, ' ');
  if (!raw) return { firstName: '', lastName: '' };
  const space = raw.indexOf(' ');
  if (space < 0) return { firstName: raw, lastName: '' };
  return {
    firstName: raw.slice(0, space),
    lastName: raw.slice(space + 1).trim(),
  };
}

export function composeDisplayName(firstName, lastName) {
  return [String(firstName || '').trim(), String(lastName || '').trim()]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function publicUser(row) {
  if (!row) return null;
  const firstName =
    row.first_name != null && String(row.first_name).trim()
      ? String(row.first_name).trim()
      : splitDisplayName(row.display_name).firstName;
  const lastName =
    row.last_name != null && String(row.last_name).trim()
      ? String(row.last_name).trim()
      : splitDisplayName(row.display_name).lastName;
  const displayName =
    composeDisplayName(firstName, lastName) || row.display_name || '';
  const primaryUser =
    row.primary_user != null && String(row.primary_user).trim()
      ? String(row.primary_user).trim().toLowerCase()
      : String(row.email || '').trim().toLowerCase();
  const email = String(row.email || '').trim().toLowerCase();
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    displayName,
    firstName,
    lastName,
    primaryUser,
    isPrimaryUser: Boolean(email && primaryUser === email),
    createdAt: row.created_at,
    avatarUrl: row.avatar_path ? `/api/users/${row.id}/avatar` : null,
  };
}
