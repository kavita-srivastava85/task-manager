import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

for (const key of Object.keys(process.env)) {
  if (/^(MYSQL_|APPZONE_|DATABASE_URL|APPSUBS_)/.test(key)) delete process.env[key];
}
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'appsubs-test-'));
process.env.DATA_DIR = dataDir;

const { default: db } = await import('../src/db.js');
const {
  assertSeatAvailable,
  reconcileUsageForPrimary,
  saveUsageJson,
  syncStaleUsageForUser,
  validateSubscriptionForUser,
} = await import('../src/subscription.js');

const owner = { email: 'owner@example.com', primary_user: 'owner@example.com' };
let row;
let users;
let writes;

// Stand in for the MySQL appsubs and users tables.
db.driver = 'mysql';
db.prepare = (sql) => ({
  get: async () => {
    if (sql.includes('FROM users')) return { total: users.total, admins: users.admins };
    if (sql.includes('FROM appsubs')) return row;
    throw new Error(`Unexpected query: ${sql}`);
  },
  run: async (json) => {
    if (!sql.includes('UPDATE appsubs SET usagejson')) throw new Error(`Unexpected write: ${sql}`);
    writes.push(json);
    row.usagejson = json;
  },
});
console.warn = () => {};

beforeEach(() => {
  row = {
    id: 1,
    appid: 'APP000024',
    status: 'active',
    subsenddate: null,
    entitlementsjson: '{"maxAdmins":1}',
    usagejson: '{"maxUsers":2,"maxAdmins":1}',
    email: owner.email,
  };
  users = { total: 2, admins: 1 };
  writes = [];
});

after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

test('login validation accepts Basic and Pro entitlements', async () => {
  assert.deepEqual(await validateSubscriptionForUser(owner), { ok: true });
  row.status = 'trialing';
  row.entitlementsjson = '{"maxAdmins":2,"maxUsers":4}';
  assert.deepEqual(await validateSubscriptionForUser(owner), { ok: true });
});

test('login validation rejects invalid entitlements and inactive plans', async () => {
  row.entitlementsjson = '{}';
  assert.equal((await validateSubscriptionForUser(owner)).code, 'SUBSCRIPTION_INVALID');
  row.entitlementsjson = '{"maxAdmins":1}';
  row.status = 'canceled';
  assert.equal((await validateSubscriptionForUser(owner)).code, 'SUBSCRIPTION_INACTIVE');
});

test('reconcile pushes usage that follows the entitlement JSON', async () => {
  await reconcileUsageForPrimary(owner.email);
  row.entitlementsjson = '{"maxAdmins":2,"maxUsers":4}';
  await reconcileUsageForPrimary(owner.email);
  assert.deepEqual(writes, ['{"maxAdmins":1}', '{"maxAdmins":1,"maxUsers":2}']);
});

test('reconcile and save push nothing for invalid JSON', async () => {
  row.entitlementsjson = 'broken';
  await reconcileUsageForPrimary(owner.email);
  const result = await saveUsageJson(1, { maxUsers: 2, maxAdmins: 1 }, {
    entitlements: { maxAdmins: 1 },
  });
  assert.equal(result.code, 'USAGE_KEY_UNEXPECTED');
  assert.deepEqual(writes, []);
});

test('sign-in sync rewrites only stale usage', async () => {
  await syncStaleUsageForUser(owner);
  await syncStaleUsageForUser(owner);
  assert.deepEqual(writes, ['{"maxAdmins":1}']);
});

test('seat checks enforce the limits present in the entitlement JSON', async () => {
  const primaryLogin = owner.email;
  assert.equal((await assertSeatAvailable({ primaryLogin })).ok, true);
  assert.equal(
    (await assertSeatAvailable({ primaryLogin, extraUsers: 0, extraAdmins: 1 })).code,
    'ADMIN_LIMIT_REACHED',
  );

  row.entitlementsjson = '{"maxAdmins":2,"maxUsers":4}';
  assert.equal((await assertSeatAvailable({ primaryLogin, extraUsers: 0, extraAdmins: 1 })).ok, true);
  users.total = 4;
  assert.equal((await assertSeatAvailable({ primaryLogin })).code, 'USER_LIMIT_REACHED');

  row.entitlementsjson = null;
  assert.equal((await assertSeatAvailable({ primaryLogin })).code, 'SUBSCRIPTION_INVALID');
});

test('Basic allows any number of users and caps only admins', async () => {
  const primaryLogin = owner.email;
  row.entitlementsjson = '{"maxAdmins":2}';
  users = { total: 5000, admins: 1 };
  assert.equal((await assertSeatAvailable({ primaryLogin })).ok, true);
  assert.equal((await assertSeatAvailable({ primaryLogin, extraUsers: 0, extraAdmins: 1 })).ok, true);

  users.admins = 2;
  assert.equal((await assertSeatAvailable({ primaryLogin })).ok, true);
  assert.equal(
    (await assertSeatAvailable({ primaryLogin, extraUsers: 0, extraAdmins: 1 })).code,
    'ADMIN_LIMIT_REACHED',
  );
  await reconcileUsageForPrimary(primaryLogin);
  assert.deepEqual(writes, ['{"maxAdmins":2}']);
});
