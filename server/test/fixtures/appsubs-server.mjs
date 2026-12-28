// Boots the real API on SQLite with an appsubs table so subscription checks run.
import bcrypt from 'bcryptjs';
import db from '../../src/db.js';

const prepare = db.prepare;
db.prepare = (sql) => prepare(sql.replace(/\s+FOR UPDATE$/, ''));
db.driver = 'mysql';

await db
  .prepare(
    `CREATE TABLE appsubs (
      id INTEGER PRIMARY KEY, appid TEXT, status TEXT, subsstartdate TEXT,
      subsenddate TEXT, entitlementsjson TEXT, usagejson TEXT, planname TEXT,
      email TEXT, password TEXT, user TEXT, portaluserid TEXT
    )`,
  )
  .run();

const hash = bcrypt.hashSync(process.env.TEST_PASSWORD, 4);
for (const sub of JSON.parse(process.env.TEST_SUBSCRIPTIONS)) {
  await db
    .prepare(
      `INSERT INTO appsubs (appid, status, entitlementsjson, usagejson, email, password, user)
       VALUES ('APP000024', 'active', ?, ?, ?, ?, ?)`,
    )
    .run(sub.entitlements, sub.usage, sub.email, hash, sub.email);
}

await import('../../src/index.js');
