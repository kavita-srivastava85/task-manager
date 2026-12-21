import db from './db.js';
import { hashPassword } from './auth.js';

/**
 * Optional first-boot seed. Never embeds passwords or real mailboxes in code.
 *
 * Enable only when both env vars are set on an empty users table:
 *   DEFAULT_USER_PASSWORD  — shared password for seeded rows (min 12 chars)
 *   SEED_ACCOUNTS_JSON     — JSON array of { email, displayName, role }
 *
 * Example:
 *   SEED_ACCOUNTS_JSON='[{"email":"admin@example.com","displayName":"Admin","role":"admin"}]'
 *
 * If unset, the empty database stays empty and the first admin uses /api/auth/admin/signup.
 */

function parseSeedAccounts(raw) {
  try {
    const parsed = JSON.parse(String(raw || ''));
    if (!Array.isArray(parsed)) return null;
    return parsed
      .map((row) => ({
        email: String(row?.email || '')
          .trim()
          .toLowerCase(),
        displayName: String(row?.displayName || row?.display_name || '')
          .trim(),
        role: String(row?.role || 'employee').trim().toLowerCase(),
      }))
      .filter((row) => row.email && row.displayName);
  } catch {
    return null;
  }
}

const userCount = (await db.prepare(`SELECT COUNT(*) AS c FROM users`).get()).c;
if (userCount > 0) {
  console.log('Accounts already present; skipping first-boot seed.');
} else {
  const sharedPassword = String(process.env.DEFAULT_USER_PASSWORD || '');
  const accounts = parseSeedAccounts(process.env.SEED_ACCOUNTS_JSON);

  if (!sharedPassword || !accounts?.length) {
    console.log(
      'Empty database: no seed env configured. Use admin signup or set DEFAULT_USER_PASSWORD + SEED_ACCOUNTS_JSON.',
    );
  } else if (sharedPassword.length < 12) {
    console.error(
      'Refusing first-boot seed: DEFAULT_USER_PASSWORD must be at least 12 characters.',
    );
  } else {
    const passwordHash = hashPassword(sharedPassword);
    const insert = db.prepare(
      `INSERT INTO users (email, password_hash, role, display_name, primary_user)
       VALUES (?, ?, ?, ?, ?)`,
    );

    await db.transaction(async () => {
      for (const account of accounts) {
        const role = account.role === 'admin' ? 'admin' : 'employee';
        await insert.run(
          account.email,
          passwordHash,
          role,
          account.displayName,
          account.email,
        );
      }
    })();

    console.log(
      `Seeded ${accounts.length} accounts from SEED_ACCOUNTS_JSON (password from env).`,
    );
  }
}
