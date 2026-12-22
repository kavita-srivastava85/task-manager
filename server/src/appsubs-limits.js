/** @typedef {{ maxUsers: number; maxAdmins: number; maxDashboards: number; maxApiCalls: number; maxStorageBytes: number }} AppsubsLimitsJson */

const KEYS = [
  'maxUsers',
  'maxAdmins',
  'maxDashboards',
  'maxApiCalls',
  'maxStorageBytes',
];

function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** @returns {AppsubsLimitsJson} */
export function emptyAppsubsUsageJson() {
  return {
    maxUsers: 0,
    maxAdmins: 0,
    maxDashboards: 0,
    maxApiCalls: 0,
    maxStorageBytes: 0,
  };
}

/** Parse `entitlementsjson` or `usagejson`. */
export function parseAppsubsLimitsJson(raw) {
  if (!raw?.trim()) return null;
  try {
    const json = JSON.parse(raw);
    if (!json || typeof json !== 'object') return null;
    if (json.limits && typeof json.limits === 'object') {
      const lim = json.limits;
      return {
        maxUsers: num(lim.maxUsers, 0),
        maxAdmins: num(lim.maxAdmins, 0),
        maxDashboards: num(lim.maxDashboards, 0),
        maxApiCalls: num(lim.maxApiCalls, 0),
        maxStorageBytes: num(lim.maxStorageBytes, 0),
      };
    }
    if ('maxUsers' in json) {
      return {
        maxUsers: num(json.maxUsers, 0),
        maxAdmins: num(json.maxAdmins, 0),
        maxDashboards: num(json.maxDashboards, 0),
        maxApiCalls: num(json.maxApiCalls, 0),
        maxStorageBytes: num(json.maxStorageBytes, 0),
      };
    }
    return null;
  } catch {
    return null;
  }
}

/** Keys actually stored on an entitlements snapshot. Usage uses the same set. */
export function appsubsKeysPresent(raw) {
  if (!raw?.trim()) return [];
  try {
    const json = JSON.parse(raw);
    const source =
      json?.limits && typeof json.limits === 'object' ? json.limits : json;
    if (!source || typeof source !== 'object') return [];
    return KEYS.filter((key) => Object.prototype.hasOwnProperty.call(source, key));
  } catch {
    return [];
  }
}

/**
 * @param {AppsubsLimitsJson} payload
 * @param {string[] | null | undefined} onlyKeys
 */
export function stringifyAppsubsLimitsJson(payload, onlyKeys) {
  const keys = onlyKeys?.length ? onlyKeys.filter((key) => KEYS.includes(key)) : KEYS;
  const obj = {};
  for (const k of keys) obj[k] = num(payload[k], 0);
  return JSON.stringify(obj);
}