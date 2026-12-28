import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const PASSWORD = 'test-password-123';
const BASIC = 'basic@example.com';
const PRO = 'pro@example.com';
const STALE_USAGE =
  '{"maxUsers":0,"maxAdmins":0,"maxDashboards":0,"maxApiCalls":0,"maxStorageBytes":0}';

let dir;
let server;
let base;
let sqlite;

function freePort() {
  return new Promise((resolve) => {
    const probe = net.createServer().listen(0, () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

async function api(method, route, body, token) {
  const res = await fetch(`${base}${route}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}

const usageFor = (email) =>
  sqlite.prepare('SELECT usagejson FROM appsubs WHERE email = ?').get(email).usagejson;

const addEmployee = (token, email) =>
  api('POST', '/api/admin/employees', { email, password: PASSWORD }, token);

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'basic-plan-'));
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(MYSQL_|APPZONE_|APP_ZONE_|DATABASE_URL|APPSUBS_|SMTP_|SEED_|DEFAULT_USER_|DISCUSSIONS_APP_ID|RENDER)/.test(key)) {
      delete env[key];
    }
  }
  const fixture = fileURLToPath(new URL('./fixtures/appsubs-server.mjs', import.meta.url));
  server = spawn(process.execPath, [fixture], {
    cwd: dir,
    env: {
      ...env,
      PORT: String(port),
      DATA_DIR: dir,
      UPLOAD_DIR: path.join(dir, 'uploads'),
      JWT_SECRET: 'x'.repeat(40),
      TEST_PASSWORD: PASSWORD,
      TEST_SUBSCRIPTIONS: JSON.stringify([
        { email: BASIC, entitlements: '{"maxAdmins":1}', usage: STALE_USAGE },
        { email: PRO, entitlements: '{"maxAdmins":2,"maxUsers":2}', usage: STALE_USAGE },
      ]),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Server did not start: ${output}`)), 15000);
    const onData = (chunk) => {
      output += chunk;
      if (output.includes('API listening')) {
        clearTimeout(timer);
        resolve();
      }
    };
    server.stdout.on('data', onData);
    server.stderr.on('data', onData);
    server.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited ${code}: ${output}`));
    });
  });
  sqlite = new Database(path.join(dir, 'task-manager.db'), { readonly: true });
});

after(async () => {
  sqlite?.close();
  if (server && server.exitCode === null) {
    const exited = new Promise((resolve) => server.once('exit', resolve));
    server.kill();
    await exited;
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Basic plan with only maxAdmins', async () => {
  const login = await api('POST', '/api/auth/login', { email: BASIC, password: PASSWORD });
  assert.equal(login.status, 200);
  assert.equal(usageFor(BASIC), '{"maxAdmins":1}');
  const { token } = login.body;

  let employeeId;
  for (let i = 0; i < 8; i += 1) {
    const created = await addEmployee(token, `member${i}@example.com`);
    assert.equal(created.status, 201);
    employeeId = created.body.employee.id;
  }
  assert.equal(usageFor(BASIC), '{"maxAdmins":1}');

  const member = await api('POST', '/api/auth/login', {
    email: 'member0@example.com',
    password: PASSWORD,
  });
  assert.equal(member.status, 200);

  const promote = await api(
    'PATCH',
    `/api/admin/employees/${employeeId}/role`,
    { role: 'admin' },
    token,
  );
  assert.equal(promote.status, 403);
  assert.equal(promote.body.code, 'ADMIN_LIMIT_REACHED');
  assert.equal(usageFor(BASIC), '{"maxAdmins":1}');
});

test('an explicit maxUsers entitlement is still enforced', async () => {
  const login = await api('POST', '/api/auth/login', { email: PRO, password: PASSWORD });
  assert.equal(login.status, 200);
  const { token } = login.body;

  const created = await addEmployee(token, 'pro-member@example.com');
  assert.equal(created.status, 201);
  const blocked = await addEmployee(token, 'pro-extra@example.com');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.code, 'USER_LIMIT_REACHED');

  const promote = await api(
    'PATCH',
    `/api/admin/employees/${created.body.employee.id}/role`,
    { role: 'admin' },
    token,
  );
  assert.equal(promote.status, 200);
  assert.equal(usageFor(PRO), '{"maxAdmins":2,"maxUsers":2}');
});
