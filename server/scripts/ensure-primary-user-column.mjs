import mysql from 'mysql2/promise';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadUrl() {
  const envPath = path.resolve(
    __dirname,
    '../../../company-app-portal/apps/api/.env',
  );
  const text = readFileSync(envPath, 'utf8');
  const m = text.match(/DATABASE_URL="(mysql:\/\/[^"]+)"/);
  if (!m) throw new Error('Could not read DATABASE_URL from appzone .env');
  return m[1];
}

function parse(raw) {
  const u = new URL(raw.replace(/^mysql:\/\//, 'http://'));
  return {
    host: u.hostname,
    port: Number(u.port || 3306),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
  };
}

const base = parse(loadUrl());
const ssl = /\.rds\.amazonaws\.com$/i.test(base.host)
  ? { rejectUnauthorized: false }
  : undefined;
const conn = await mysql.createConnection({
  ...base,
  database: 'discussions',
  ...(ssl ? { ssl } : {}),
});

const [cols] = await conn.query(
  `SELECT COLUMN_NAME FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = 'discussions' AND TABLE_NAME = 'users'
   ORDER BY ORDINAL_POSITION`,
);
const names = cols.map((c) => c.COLUMN_NAME);
console.log('Before:', names.join(', '));

if (!names.includes('primary_user')) {
  await conn.query(
    'ALTER TABLE `users` ADD COLUMN `primary_user` VARCHAR(255) NULL',
  );
  console.log('Added column primary_user');
} else {
  console.log('Column primary_user already exists');
}

await conn.query(
  `UPDATE users SET primary_user = LOWER(email)
   WHERE primary_user IS NULL OR TRIM(primary_user) = ''`,
);

const [cols2] = await conn.query(
  `SELECT COLUMN_NAME FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = 'discussions' AND TABLE_NAME = 'users'
   ORDER BY ORDINAL_POSITION`,
);
console.log('After:', cols2.map((c) => c.COLUMN_NAME).join(', '));
await conn.end();