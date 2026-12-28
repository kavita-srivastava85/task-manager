import db from './db.js';
import {
  buildUsageJson,
  parseEntitlementsJson,
  validateUsageAgainstEntitlements,
} from './appsubs-limits.js';
import { discussionsAppId } from './appLaunch.js';
import { mirrorUsageJsonToAppZone } from './appsubs-appzone-mirror.js';

export function subscriptionEnforced() {
  return db.driver === 'mysql';
}

function appZoneUpgradeUrl() {
  const explicit = String(process.env.APP_ZONE_UPGRADE_URL || '').trim();
  if (explicit) return explicit;
  const origin = String(process.env.APP_ZONE_ORIGIN || '').trim();
  if (origin) return `${origin.replace(/\/$/, '')}/apps/discussions-app`;
  return 'https://invoquesttechnologies.com/apps/discussions-app';
}

function normalizeSubscriptionStatus(raw, periodEnd) {
  const s = String(raw || '').toLowerCase();
  if (s === 'active' || s === 'trialing') {
    if (periodEnd && new Date(periodEnd).getTime() < Date.now()) return 'expired';
    return s === 'trialing' ? 'trialing' : 'active';
  }
  if (s === 'past_due') return 'past_due';
  if (s === 'canceled' || s === 'cancelled') return 'cancelled';
  if (s === 'suspended') return 'suspended';
  if (s === 'expired') return 'expired';
  if (periodEnd && new Date(periodEnd).getTime() < Date.now()) return 'expired';
  return 'none';
}

function isActiveStatus(status) {
  return status === 'active' || status === 'trialing';
}

export function primaryLoginForUser(user) {
  const email = String(user?.email || '')
    .trim()
    .toLowerCase();
  const primary = String(user?.primary_user || '')
    .trim()
    .toLowerCase();
  return primary || email;
}

export function isPrimaryUser(user) {
  const email = String(user?.email || '')
    .trim()
    .toLowerCase();
  const primary = primaryLoginForUser(user);
  return Boolean(email && primary === email);
}

export async function findAppsubsForPrimaryLogin(primaryLogin) {
  const login = String(primaryLogin || '')
    .trim()
    .toLowerCase();
  if (!login) return null;
  const appId = discussionsAppId();
  const row = await db
    .prepare(
      `SELECT id, appid, status, subsenddate, subsstartdate,
              entitlementsjson, usagejson, planname, email, password,
              user AS subscriber
       FROM appsubs
       WHERE appid = ?
         AND (
           LOWER(email) = ?
           OR LOWER(\`user\`) = ?
           OR LOWER(portaluserid) = ?
         )
       ORDER BY id DESC
       LIMIT 1`,
    )
    .get(appId, login, login, login);
  return row || null;
}

export async function countUsersUnderPrimary(primaryLogin) {
  const login = String(primaryLogin || '')
    .trim()
    .toLowerCase();
  const row = await db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN role = 'admin' THEN 1 ELSE 0 END) AS admins
       FROM users
       WHERE LOWER(primary_user) = ?`,
    )
    .get(login);
  return {
    total: Number(row?.total || 0),
    admins: Number(row?.admins || 0),
  };
}

export async function metersFromUserTable(primaryLogin) {
  const counts = await countUsersUnderPrimary(primaryLogin);
  return { maxUsers: counts.total, maxAdmins: counts.admins };
}

/**
 * Write usagejson locally and mirror it to App Zone.
 * Usage that does not match `options.entitlements` is rejected and not written.
 */
export async function saveUsageJson(appsubsId, usage, options = {}) {
  const check = validateUsageAgainstEntitlements(usage, options.entitlements);
  if (!check.ok) {
    console.warn(`[appsubs] usagejson not saved for appsubs ${appsubsId}: ${check.message}`);
    return check;
  }
  const json = JSON.stringify(buildUsageJson(options.entitlements, usage));
  await db
    .prepare(`UPDATE appsubs SET usagejson = ? WHERE id = ?`)
    .run(json, appsubsId);

  const primaryLogin =
    options.primaryLogin != null && String(options.primaryLogin).trim()
      ? String(options.primaryLogin).trim().toLowerCase()
      : await primaryLoginForAppsubsId(appsubsId);

  if (primaryLogin) {
    const strict =
      String(process.env.APPSUBS_USAGE_MIRROR_STRICT || '').trim().toLowerCase() ===
      'true';
    try {
      const mirror = await mirrorUsageJsonToAppZone({
        primaryLogin,
        usageJson: json,
      });
      if (strict && mirror.ok !== true && !mirror.skipped) {
        throw new Error(
          `App Zone usagejson mirror failed (${mirror.reason || 'unknown'})`,
        );
      }
    } catch (err) {
      console.error('[appsubs] App Zone usagejson mirror error:', err.message);
      if (strict) throw err;
    }
  }
  return { ok: true, usageJson: json };
}

async function primaryLoginForAppsubsId(appsubsId) {
  const row = await db
    .prepare(
      `SELECT email, \`user\` AS subscriber FROM appsubs WHERE id = ? LIMIT 1`,
    )
    .get(appsubsId);
  if (!row) return null;
  const email = String(row.email || row.subscriber || '')
    .trim()
    .toLowerCase();
  return email || null;
}

/** @returns {Promise<{ ok: true } | { ok: false; code: string; message: string; upgradeUrl?: string; isPrimary?: boolean }>} */
export async function validateSubscriptionForUser(user) {
  if (!subscriptionEnforced()) return { ok: true };

  const primaryLogin = primaryLoginForUser(user);
  const appsubs = await findAppsubsForPrimaryLogin(primaryLogin);
  if (!appsubs) {
    const isPrimary = isPrimaryUser(user);
    return {
      ok: false,
      code: 'SUBSCRIPTION_MISSING',
      isPrimary,
      upgradeUrl: isPrimary ? appZoneUpgradeUrl() : undefined,
      message: isPrimary
        ? 'No active subscription was found for your account. Subscribe or renew through App Zone to continue.'
        : 'Your organization does not have an active subscription. Contact your administrator (primary account holder).',
    };
  }

  const status = normalizeSubscriptionStatus(appsubs.status, appsubs.subsenddate);
  if (!isActiveStatus(status)) {
    const isPrimary = isPrimaryUser(user);
    return {
      ok: false,
      code: 'SUBSCRIPTION_INACTIVE',
      isPrimary,
      upgradeUrl: isPrimary ? appZoneUpgradeUrl() : undefined,
      message: isPrimary
        ? status === 'none'
          ? 'You have no active subscriptions. Please subscribe or renew through App Zone.'
          : `Your subscription is ${status}. Please subscribe or renew through App Zone to regain access.`
        : 'Your subscription is inactive. Access is managed by your administrator — contact your primary account holder.',
    };
  }

  const entitlements = parseEntitlementsJson(appsubs.entitlementsjson);
  if (!entitlements) {
    const isPrimary = isPrimaryUser(user);
    return {
      ok: false,
      code: 'SUBSCRIPTION_INVALID',
      isPrimary,
      message: isPrimary
        ? 'Subscription entitlements are missing or invalid. Renew your plan through App Zone.'
        : 'Your subscription is unavailable. Contact your administrator (primary account holder).',
      upgradeUrl: isPrimary ? appZoneUpgradeUrl() : undefined,
    };
  }

  return { ok: true };
}

/**
 * Lock appsubs and verify another user (and optional admin seat) fits plan limits.
 * Call inside a DB transaction immediately before INSERT.
 * @param {{ primaryLogin: string; extraUsers?: number; extraAdmins?: number }} params
 */
export async function assertSeatAvailable(params) {
  const primaryLogin = String(params.primaryLogin || '')
    .trim()
    .toLowerCase();
  const extraUsers = Number(params.extraUsers ?? 1);
  const extraAdmins = Number(params.extraAdmins ?? 0);

  if (!subscriptionEnforced()) {
    return { ok: true, skipped: true };
  }

  const appId = discussionsAppId();
  const lock =
    db.driver === 'mysql' ? ' FOR UPDATE' : '';
  const row = await db
    .prepare(
      `SELECT id, entitlementsjson, status, subsenddate
       FROM appsubs
       WHERE appid = ?
         AND (LOWER(email) = ? OR LOWER(\`user\`) = ?)
       ORDER BY id DESC
       LIMIT 1${lock}`,
    )
    .get(appId, primaryLogin, primaryLogin);

  if (!row) {
    return {
      ok: false,
      code: 'SUBSCRIPTION_MISSING',
      message:
        'No subscription record found for this organization. Subscribe through App Zone first.',
    };
  }

  const status = normalizeSubscriptionStatus(row.status, row.subsenddate);
  if (!isActiveStatus(status)) {
    return {
      ok: false,
      code: 'SUBSCRIPTION_INACTIVE',
      message:
        'The subscription is inactive. Renew through App Zone before adding users.',
    };
  }

  const entitlements = parseEntitlementsJson(row.entitlementsjson);
  if (!entitlements) {
    return {
      ok: false,
      code: 'SUBSCRIPTION_INVALID',
      message: 'Subscription entitlements are invalid. Contact support.',
    };
  }

  const meters = await metersFromUserTable(primaryLogin);
  const projected = buildUsageJson(entitlements, {
    maxUsers: meters.maxUsers + extraUsers,
    maxAdmins: meters.maxAdmins + extraAdmins,
  });
  const limitKeys = extraAdmins > 0 ? ['maxUsers', 'maxAdmins'] : ['maxUsers'];
  const check = validateUsageAgainstEntitlements(projected, entitlements, {
    enforceLimits: true,
    limitKeys,
  });

  if (!check.ok && check.key === 'maxUsers') {
    return {
      ok: false,
      code: 'USER_LIMIT_REACHED',
      message: `You have reached the maximum of ${entitlements.maxUsers} users allowed on your plan. Upgrade your subscription through App Zone to add more.`,
      upgradeUrl: appZoneUpgradeUrl(),
    };
  }
  if (!check.ok && check.key === 'maxAdmins') {
    return {
      ok: false,
      code: 'ADMIN_LIMIT_REACHED',
      message: `You have reached the maximum of ${entitlements.maxAdmins} administrators allowed on your plan. Upgrade through App Zone.`,
      upgradeUrl: appZoneUpgradeUrl(),
    };
  }
  if (!check.ok) {
    return {
      ok: false,
      code: 'SUBSCRIPTION_INVALID',
      message: 'Subscription usage could not be checked. Contact support.',
    };
  }

  return { ok: true, appsubsId: row.id };
}

/** Reconcile usagejson from the live user table (e.g. after deletes). */
export async function reconcileUsageForPrimary(primaryLogin) {
  if (!subscriptionEnforced()) return;
  const login = String(primaryLogin || '')
    .trim()
    .toLowerCase();
  const appsubs = await findAppsubsForPrimaryLogin(login);
  if (!appsubs) return;
  const entitlements = parseEntitlementsJson(appsubs.entitlementsjson);
  if (!entitlements) {
    console.warn(`[appsubs] usagejson not reconciled for appsubs ${appsubs.id}: entitlements are missing or invalid.`);
    return;
  }
  const meters = await metersFromUserTable(login);
  await saveUsageJson(appsubs.id, buildUsageJson(entitlements, meters), {
    primaryLogin: login,
    entitlements,
  });
}

/** Rewrite stored usagejson when it no longer follows the entitlement JSON. */
export async function syncStaleUsageForUser(user) {
  if (!subscriptionEnforced()) return;
  const login = primaryLoginForUser(user);
  const appsubs = await findAppsubsForPrimaryLogin(login);
  const entitlements = parseEntitlementsJson(appsubs?.entitlementsjson);
  if (!entitlements) return;
  if (validateUsageAgainstEntitlements(appsubs.usagejson, entitlements).ok) return;
  await reconcileUsageForPrimary(login);
}

export async function findAppsubsForSubscriberEmail(email) {
  return findAppsubsForPrimaryLogin(email);
}