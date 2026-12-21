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

/** @param {AppsubsLimitsJson} payload */
export function stringifyAppsubsLimitsJson(payload) {
  const obj = {};
  for (const k of KEYS) obj[k] = num(payload[k], 0);
  return JSON.stringify(obj);
}