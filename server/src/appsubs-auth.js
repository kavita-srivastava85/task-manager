import db from './db.js';
import { verifyPassword } from './auth.js';
import { discussionsAppId } from './appLaunch.js';
import {
  findAppsubsForSubscriberEmail,
  reconcileUsageForPrimary,
  subscriptionEnforced,
  validateSubscriptionForUser,
} from './subscription.js';

async function findAppsubsForLogin(subscriberEmail) {
  if (!subscriptionEnforced()) return null;
  return findAppsubsForSubscriberEmail(subscriberEmail);
}

/**
 * First App Zone login: no local `users` row yet — validate subscription + portal password via appsubs, then create primary user.
 * @returns {Promise<{ user: object } | { error: { status: number; message: string; code?: string; isPrimary?: boolean; upgradeUrl?: string } } | null>}
 */
export async function provisionFirstTimeAppZoneUser(email, plainPassword) {
  if (!plainPassword) return null;

  const normalized = String(email || '')
    .trim()
    .toLowerCase();
  if (!normalized) return null;

  const existing = await db
    .prepare('SELECT id FROM users WHERE email = ?')
    .get(normalized);
  if (existing) return null;

  const appsubs = await findAppsubsForLogin(normalized);
  if (!appsubs) {
    return null;
  }

  const provisional = { email: normalized, primary_user: normalized };
  const sub = await validateSubscriptionForUser(provisional);
  if (!sub.ok) {
    return {
      error: {
        status: 403,
        message: sub.message,
        code: sub.code,
        isPrimary: true,
        upgradeUrl: sub.upgradeUrl,
      },
    };
  }

  const portalHash = appsubs.password ? String(appsubs.password).trim() : '';
  if (!portalHash) {
    return {
      error: {
        status: 503,
        message:
          'Your App Zone password is not available for this app yet. Sign in to App Zone once, or ask an administrator to refresh subscription sync.',
        code: 'APPSUBS_PASSWORD_MISSING',
        isPrimary: true,
      },
    };
  }

  if (!verifyPassword(plainPassword, portalHash)) {
    return null;
  }

  const displayName = normalized.split('@')[0] || 'Admin';
  const result = await db
    .prepare(
      `INSERT INTO users (email, password_hash, role, display_name, primary_user)
       VALUES (?, ?, 'admin', ?, ?)`,
    )
    .run(normalized, portalHash, displayName, normalized);

  await reconcileUsageForPrimary(normalized);

  const user = await db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(result.lastInsertRowid);

  return { user };
}

/**
 * Existing local user but password mismatch — re-check App Zone hash in appsubs (portal password change).
 */
export async function syncLocalUserPasswordFromAppsubs(email, plainPassword) {
  if (!plainPassword || !subscriptionEnforced()) return null;

  const normalized = String(email || '')
    .trim()
    .toLowerCase();
  const user = await db.prepare('SELECT * FROM users WHERE email = ?').get(normalized);
  if (!user || verifyPassword(plainPassword, user.password_hash)) {
    return user ? { user } : null;
  }

  const appsubs = await findAppsubsForLogin(normalized);
  if (!appsubs?.password) return null;

  const portalHash = String(appsubs.password).trim();
  if (!portalHash || !verifyPassword(plainPassword, portalHash)) return null;

  const provisional = {
    email: normalized,
    primary_user: user.primary_user || normalized,
  };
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

  await db
    .prepare(`UPDATE users SET password_hash = ? WHERE id = ?`)
    .run(portalHash, user.id);

  const updated = await db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  return { user: updated };
}