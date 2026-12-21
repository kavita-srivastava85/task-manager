import mysql from 'mysql2/promise';
import { discussionsAppId } from './appLaunch.js';
import { subscriptionEnforced } from './subscription.js';

/** @type {import('mysql2/promise').Pool | null} */
let appZonePool = null;

function parseMysqlUrl(urlString) {
  const parsed = new URL(urlString.replace(/^mysql:\/\//, 'http://'));
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, '')).split(
    '?',
  )[0];
  return {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 3306,
    user: decodeURIComponent(parsed.username || ''),
    password: decodeURIComponent(parsed.password || ''),
    database,
  };
}

function readAppZoneConfig() {
  const direct = String(process.env.APPZONE_DATABASE_URL || '').trim();
  if (/^mysql:\/\//i.test(direct)) {
    return parseMysqlUrl(direct);
  }

  const host = String(
    process.env.APPZONE_MYSQL_HOST || process.env.MYSQL_HOST || '',
  ).trim();
  const user = String(
    process.env.APPZONE_MYSQL_USER || process.env.MYSQL_USER || '',
  ).trim();
  const password =
    process.env.APPZONE_MYSQL_PASSWORD ?? process.env.MYSQL_PASSWORD ?? '';
  const database = String(
    process.env.APPZONE_MYSQL_DATABASE || 'appzone',
  ).trim();

  if (!host || !user || !database) return null;

  return {
    host,
    port: Number(process.env.APPZONE_MYSQL_PORT || process.env.MYSQL_PORT || 3306),
    user,
    password,
    database,
  };
}

function mysqlSslOption(host) {
  if (/rds\.amazonaws\.com$/i.test(host)) {
    return {
      rejectUnauthorized:
        String(process.env.MYSQL_SSL_REJECT_UNAUTHORIZED || '')
          .trim()
          .toLowerCase() === 'true',
    };
  }
  return undefined;
}

function getAppZonePool() {
  if (appZonePool) return appZonePool;
  const config = readAppZoneConfig();
  if (!config) return null;
  const ssl = mysqlSslOption(config.host);
  appZonePool = mysql.createPool({
    ...config,
    waitForConnections: true,
    connectionLimit: 3,
    charset: 'utf8mb4',
    ...(ssl ? { ssl } : {}),
  });
  return appZonePool;
}

export function appZoneUsageMirrorConfigured() {
  return subscriptionEnforced() && Boolean(getAppZonePool());
}

/**
 * Push `usagejson` to App Zone `appsubs` for the primary subscriber + catalog app id.
 * @param {{ primaryLogin: string; usageJson: string }} params
 */
export async function mirrorUsageJsonToAppZone(params) {
  if (!subscriptionEnforced()) return { ok: true, skipped: true };

  const pool = getAppZonePool();
  if (!pool) {
    console.warn(
      '[appsubs] App Zone usage mirror skipped: set APPZONE_DATABASE_URL or APPZONE_MYSQL_* (same RDS host, database appzone).',
    );
    return { ok: false, skipped: true, reason: 'not_configured' };
  }

  const primaryLogin = String(params.primaryLogin || '')
    .trim()
    .toLowerCase();
  const usageJson = String(params.usageJson ?? '');
  if (!primaryLogin) {
    return { ok: false, reason: 'missing_primary_login' };
  }

  const appId = discussionsAppId();
  const [rows] = await pool.query(
    `SELECT id FROM appsubs
     WHERE appid = ?
       AND (LOWER(email) = ? OR LOWER(\`user\`) = ?)
     ORDER BY id DESC
     LIMIT 1`,
    [appId, primaryLogin, primaryLogin],
  );

  const row = rows[0];
  if (!row) {
    console.warn(
      `[appsubs] No App Zone appsubs row for appid=${appId} primary=${primaryLogin}; usagejson not mirrored.`,
    );
    return { ok: false, reason: 'row_not_found' };
  }

  await pool.query(`UPDATE appsubs SET usagejson = ? WHERE id = ?`, [
    usageJson,
    row.id,
  ]);
  return { ok: true, appsubsId: row.id };
}