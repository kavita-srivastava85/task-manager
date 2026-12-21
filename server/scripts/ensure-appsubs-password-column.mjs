import mysql from 'mysql2/promise';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const text = readFileSync(
  path.resolve(__dirname, '../../../company-app-portal/apps/api/.env'),
  'utf8',
);
const m = text.match(/DATABASE_URL="(mysql:\/\/[^"]+)"/);
const u = new URL(m[1].replace(/^mysql:\/\//, 'http://'));
const conn = await mysql.createConnection({
  host: u.hostname,
  port: Number(u.port || 3306),
  user: decodeURIComponent(u.username),
  password: decodeURIComponent(u.password),
  database: 'discussions',
  ssl: { rejectUnauthorized: false },
});
const [cols] = await conn.query(
  `SELECT COLUMN_NAME FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA='discussions' AND TABLE_NAME='appsubs' AND COLUMN_NAME='password'`,
);
if (!cols.length) {
  await conn.query('ALTER TABLE appsubs ADD COLUMN password VARCHAR(191) NULL');
  console.log('Added appsubs.password on discussions');
} else {
  console.log('appsubs.password already on discussions');
}
await conn.end();