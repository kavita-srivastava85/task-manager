import db from './db.js';
import { verifyPassword } from './auth.js';
import { discussionsAppId } from './appLaunch.js';
import {
  reconcileUsageForPrimary,
  subscriptionEnforced,
  validateSubscriptionForUser,
} from './subscription.js';

async function findAppsubsWithPassword(subscriberEmail) {
  const login = String(subscriberEmail || '')
    .trim()
    .toLowerCase();
  if (!login) return null;

  if (!subscriptionEnforced()) return null;

  return db
    .prepare(
      `SELECT id, password, status, subsenddate, email, \`user\` AS subscriber
       FROM appsubs
       WHERE appid = ?
         AND (LOWER(email) = ? OR LOWER(\`user\`) = ?)
       ORDER BY id DESC
       LIMIT 1`,
    )
    .get(discussionsAppId(), login, login);
}

/**
 * Validate App Zone password from appsubs.password and provision/sync local primary user.
 * @returns {Promise<{ user: object } | { error: object } | null>}
 */
export async function authenticateSubscriberViaAppsubs(email, plainPassword) {
  if (!plainPassword) return null;

  const appsubs = await findAppsubsWithPassword(email);
  if (!appsubs?.password) return null;

  const hash = String(appsubs.password).trim();
  if (!hash || !verifyPassword(plainPassword, hash)) return null;

  const normalized = String(email).trim().toLowerCase();
  const provisional = { email: normalized, primary_user: normalized };
  const sub = await validateSubscriptionForUser(provisional);
  if (!sub.ok) {
    return {
      error: {
        status: 403,
        message: sub.message,
        code: sub.code,
        isPrimary: sub.isPrimary,
        upgradeUrl: sub.upgradeUrl,
      },
    };
  }

  let user = await db.prepare('SELECT * FROM users WHERE email = ?').get(normalized);

  if (!user) {
    const displayName = normalized.split('@')[0] || 'Admin';
    const result = await db
      .prepare(
        `INSERT INTO users (email, password_hash, role, display_name, primary_user)
         VALUES (?, ?, 'admin', ?, ?)`,
      )
      .run(normalized, hash, displayName, normalized);
    await reconcileUsageForPrimary(normalized);
    user = await db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(result.lastInsertRowid);
  } else if (!verifyPassword(plainPassword, user.password_hash)) {
    await db
      .prepare(`UPDATE users SET password_hash = ? WHERE id = ?`)
      .run(hash, user.id);
    user = await db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  }

  return { user };
}