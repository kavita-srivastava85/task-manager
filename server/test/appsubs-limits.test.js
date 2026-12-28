import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUsageJson,
  parseEntitlementsJson,
  validateUsageAgainstEntitlements,
} from '../src/appsubs-limits.js';

const BASIC = '{"maxAdmins":1}';
const PRO = '{"maxAdmins":2,"maxUsers":4}';

test('parses the Basic and Pro entitlement JSON', () => {
  assert.deepEqual(parseEntitlementsJson(BASIC), { maxAdmins: 1 });
  assert.deepEqual(parseEntitlementsJson(PRO), { maxAdmins: 2, maxUsers: 4 });
  assert.deepEqual(parseEntitlementsJson({ maxAdmins: '3' }), { maxAdmins: 3 });
});

test('rejects missing or malformed entitlement JSON', () => {
  for (const raw of [
    null,
    undefined,
    '',
    '   ',
    '{not json',
    '[]',
    '42',
    'null',
    '{}',
    '{"maxAdmins":"many"}',
    '{"maxAdmins":null}',
    '{"maxAdmins":true}',
    '{"maxAdmins":""}',
    '{"limits":{"maxUsers":4}}',
  ]) {
    assert.equal(parseEntitlementsJson(raw), null, `expected ${raw} to be rejected`);
  }
});

test('builds usage with only the entitlement keys, in the same order', () => {
  const meters = { maxUsers: 3, maxAdmins: 1 };
  assert.equal(
    JSON.stringify(buildUsageJson(parseEntitlementsJson(BASIC), meters)),
    '{"maxAdmins":1}',
  );
  assert.equal(
    JSON.stringify(buildUsageJson(parseEntitlementsJson(PRO), meters)),
    '{"maxAdmins":1,"maxUsers":3}',
  );
  assert.deepEqual(buildUsageJson({ maxStorageBytes: 100 }, meters), { maxStorageBytes: 0 });
});

test('accepts usage that follows the entitlement JSON', () => {
  const pro = parseEntitlementsJson(PRO);
  assert.deepEqual(validateUsageAgainstEntitlements('{"maxAdmins":1,"maxUsers":4}', pro), { ok: true });
  assert.deepEqual(
    validateUsageAgainstEntitlements({ maxAdmins: 2, maxUsers: 4 }, pro, { enforceLimits: true }),
    { ok: true },
  );
  assert.deepEqual(
    validateUsageAgainstEntitlements({ maxAdmins: 9 }, { maxAdmins: 0 }, { enforceLimits: true }),
    { ok: true },
  );
});

test('rejects usage that does not follow the entitlement JSON', () => {
  const basic = parseEntitlementsJson(BASIC);
  const pro = parseEntitlementsJson(PRO);
  const cases = [
    [{ maxUsers: 2, maxAdmins: 1 }, basic, 'USAGE_KEY_UNEXPECTED'],
    [{ maxAdmins: 1 }, pro, 'USAGE_KEY_MISSING'],
    [{ maxAdmins: -1 }, basic, 'USAGE_VALUE_INVALID'],
    [{ maxAdmins: '1' }, basic, 'USAGE_VALUE_INVALID'],
    [{ maxAdmins: Number.NaN }, basic, 'USAGE_VALUE_INVALID'],
    ['nope', basic, 'USAGE_INVALID'],
    [null, basic, 'USAGE_INVALID'],
    [{ maxAdmins: 1 }, null, 'ENTITLEMENTS_INVALID'],
  ];
  for (const [usage, entitlements, code] of cases) {
    assert.equal(validateUsageAgainstEntitlements(usage, entitlements).code, code);
  }
});

test('rejects usage above an enforced entitlement limit', () => {
  const pro = parseEntitlementsJson(PRO);
  const result = validateUsageAgainstEntitlements({ maxAdmins: 1, maxUsers: 5 }, pro, {
    enforceLimits: true,
  });
  assert.equal(result.code, 'USAGE_LIMIT_EXCEEDED');
  assert.equal(result.key, 'maxUsers');
});
