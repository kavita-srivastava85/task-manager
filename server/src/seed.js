import 'dotenv/config';
import db from './db.js';
import { hashPassword } from './auth.js';

const email = String(process.env.ADMIN_EMAIL || '')
  .trim()
  .toLowerCase();
const password = String(process.env.ADMIN_PASSWORD || '');

if (!email || !password) {
  console.error('ADMIN_EMAIL and ADMIN_PASSWORD are required');
  process.exit(1);
}
if (password.length < 12) {
  console.error('ADMIN_PASSWORD must be at least 12 characters');
  process.exit(1);
}

const existing = await db.prepare('SELECT id FROM users WHERE email = ?').get(email);
if (existing) {
  console.log(`Admin already exists: ${email}`);
  process.exit(0);
}

const displayName = email.split('@')[0] || 'admin';
const result = await db
  .prepare(
    `INSERT INTO users (email, password_hash, role, display_name)
     VALUES (?, ?, 'admin', ?)`,
  )
  .run(email, hashPassword(password), displayName);

console.log(`Seeded admin user id=${result.lastInsertRowid} email=${email}`);
