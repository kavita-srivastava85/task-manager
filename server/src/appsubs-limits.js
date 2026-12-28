/**
 * App Zone stores plan entitlements in `appsubs.entitlementsjson` as a flat
 * object of numeric limits, for example `{"maxAdmins":1}` (Basic) or
 * `{"maxAdmins":2,"maxUsers":4}` (Pro). `usagejson` uses the same keys.
 * @typedef {Record<string, number>} AppsubsLimitsJson
 */

function readObject(raw) {
  let json = raw;
  if (typeof raw === 'string') {
    if (!raw.trim()) return null;
    try {
      json = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
  return json;
}

function readLimit(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim()) {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Parse `entitlementsjson`. Returns the entitlement keys in their stored order,
 * or null when the JSON is missing, empty, or holds a non-numeric limit.
 * @returns {AppsubsLimitsJson | null}
 */
export function parseEntitlementsJson(raw) {
  const json = readObject(raw);
  if (!json) return null;
  const entries = Object.entries(json);
  if (!entries.length) return null;
  const limits = [];
  for (const [key, value] of entries) {
    const limit = readLimit(value);
    if (limit === null) return null;
    limits.push([key, limit]);
  }
  return Object.fromEntries(limits);
}

/** A limit of 0 or below means the plan does not cap that meter. */
export function limitIsEnforced(max) {
  return Number.isFinite(max) && max > 0;
}

/**
 * Build usage with exactly the entitlement keys, in the entitlement order.
 * Meters the app does not track are reported as 0.
 * @param {AppsubsLimitsJson} entitlements
 * @param {Record<string, number>} meters
 * @returns {AppsubsLimitsJson}
 */
export function buildUsageJson(entitlements, meters) {
  return Object.fromEntries(
    Object.keys(entitlements).map((key) => [
      key,
      Object.prototype.hasOwnProperty.call(meters, key) ? meters[key] : 0,
    ]),
  );
}

/**
 * Check usage JSON against the entitlement JSON it belongs to.
 * Usage must have the same keys and non-negative numeric values.
 * With `enforceLimits`, each enforced limit must also hold the usage.
 * @param {string | object} usageRaw
 * @param {AppsubsLimitsJson} entitlements
 * @param {{ enforceLimits?: boolean; limitKeys?: string[] }} [options]
 * @returns {{ ok: true } | { ok: false; code: string; key?: string; message: string }}
 */
export function validateUsageAgainstEntitlements(usageRaw, entitlements, options = {}) {
  if (!entitlements || !Object.keys(entitlements).length) {
    return { ok: false, code: 'ENTITLEMENTS_INVALID', message: 'Entitlements are missing or invalid.' };
  }
  const usage = readObject(usageRaw);
  if (!usage) {
    return { ok: false, code: 'USAGE_INVALID', message: 'Usage JSON is missing or invalid.' };
  }

  for (const key of Object.keys(usage)) {
    if (!Object.prototype.hasOwnProperty.call(entitlements, key)) {
      return { ok: false, code: 'USAGE_KEY_UNEXPECTED', key, message: `Usage key ${key} is not in the entitlements.` };
    }
  }

  for (const key of Object.keys(entitlements)) {
    if (!Object.prototype.hasOwnProperty.call(usage, key)) {
      return { ok: false, code: 'USAGE_KEY_MISSING', key, message: `Usage is missing entitlement key ${key}.` };
    }
    const value = usage[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      return { ok: false, code: 'USAGE_VALUE_INVALID', key, message: `Usage value for ${key} must be a non-negative number.` };
    }
  }

  if (options.enforceLimits) {
    const keys = options.limitKeys || Object.keys(entitlements);
    for (const key of keys) {
      if (!Object.prototype.hasOwnProperty.call(entitlements, key)) continue;
      const max = entitlements[key];
      if (limitIsEnforced(max) && usage[key] > max) {
        return { ok: false, code: 'USAGE_LIMIT_EXCEEDED', key, message: `Usage for ${key} exceeds the entitlement limit of ${max}.` };
      }
    }
  }

  return { ok: true };
}
