import db from './db.js';
import { hashPassword } from './auth.js';

/**
 * Optional one-off admin seed. Requires ADMIN_EMAIL + ADMIN_PASSWORD in env.
 * No default credentials are embedded in this file.
 */
const email = String(process.env.ADMIN_EMAIL || '')
  .trim()
  .toLowerCase();
const password = String(process.env.ADMIN_PASSWORD || '');

if (!email || !password) {
  console.log(
    'ensureAdmin: skipped (set ADMIN_EMAIL and ADMIN_PASSWORD to seed an admin).',
  );
} else if (password.length < 12) {
  console.error(
    'ensureAdmin: refusing weak ADMIN_PASSWORD (need at least 12 characters).',
  );
} else {
  const existing = await db
    .prepare('SELECT id FROM users WHERE email = ?')
    .get(email);
  if (!existing) {
    const displayName = email.split('@')[0] || 'admin';
    await db
      .prepare(
        `INSERT INTO users (email, password_hash, role, display_name)
         VALUES (?, ?, 'admin', ?)`,
      )
      .run(email, hashPassword(password), displayName);
    console.log(`Seeded admin: ${email}`);
  }
}
