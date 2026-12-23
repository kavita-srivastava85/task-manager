import fs from 'fs';
import path from 'path';
import { AsyncLocalStorage } from 'async_hooks';
import { fileURLToPath } from 'url';
import pg from 'pg';
import mysql from 'mysql2/promise';
import Database from 'better-sqlite3';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const databaseUrl = (process.env.DATABASE_URL || '').trim();
const mysqlUrl = /^mysql:\/\//i.test(databaseUrl) ? databaseUrl : '';
const mysqlHost = (process.env.MYSQL_HOST || '').trim();
const useMysql = Boolean(mysqlHost || mysqlUrl);
const usePg = !useMysql && /^postgres(ql)?:\/\//i.test(databaseUrl);
const als = new AsyncLocalStorage();

let chain = Promise.resolve();
let sqlite = null;
let pool = null;
let mysqlConfig = null;

function parseMysqlUrl(urlString) {
  const parsed = new URL(urlString);
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, '')).split(
    '?',
  )[0];
  return {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 3306,
    user: decodeURIComponent(parsed.username || ''),
    password: decodeURIComponent(parsed.password || ''),
    database,
  };
}

function readMysqlConfig() {
  if (mysqlHost) {
    return {
      host: mysqlHost,
      port: Number(process.env.MYSQL_PORT || 3306),
      user: (process.env.MYSQL_USER || '').trim(),
      password: process.env.MYSQL_PASSWORD || '',
      database: (process.env.MYSQL_DATABASE || 'discussions').trim(),
    };
  }
  return parseMysqlUrl(mysqlUrl);
}

function assertMysqlTarget(config) {
  if (!config.host || !config.user || !config.database) {
    throw new Error(
      'MySQL is selected but MYSQL_HOST, MYSQL_USER, and MYSQL_DATABASE (or a mysql:// DATABASE_URL) are incomplete.',
    );
  }
  // This deployment is allowed to touch only the discussions schema on RDS.
  if (/rds\.amazonaws\.com$/i.test(config.host) && config.database !== 'discussions') {
    throw new Error(
      'Refusing to connect: RDS MySQL may only use the discussions database.',
    );
  }
}

function mysqlSslOption(host) {
  const flag = String(process.env.MYSQL_SSL || '').trim().toLowerCase();
  if (flag === '0' || flag === 'false' || flag === 'off') return undefined;
  if (
    flag === '1' ||
    flag === 'true' ||
    flag === 'on' ||
    /rds\.amazonaws\.com$/i.test(host)
  ) {
    return {
      rejectUnauthorized:
        String(process.env.MYSQL_SSL_REJECT_UNAUTHORIZED || '')
          .trim()
          .toLowerCase() === 'true',
    };
  }
  return undefined;
}

if (useMysql) {
  mysqlConfig = readMysqlConfig();
  assertMysqlTarget(mysqlConfig);
  const ssl = mysqlSslOption(mysqlConfig.host);
  pool = mysql.createPool({
    host: mysqlConfig.host,
    port: mysqlConfig.port,
    user: mysqlConfig.user,
    password: mysqlConfig.password,
    database: mysqlConfig.database,
    waitForConnections: true,
    connectionLimit: 5,
    timezone: 'Z',
    charset: 'utf8mb4',
    decimalNumbers: true,
    ...(ssl ? { ssl } : {}),
  });
  pool.pool.on('connection', (connection) => {
    connection.query("SET time_zone = '+00:00'");
  });
} else if (usePg) {
  // COUNT(*) and SUM() come back as int8. Parse them as numbers.
  pg.types.setTypeParser(20, (val) => (val == null ? null : Number(val)));
  pg.types.setTypeParser(1700, (val) => (val == null ? null : Number(val)));
  const config = { connectionString: databaseUrl, max: 3 };
  if (/sslmode=require/i.test(databaseUrl) || /\.render\.com/i.test(databaseUrl)) {
    config.ssl = { rejectUnauthorized: false };
  }
  pool = new pg.Pool(config);
} else {
  const dataDir = process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.join(__dirname, '..', 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, 'task-manager.db');
  sqlite = new Database(dbPath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  console.log(`SQLite database file: ${dbPath}`);
  if (process.env.RENDER && !process.env.DATA_DIR) {
    console.warn(
      'This Render service is storing discussions in a local SQLite file. That file is deleted on every redeploy and whenever a free instance sleeps. Set MYSQL_HOST, MYSQL_USER, MYSQL_PASSWORD, and MYSQL_DATABASE (or a mysql:// DATABASE_URL) to keep the data on MySQL.',
    );
  }
}

function enqueue(task) {
  if (als.getStore()) return task();
  const run = chain.then(() => als.run({ depth: 0, client: null }, task));
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function rewriteNow(sql) {
  return sql.replace(/datetime\(\s*'now'\s*\)/gi, 'CURRENT_TIMESTAMP');
}

function toPostgres(sql) {
  const withTime = rewriteNow(sql);
  let n = 0;
  let result = '';
  for (let i = 0; i < withTime.length; i += 1) {
    const c = withTime[i];
    if (c === "'") {
      let j = i + 1;
      while (j < withTime.length) {
        if (withTime[j] === "'" && withTime[j + 1] === "'") {
          j += 2;
          continue;
        }
        if (withTime[j] === "'") {
          j += 1;
          break;
        }
        j += 1;
      }
      result += withTime.slice(i, j);
      i = j - 1;
      continue;
    }
    if (c === '?') {
      n += 1;
      result += `$${n}`;
      continue;
    }
    result += c;
  }
  return result;
}

function toMysqlParams(params) {
  return (params || []).map((value) => (value === undefined ? null : value));
}

async function mysqlQuery(sql, params) {
  const ctx = als.getStore();
  const runner = ctx?.client || pool;
  const [rows] = await runner.query(rewriteNow(sql), toMysqlParams(params));
  return rows;
}

function normalize(value) {
  if (value == null) return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(value)) return value;
  if (ArrayBuffer.isView(value)) return value;
  if (Array.isArray(value)) return value.map(normalize);
  if (typeof value === 'object') {
    const out = {};
    for (const [key, inner] of Object.entries(value)) out[key] = normalize(inner);
    return out;
  }
  return value;
}

function wrapError(err) {
  if (!err) return err;
  if (err.code === '23505' && !String(err.message).includes('UNIQUE')) {
    const wrapped = new Error(
      `UNIQUE constraint failed: ${err.detail || err.message}`,
    );
    wrapped.code = err.code;
    return wrapped;
  }
  if (
    (err.code === 'ER_DUP_ENTRY' || err.errno === 1062) &&
    !String(err.message).includes('UNIQUE')
  ) {
    const wrapped = new Error(`UNIQUE constraint failed: ${err.message}`);
    wrapped.code = err.code;
    return wrapped;
  }
  return err;
}

async function execRaw(sql) {
  if (sqlite) {
    sqlite.exec(sql);
    return;
  }
  const ctx = als.getStore();
  const runner = ctx?.client || pool;
  await runner.query(sql);
}

async function query(sql, params) {
  try {
    if (sqlite) {
      return sqlite.prepare(sql);
    }
    if (useMysql) {
      return await mysqlQuery(sql, params);
    }
    const ctx = als.getStore();
    const runner = ctx?.client || pool;
    return await runner.query(toPostgres(sql), params);
  } catch (err) {
    throw wrapError(err);
  }
}

function prepare(sql) {
  return {
    get: (...params) =>
      enqueue(async () => {
        if (sqlite) return sqlite.prepare(sql).get(...params);
        if (useMysql) {
          const rows = await query(sql, params);
          return normalize(rows[0]);
        }
        const res = await query(sql, params);
        return normalize(res.rows[0]);
      }),
    all: (...params) =>
      enqueue(async () => {
        if (sqlite) return sqlite.prepare(sql).all(...params);
        if (useMysql) {
          const rows = await query(sql, params);
          return normalize(rows);
        }
        const res = await query(sql, params);
        return normalize(res.rows);
      }),
    run: (...params) =>
      enqueue(async () => {
        if (sqlite) {
          try {
            const info = sqlite.prepare(sql).run(...params);
            const id = info.lastInsertRowid;
            return {
              lastInsertRowid: typeof id === 'bigint' ? Number(id) : id,
              changes: info.changes,
            };
          } catch (err) {
            throw wrapError(err);
          }
        }
        if (useMysql) {
          try {
            const result = await mysqlQuery(sql, params);
            const id = result?.insertId;
            return {
              lastInsertRowid: id == null ? 0 : Number(id),
              changes: result?.affectedRows ?? 0,
            };
          } catch (err) {
            throw wrapError(err);
          }
        }
        let text = toPostgres(sql);
        // Composite-key tables (post_bookmarks, article_bookmarks, article_likes)
        // have no `id` column. RETURNING * keeps serial-id inserts working and
        // avoids "column id does not exist" on bookmark/like saves.
        if (/^\s*insert\b/i.test(text) && !/\breturning\b/i.test(text)) {
          text += ' RETURNING *';
        }
        const ctx = als.getStore();
        const runner = ctx?.client || pool;
        try {
          const res = await runner.query(text, params);
          const id = res.rows[0]?.id;
          return {
            lastInsertRowid: id == null ? 0 : Number(id),
            changes: res.rowCount ?? 0,
          };
        } catch (err) {
          throw wrapError(err);
        }
      }),
  };
}

function transaction(fn) {
  return () => enqueue(() => runBody(fn));
}

async function runBody(fn) {
  const ctx = als.getStore();
  ctx.depth += 1;
  const depth = ctx.depth;
  if ((usePg || useMysql) && !ctx.client) {
    ctx.client = useMysql ? await pool.getConnection() : await pool.connect();
  }
  const begin = depth === 1 ? 'BEGIN' : `SAVEPOINT sp_${depth}`;
  const commit = depth === 1 ? 'COMMIT' : `RELEASE SAVEPOINT sp_${depth}`;
  const rollback = depth === 1 ? 'ROLLBACK' : `ROLLBACK TO SAVEPOINT sp_${depth}`;
  try {
    await execRaw(begin);
    const result = await fn();
    await execRaw(commit);
    return result;
  } catch (err) {
    try {
      await execRaw(rollback);
    } catch {
      // The original error is the one that matters.
    }
    throw err;
  } finally {
    ctx.depth -= 1;
    if (ctx.depth === 0 && ctx.client) {
      ctx.client.release();
      ctx.client = null;
    }
  }
}

async function execScript(statements) {
  for (const statement of statements) {
    const sql = statement.trim();
    if (!sql) continue;
    if (sqlite) sqlite.exec(sql);
    else await pool.query(sql);
  }
}

const sqliteSchema = `
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin', 'employee')),
    display_name TEXT NOT NULL,
    primary_user TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS replies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
    reply_id INTEGER REFERENCES replies(id) ON DELETE CASCADE,
    stored_name TEXT NOT NULL,
    original_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    CHECK (
      (post_id IS NOT NULL AND reply_id IS NULL) OR
      (post_id IS NULL AND reply_id IS NOT NULL)
    )
  );

  CREATE TABLE IF NOT EXISTS mentions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
    reply_id INTEGER REFERENCES replies(id) ON DELETE CASCADE,
    mentioned_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    CHECK (
      (post_id IS NOT NULL AND reply_id IS NULL) OR
      (post_id IS NULL AND reply_id IS NOT NULL)
    )
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK(type IN ('mention', 'reply', 'accepted_solution', 'article_approval', 'new_discussion')),
    post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
    reply_id INTEGER REFERENCES replies(id) ON DELETE CASCADE,
    article_id INTEGER REFERENCES articles(id) ON DELETE CASCADE,
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    message TEXT NOT NULL,
    read_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    CHECK (
      (post_id IS NOT NULL AND article_id IS NULL) OR
      (post_id IS NULL AND article_id IS NOT NULL)
    )
  );

  CREATE INDEX IF NOT EXISTS idx_posts_created_at ON posts(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_replies_post_id ON replies(post_id);
  CREATE INDEX IF NOT EXISTS idx_attachments_post_id ON attachments(post_id);
  CREATE INDEX IF NOT EXISTS idx_attachments_reply_id ON attachments(reply_id);
  CREATE INDEX IF NOT EXISTS idx_mentions_post_id ON mentions(post_id);
  CREATE INDEX IF NOT EXISTS idx_mentions_reply_id ON mentions(reply_id);
  CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS password_resets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_password_resets_token ON password_resets(token);

  CREATE TABLE IF NOT EXISTS reactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
    reply_id INTEGER REFERENCES replies(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('thumbs_up', 'heart', 'broken_heart')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    CHECK (
      (post_id IS NOT NULL AND reply_id IS NULL) OR
      (post_id IS NULL AND reply_id IS NOT NULL)
    )
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_reactions_post_unique
    ON reactions(user_id, post_id, kind) WHERE post_id IS NOT NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS idx_reactions_reply_unique
    ON reactions(user_id, reply_id, kind) WHERE reply_id IS NOT NULL;

  CREATE TABLE IF NOT EXISTS thoughts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_thoughts_created_at ON thoughts(created_at DESC);

  CREATE TABLE IF NOT EXISTS articles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Other',
    cover_image TEXT,
    views INTEGER NOT NULL DEFAULT 0,
    likes INTEGER NOT NULL DEFAULT 0,
    approval_status TEXT NOT NULL DEFAULT 'approved',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Indexes that reference migrated columns are created in migrateSqlite()
  -- after ADD COLUMN so existing DBs without category/etc. still boot.

  CREATE TABLE IF NOT EXISTS article_likes (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, article_id)
  );

  CREATE TABLE IF NOT EXISTS article_bookmarks (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, article_id)
  );

  CREATE TABLE IF NOT EXISTS article_attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    stored_name TEXT NOT NULL,
    original_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    content BLOB
  );

  CREATE INDEX IF NOT EXISTS idx_article_attachments_article
    ON article_attachments(article_id);

  CREATE TABLE IF NOT EXISTS post_bookmarks (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, post_id)
  );

  CREATE TABLE IF NOT EXISTS discussion_drafts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_post_bookmarks_user ON post_bookmarks(user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_discussion_drafts_user ON discussion_drafts(user_id, updated_at DESC);
`

const postgresSchema = [
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'employee')),
    display_name TEXT NOT NULL,
    primary_user TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    avatar_path TEXT,
    avatar_data BYTEA
  )`,
  `CREATE TABLE IF NOT EXISTS posts (
    id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    status TEXT NOT NULL DEFAULT 'open',
    approval_status TEXT NOT NULL DEFAULT 'approved',
    accepted_reply_id INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS replies (
    id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    parent_reply_id INTEGER REFERENCES replies(id) ON DELETE CASCADE,
    is_accepted INTEGER NOT NULL DEFAULT 0
  )`,
  // Ensure columns exist on older DBs before FK/index statements that reference them.
  `ALTER TABLE posts ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'open'`,
  `ALTER TABLE posts ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'approved'`,
  `ALTER TABLE posts ADD COLUMN IF NOT EXISTS accepted_reply_id INTEGER`,
  `ALTER TABLE replies ADD COLUMN IF NOT EXISTS parent_reply_id INTEGER REFERENCES replies(id) ON DELETE CASCADE`,
  `ALTER TABLE replies ADD COLUMN IF NOT EXISTS is_accepted INTEGER NOT NULL DEFAULT 0`,
  `DO $$ BEGIN
     ALTER TABLE posts
       ADD CONSTRAINT posts_accepted_reply_id_fkey
       FOREIGN KEY (accepted_reply_id) REFERENCES replies(id);
   EXCEPTION WHEN duplicate_object THEN NULL;
   END $$`,
  `CREATE TABLE IF NOT EXISTS attachments (
    id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
    reply_id INTEGER REFERENCES replies(id) ON DELETE CASCADE,
    stored_name TEXT NOT NULL,
    original_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    content BYTEA,
    CHECK (
      (post_id IS NOT NULL AND reply_id IS NULL) OR
      (post_id IS NULL AND reply_id IS NOT NULL)
    )
  )`,
  `CREATE TABLE IF NOT EXISTS mentions (
    id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
    reply_id INTEGER REFERENCES replies(id) ON DELETE CASCADE,
    mentioned_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (
      (post_id IS NOT NULL AND reply_id IS NULL) OR
      (post_id IS NULL AND reply_id IS NOT NULL)
    )
  )`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('mention', 'reply', 'accepted_solution', 'article_approval', 'new_discussion')),
    post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
    reply_id INTEGER REFERENCES replies(id) ON DELETE CASCADE,
    article_id INTEGER,
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    message TEXT NOT NULL,
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (
      (post_id IS NOT NULL AND article_id IS NULL) OR
      (post_id IS NULL AND article_id IS NOT NULL)
    )
  )`,
  `CREATE INDEX IF NOT EXISTS idx_posts_created_at ON posts(created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_replies_post_id ON replies(post_id)`,
  `CREATE INDEX IF NOT EXISTS idx_replies_parent ON replies(parent_reply_id)`,
  `ALTER TABLE attachments ADD COLUMN IF NOT EXISTS content BYTEA`,
  `CREATE INDEX IF NOT EXISTS idx_attachments_post_id ON attachments(post_id)`,
  `CREATE INDEX IF NOT EXISTS idx_attachments_reply_id ON attachments(reply_id)`,
  `CREATE INDEX IF NOT EXISTS idx_mentions_post_id ON mentions(post_id)`,
  `CREATE INDEX IF NOT EXISTS idx_mentions_reply_id ON mentions(reply_id)`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC)`,
  `DO $$ BEGIN
     ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
   EXCEPTION WHEN undefined_object THEN NULL;
   END $$`,
  `DO $$ BEGIN
     ALTER TABLE notifications
       ADD CONSTRAINT notifications_type_check
       CHECK (type IN ('mention', 'reply', 'accepted_solution', 'article_approval', 'new_discussion'));
   EXCEPTION WHEN duplicate_object THEN NULL;
   END $$`,
  `CREATE TABLE IF NOT EXISTS password_resets (
    id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_password_resets_token ON password_resets(token)`,
  `CREATE TABLE IF NOT EXISTS reactions (
    id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
    reply_id INTEGER REFERENCES replies(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('thumbs_up', 'heart', 'broken_heart')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (
      (post_id IS NOT NULL AND reply_id IS NULL) OR
      (post_id IS NULL AND reply_id IS NOT NULL)
    )
  )`,
  `DO $$ BEGIN
     ALTER TABLE reactions DROP CONSTRAINT IF EXISTS reactions_kind_check;
   EXCEPTION WHEN undefined_object THEN NULL;
   END $$`,
  `DO $$ BEGIN
     ALTER TABLE reactions
       ADD CONSTRAINT reactions_kind_check
       CHECK (kind IN ('thumbs_up', 'heart', 'broken_heart'));
   EXCEPTION WHEN duplicate_object THEN NULL;
   END $$`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_reactions_post_unique
     ON reactions(user_id, post_id, kind) WHERE post_id IS NOT NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_reactions_reply_unique
     ON reactions(user_id, reply_id, kind) WHERE reply_id IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS thoughts (
    id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_thoughts_created_at ON thoughts(created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS articles (
    id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Other',
    cover_image TEXT,
    views INTEGER NOT NULL DEFAULT 0,
    likes INTEGER NOT NULL DEFAULT 0,
    approval_status TEXT NOT NULL DEFAULT 'approved',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  // Existing Render DBs may already have articles without category/cover/views/likes.
  // CREATE TABLE IF NOT EXISTS is a no-op there, so ADD COLUMN must run before indexes.
  `ALTER TABLE articles ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'Other'`,
  `ALTER TABLE articles ADD COLUMN IF NOT EXISTS cover_image TEXT`,
  `ALTER TABLE articles ADD COLUMN IF NOT EXISTS views INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE articles ADD COLUMN IF NOT EXISTS likes INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE articles ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'approved'`,
  `ALTER TABLE articles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`,
  `CREATE INDEX IF NOT EXISTS idx_articles_created_at ON articles(created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_articles_category ON articles(category)`,
  `CREATE TABLE IF NOT EXISTS article_likes (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, article_id)
  )`,
  `CREATE TABLE IF NOT EXISTS article_bookmarks (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, article_id)
  )`,
  `CREATE TABLE IF NOT EXISTS article_attachments (
    id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
    stored_name TEXT NOT NULL,
    original_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    content BYTEA
  )`,
  `ALTER TABLE article_attachments ADD COLUMN IF NOT EXISTS content BYTEA`,
  `CREATE INDEX IF NOT EXISTS idx_article_attachments_article
     ON article_attachments(article_id)`,
  `ALTER TABLE notifications ALTER COLUMN post_id DROP NOT NULL`,
  `ALTER TABLE notifications ADD COLUMN IF NOT EXISTS article_id INTEGER`,
  `DO $$ BEGIN
     ALTER TABLE notifications
       ADD CONSTRAINT notifications_article_fk
       FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE;
   EXCEPTION WHEN duplicate_object THEN NULL;
   END $$`,
  `DO $$ BEGIN
     ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
   EXCEPTION WHEN undefined_object THEN NULL;
   END $$`,
  `DO $$ BEGIN
     ALTER TABLE notifications
       ADD CONSTRAINT notifications_type_check
       CHECK (type IN ('mention', 'reply', 'accepted_solution', 'article_approval', 'new_discussion'));
   EXCEPTION WHEN duplicate_object THEN NULL;
   END $$`,
  `DO $$ BEGIN
     ALTER TABLE notifications
       ADD CONSTRAINT notifications_target_check
       CHECK (
         (post_id IS NOT NULL AND article_id IS NULL) OR
         (post_id IS NULL AND article_id IS NOT NULL)
       );
   EXCEPTION WHEN duplicate_object THEN NULL;
   END $$`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_article ON notifications(article_id)`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_path TEXT`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_data BYTEA`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS first_name TEXT`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS last_name TEXT`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS primary_user TEXT`,
  `UPDATE users SET primary_user = lower(email)
   WHERE primary_user IS NULL OR trim(primary_user) = ''`,
  `CREATE TABLE IF NOT EXISTS post_bookmarks (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, post_id)
  )`,
  `CREATE TABLE IF NOT EXISTS discussion_drafts (
    id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_post_bookmarks_user ON post_bookmarks(user_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_discussion_drafts_user ON discussion_drafts(user_id, updated_at DESC)`,
];

async function migrateSqlite() {
  sqlite.exec(sqliteSchema);
  const postCols = sqlite.prepare(`PRAGMA table_info(posts)`).all().map((c) => c.name);
  if (!postCols.includes('accepted_reply_id')) {
    sqlite.exec(
      `ALTER TABLE posts ADD COLUMN accepted_reply_id INTEGER REFERENCES replies(id)`,
    );
  }
  if (!postCols.includes('status')) {
    sqlite.exec(`ALTER TABLE posts ADD COLUMN status TEXT NOT NULL DEFAULT 'open'`);
  }
  if (!postCols.includes('approval_status')) {
    sqlite.exec(
      `ALTER TABLE posts ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved'`,
    );
  }

  const replyCols = sqlite.prepare(`PRAGMA table_info(replies)`).all().map((c) => c.name);
  if (!replyCols.includes('parent_reply_id')) {
    sqlite.exec(
      `ALTER TABLE replies ADD COLUMN parent_reply_id INTEGER REFERENCES replies(id) ON DELETE CASCADE`,
    );
  }
  if (!replyCols.includes('is_accepted')) {
    sqlite.exec(`ALTER TABLE replies ADD COLUMN is_accepted INTEGER NOT NULL DEFAULT 0`);
    try {
      sqlite.exec(
        `UPDATE replies SET is_accepted = 1
         WHERE id IN (SELECT accepted_reply_id FROM posts WHERE accepted_reply_id IS NOT NULL)`,
      );
    } catch {
      // ignore
    }
  }
  sqlite.exec(`CREATE INDEX IF NOT EXISTS idx_replies_parent ON replies(parent_reply_id)`);

  let userCols = sqlite.prepare(`PRAGMA table_info(users)`).all().map((c) => c.name);
  if (!userCols.includes('avatar_path')) {
    sqlite.exec(`ALTER TABLE users ADD COLUMN avatar_path TEXT`);
  }
  if (!userCols.includes('avatar_data')) {
    sqlite.exec(`ALTER TABLE users ADD COLUMN avatar_data BLOB`);
  }
  if (!userCols.includes('first_name')) {
    sqlite.exec(`ALTER TABLE users ADD COLUMN first_name TEXT`);
  }
  if (!userCols.includes('last_name')) {
    sqlite.exec(`ALTER TABLE users ADD COLUMN last_name TEXT`);
  }
  userCols = sqlite.prepare(`PRAGMA table_info(users)`).all().map((c) => c.name);
  if (!userCols.includes('primary_user')) {
    sqlite.exec(`ALTER TABLE users ADD COLUMN primary_user TEXT`);
    sqlite.exec(
      `UPDATE users SET primary_user = lower(email)
       WHERE primary_user IS NULL OR trim(primary_user) = ''`,
    );
  }
  // Backfill first/last from display_name when empty
  try {
    const rows = sqlite
      .prepare(
        `SELECT id, display_name, first_name, last_name FROM users
         WHERE (first_name IS NULL OR trim(first_name) = '')
           AND (last_name IS NULL OR trim(last_name) = '')`,
      )
      .all();
    const upd = sqlite.prepare(
      `UPDATE users SET first_name = ?, last_name = ? WHERE id = ?`,
    );
    for (const row of rows) {
      const raw = String(row.display_name || '').trim().replace(/\s+/g, ' ');
      if (!raw) continue;
      const space = raw.indexOf(' ');
      const first = space < 0 ? raw : raw.slice(0, space);
      const last = space < 0 ? '' : raw.slice(space + 1).trim();
      upd.run(first, last, row.id);
    }
  } catch (err) {
    console.warn('first/last name backfill skipped:', err.message);
  }
  const attachmentCols = sqlite
    .prepare(`PRAGMA table_info(attachments)`)
    .all()
    .map((c) => c.name);
  if (!attachmentCols.includes('content')) {
    sqlite.exec(`ALTER TABLE attachments ADD COLUMN content BLOB`);
  }

  // Expand reactions.kind CHECK to allow broken_heart (dislike)
  try {
    const kindSql = sqlite
      .prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='reactions'`)
      .get()?.sql;
    if (kindSql && !kindSql.includes('broken_heart')) {
      sqlite.exec(`
        BEGIN;
        CREATE TABLE reactions_mig (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
          reply_id INTEGER REFERENCES replies(id) ON DELETE CASCADE,
          kind TEXT NOT NULL CHECK(kind IN ('thumbs_up', 'heart', 'broken_heart')),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          CHECK (
            (post_id IS NOT NULL AND reply_id IS NULL) OR
            (post_id IS NULL AND reply_id IS NOT NULL)
          )
        );
        INSERT INTO reactions_mig (id, user_id, post_id, reply_id, kind, created_at)
          SELECT id, user_id, post_id, reply_id, kind, created_at FROM reactions;
        DROP TABLE reactions;
        ALTER TABLE reactions_mig RENAME TO reactions;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_reactions_post_unique
          ON reactions(user_id, post_id, kind) WHERE post_id IS NOT NULL;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_reactions_reply_unique
          ON reactions(user_id, reply_id, kind) WHERE reply_id IS NOT NULL;
        COMMIT;
      `);
    }
  } catch (err) {
    console.warn('reactions kind migration skipped:', err.message);
  }

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS thoughts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_thoughts_created_at ON thoughts(created_at DESC);
  `);

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS articles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Other',
      cover_image TEXT,
      views INTEGER NOT NULL DEFAULT 0,
      likes INTEGER NOT NULL DEFAULT 0,
      approval_status TEXT NOT NULL DEFAULT 'approved',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const articleCols = sqlite
    .prepare(`PRAGMA table_info(articles)`)
    .all()
    .map((c) => c.name);
  if (!articleCols.includes('category')) {
    sqlite.exec(`ALTER TABLE articles ADD COLUMN category TEXT NOT NULL DEFAULT 'Other'`);
  }
  if (!articleCols.includes('cover_image')) {
    sqlite.exec(`ALTER TABLE articles ADD COLUMN cover_image TEXT`);
  }
  if (!articleCols.includes('views')) {
    sqlite.exec(`ALTER TABLE articles ADD COLUMN views INTEGER NOT NULL DEFAULT 0`);
  }
  if (!articleCols.includes('likes')) {
    sqlite.exec(`ALTER TABLE articles ADD COLUMN likes INTEGER NOT NULL DEFAULT 0`);
  }
  if (!articleCols.includes('approval_status')) {
    sqlite.exec(
      `ALTER TABLE articles ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved'`,
    );
  }
  if (!articleCols.includes('updated_at')) {
    sqlite.exec(
      `ALTER TABLE articles ADD COLUMN updated_at TEXT NOT NULL DEFAULT (datetime('now'))`,
    );
  }

  sqlite.exec(`
    CREATE INDEX IF NOT EXISTS idx_articles_created_at ON articles(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_articles_category ON articles(category);
  `);

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS article_likes (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, article_id)
    );
    CREATE TABLE IF NOT EXISTS article_bookmarks (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, article_id)
    );
    CREATE TABLE IF NOT EXISTS article_attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
      stored_name TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      content BLOB
    );
  `);

  const articleAttachmentCols = sqlite
    .prepare(`PRAGMA table_info(article_attachments)`)
    .all()
    .map((c) => c.name);
  if (!articleAttachmentCols.includes('content')) {
    sqlite.exec(`ALTER TABLE article_attachments ADD COLUMN content BLOB`);
  }

  sqlite.exec(`
    CREATE INDEX IF NOT EXISTS idx_article_attachments_article
      ON article_attachments(article_id);
  `);

  // Expand notifications for article approvals and new-discussion notices.
  try {
    const notifSql = sqlite
      .prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='notifications'`)
      .get()?.sql;
    const notifCols = sqlite
      .prepare(`PRAGMA table_info(notifications)`)
      .all()
      .map((c) => c.name);
    if (
      notifSql &&
      (!notifCols.includes('article_id') ||
        !notifSql.includes('article_approval') ||
        !notifSql.includes('new_discussion'))
    ) {
      const articleSelect = notifCols.includes('article_id')
        ? 'article_id'
        : 'NULL';
      sqlite.exec(`
        BEGIN;
        CREATE TABLE notifications_mig (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          type TEXT NOT NULL CHECK(type IN ('mention', 'reply', 'accepted_solution', 'article_approval', 'new_discussion')),
          post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
          reply_id INTEGER REFERENCES replies(id) ON DELETE CASCADE,
          article_id INTEGER REFERENCES articles(id) ON DELETE CASCADE,
          actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          message TEXT NOT NULL,
          read_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          CHECK (
            (post_id IS NOT NULL AND article_id IS NULL) OR
            (post_id IS NULL AND article_id IS NOT NULL)
          )
        );
        INSERT INTO notifications_mig
          (id, user_id, type, post_id, reply_id, article_id, actor_id, message, read_at, created_at)
          SELECT id, user_id, type, post_id, reply_id, ${articleSelect}, actor_id, message, read_at, created_at
          FROM notifications;
        DROP TABLE notifications;
        ALTER TABLE notifications_mig RENAME TO notifications;
        CREATE INDEX IF NOT EXISTS idx_notifications_user
          ON notifications(user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_notifications_article
          ON notifications(article_id);
        COMMIT;
      `);
    } else {
      sqlite.exec(`
        CREATE INDEX IF NOT EXISTS idx_notifications_article
          ON notifications(article_id);
      `);
    }
  } catch (err) {
    console.warn('notifications migration skipped:', err.message);
  }

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS post_bookmarks (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, post_id)
    );
    CREATE TABLE IF NOT EXISTS discussion_drafts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_post_bookmarks_user
      ON post_bookmarks(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_discussion_drafts_user
      ON discussion_drafts(user_id, updated_at DESC);
  `);
}

const mysqlSchema = [
  `CREATE TABLE IF NOT EXISTS users (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(255) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(32) NOT NULL,
    display_name VARCHAR(255) NOT NULL,
    primary_user VARCHAR(255) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    avatar_path TEXT NULL,
    avatar_data LONGBLOB NULL,
    first_name VARCHAR(80) NULL,
    last_name VARCHAR(80) NULL,
    UNIQUE KEY uq_users_email (email),
    CONSTRAINT users_role_check CHECK (role IN ('admin', 'employee'))
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS posts (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    author_id INT NOT NULL,
    title TEXT NOT NULL,
    body MEDIUMTEXT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    status VARCHAR(32) NOT NULL DEFAULT 'open',
    approval_status VARCHAR(32) NOT NULL DEFAULT 'approved',
    accepted_reply_id INT NULL,
    CONSTRAINT posts_author_fk FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS replies (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    post_id INT NOT NULL,
    author_id INT NOT NULL,
    body MEDIUMTEXT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    parent_reply_id INT NULL,
    is_accepted INT NOT NULL DEFAULT 0,
    CONSTRAINT replies_post_fk FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
    CONSTRAINT replies_author_fk FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT replies_parent_fk FOREIGN KEY (parent_reply_id) REFERENCES replies(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS attachments (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    post_id INT NULL,
    reply_id INT NULL,
    stored_name VARCHAR(255) NOT NULL,
    original_name VARCHAR(512) NOT NULL,
    mime_type VARCHAR(255) NOT NULL,
    size INT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    content LONGBLOB NULL,
    CONSTRAINT attachments_post_fk FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
    CONSTRAINT attachments_reply_fk FOREIGN KEY (reply_id) REFERENCES replies(id) ON DELETE CASCADE,
    CONSTRAINT attachments_target_check CHECK (
      (post_id IS NOT NULL AND reply_id IS NULL) OR
      (post_id IS NULL AND reply_id IS NOT NULL)
    )
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS mentions (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    post_id INT NULL,
    reply_id INT NULL,
    mentioned_user_id INT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    CONSTRAINT mentions_post_fk FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
    CONSTRAINT mentions_reply_fk FOREIGN KEY (reply_id) REFERENCES replies(id) ON DELETE CASCADE,
    CONSTRAINT mentions_user_fk FOREIGN KEY (mentioned_user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT mentions_target_check CHECK (
      (post_id IS NOT NULL AND reply_id IS NULL) OR
      (post_id IS NULL AND reply_id IS NOT NULL)
    )
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    type VARCHAR(32) NOT NULL,
    post_id INT NULL,
    reply_id INT NULL,
    article_id INT NULL,
    actor_id INT NULL,
    message TEXT NOT NULL,
    read_at DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    CONSTRAINT notifications_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT notifications_post_fk FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
    CONSTRAINT notifications_reply_fk FOREIGN KEY (reply_id) REFERENCES replies(id) ON DELETE CASCADE,
    CONSTRAINT notifications_actor_fk FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT notifications_type_check CHECK (type IN ('mention', 'reply', 'accepted_solution', 'article_approval', 'new_discussion'))
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS password_resets (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    token VARCHAR(64) NOT NULL,
    expires_at DATETIME(3) NOT NULL,
    used_at DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE KEY uq_password_resets_token (token),
    CONSTRAINT password_resets_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS reactions (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    post_id INT NULL,
    reply_id INT NULL,
    kind VARCHAR(32) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    CONSTRAINT reactions_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT reactions_post_fk FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
    CONSTRAINT reactions_reply_fk FOREIGN KEY (reply_id) REFERENCES replies(id) ON DELETE CASCADE,
    CONSTRAINT reactions_kind_check CHECK (kind IN ('thumbs_up', 'heart', 'broken_heart')),
    CONSTRAINT reactions_target_check CHECK (
      (post_id IS NOT NULL AND reply_id IS NULL) OR
      (post_id IS NULL AND reply_id IS NOT NULL)
    )
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS thoughts (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    author_id INT NOT NULL,
    body VARCHAR(255) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    CONSTRAINT thoughts_author_fk FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS articles (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    author_id INT NOT NULL,
    title VARCHAR(255) NOT NULL,
    body MEDIUMTEXT NOT NULL,
    category VARCHAR(64) NOT NULL DEFAULT 'Other',
    cover_image VARCHAR(255) NULL,
    views INT NOT NULL DEFAULT 0,
    likes INT NOT NULL DEFAULT 0,
    approval_status VARCHAR(32) NOT NULL DEFAULT 'approved',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    CONSTRAINT articles_author_fk FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS article_likes (
    user_id INT NOT NULL,
    article_id INT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (user_id, article_id),
    CONSTRAINT article_likes_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT article_likes_article_fk FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS article_bookmarks (
    user_id INT NOT NULL,
    article_id INT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (user_id, article_id),
    CONSTRAINT article_bookmarks_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT article_bookmarks_article_fk FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS article_attachments (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    article_id INT NOT NULL,
    stored_name VARCHAR(255) NOT NULL,
    original_name VARCHAR(512) NOT NULL,
    mime_type VARCHAR(255) NOT NULL,
    size INT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    content LONGBLOB NULL,
    CONSTRAINT article_attachments_article_fk FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS post_bookmarks (
    user_id INT NOT NULL,
    post_id INT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (user_id, post_id),
    CONSTRAINT post_bookmarks_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT post_bookmarks_post_fk FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS discussion_drafts (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    title VARCHAR(255) NOT NULL DEFAULT '',
    body MEDIUMTEXT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    CONSTRAINT discussion_drafts_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  // App Zone subscription row (portal writes on appzone; discussions app reads locally).
  `CREATE TABLE IF NOT EXISTS appsubs (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    appid VARCHAR(20) NOT NULL,
    appname VARCHAR(255) NOT NULL,
    licensekey VARCHAR(500) NULL,
    status VARCHAR(50) NULL,
    subsstartdate DATETIME NULL,
    subsenddate DATETIME NULL,
    \`user\` VARCHAR(255) NULL,
    planname VARCHAR(191) NULL,
    pricingmodel VARCHAR(64) NULL,
    entitlementsjson MEDIUMTEXT NULL,
    usagejson MEDIUMTEXT NULL,
    email VARCHAR(191) NULL,
    portaluserid VARCHAR(191) NULL,
    password VARCHAR(191) NULL,
    UNIQUE KEY appsubs_appid_user_key (appid, \`user\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
];

async function mysqlHasColumn(table, column) {
  const [rows] = await pool.query(
    `SELECT 1 AS ok
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = ?
        AND COLUMN_NAME = ?
      LIMIT 1`,
    [table, column],
  );
  return rows.length > 0;
}

async function mysqlHasIndex(indexName) {
  const [rows] = await pool.query(
    `SELECT 1 AS ok
       FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE()
        AND INDEX_NAME = ?
      LIMIT 1`,
    [indexName],
  );
  return rows.length > 0;
}

async function mysqlHasConstraint(name) {
  const [rows] = await pool.query(
    `SELECT 1 AS ok
       FROM information_schema.TABLE_CONSTRAINTS
      WHERE TABLE_SCHEMA = DATABASE()
        AND CONSTRAINT_NAME = ?
      LIMIT 1`,
    [name],
  );
  return rows.length > 0;
}

async function ensureMysqlColumn(table, column, definition) {
  if (await mysqlHasColumn(table, column)) return;
  await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
}

async function ensureMysqlIndex(name, sql) {
  if (await mysqlHasIndex(name)) return;
  await pool.query(sql);
}

async function migrateMysql() {
  await execScript(mysqlSchema);
  await ensureMysqlColumn('users', 'avatar_path', 'TEXT NULL');
  await ensureMysqlColumn('users', 'avatar_data', 'LONGBLOB NULL');
  await ensureMysqlColumn('users', 'first_name', 'VARCHAR(80) NULL');
  await ensureMysqlColumn('users', 'last_name', 'VARCHAR(80) NULL');
  await ensureMysqlColumn('users', 'primary_user', 'VARCHAR(255) NULL');
  await ensureMysqlColumn('appsubs', 'appid', 'VARCHAR(20) NULL');
  await ensureMysqlColumn('appsubs', 'appname', 'VARCHAR(255) NULL');
  await ensureMysqlColumn('appsubs', 'licensekey', 'VARCHAR(500) NULL');
  await ensureMysqlColumn('appsubs', 'status', 'VARCHAR(50) NULL');
  await ensureMysqlColumn('appsubs', 'subsstartdate', 'DATETIME NULL');
  await ensureMysqlColumn('appsubs', 'subsenddate', 'DATETIME NULL');
  await ensureMysqlColumn('appsubs', 'user', 'VARCHAR(255) NULL');
  await ensureMysqlColumn('appsubs', 'planname', 'VARCHAR(191) NULL');
  await ensureMysqlColumn('appsubs', 'pricingmodel', 'VARCHAR(64) NULL');
  await ensureMysqlColumn('appsubs', 'entitlementsjson', 'MEDIUMTEXT NULL');
  await ensureMysqlColumn('appsubs', 'usagejson', 'MEDIUMTEXT NULL');
  await ensureMysqlColumn('appsubs', 'email', 'VARCHAR(191) NULL');
  await ensureMysqlColumn('appsubs', 'portaluserid', 'VARCHAR(191) NULL');
  await ensureMysqlColumn('appsubs', 'password', 'VARCHAR(191) NULL');
  await pool.query(
    `UPDATE users SET primary_user = LOWER(email)
     WHERE primary_user IS NULL OR TRIM(primary_user) = ''`,
  );
  await ensureMysqlColumn('posts', 'status', "VARCHAR(32) NOT NULL DEFAULT 'open'");
  await ensureMysqlColumn(
    'posts',
    'approval_status',
    "VARCHAR(32) NOT NULL DEFAULT 'approved'",
  );
  await ensureMysqlColumn('posts', 'accepted_reply_id', 'INT NULL');
  await ensureMysqlColumn('replies', 'parent_reply_id', 'INT NULL');
  await ensureMysqlColumn('replies', 'is_accepted', 'INT NOT NULL DEFAULT 0');
  await ensureMysqlColumn('attachments', 'content', 'LONGBLOB NULL');
  await ensureMysqlColumn(
    'articles',
    'category',
    "VARCHAR(64) NOT NULL DEFAULT 'Other'",
  );
  await ensureMysqlColumn('articles', 'cover_image', 'VARCHAR(255) NULL');
  await ensureMysqlColumn('articles', 'views', 'INT NOT NULL DEFAULT 0');
  await ensureMysqlColumn('articles', 'likes', 'INT NOT NULL DEFAULT 0');
  await ensureMysqlColumn(
    'articles',
    'approval_status',
    "VARCHAR(32) NOT NULL DEFAULT 'approved'",
  );
  await ensureMysqlColumn(
    'articles',
    'updated_at',
    'DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)',
  );
  await ensureMysqlColumn('article_attachments', 'content', 'LONGBLOB NULL');
  await ensureMysqlColumn('notifications', 'article_id', 'INT NULL');
  await pool.query(`ALTER TABLE notifications MODIFY post_id INT NULL`);
  if (await mysqlHasConstraint('notifications_type_check')) {
    try {
      await pool.query(`ALTER TABLE notifications DROP CHECK notifications_type_check`);
    } catch {
      try {
        await pool.query(
          `ALTER TABLE notifications DROP CONSTRAINT notifications_type_check`,
        );
      } catch {
        // Older MySQL may ignore CHECK constraints.
      }
    }
  }
  if (!(await mysqlHasConstraint('notifications_type_check'))) {
    try {
      await pool.query(
        `ALTER TABLE notifications
           ADD CONSTRAINT notifications_type_check
           CHECK (type IN ('mention', 'reply', 'accepted_solution', 'article_approval', 'new_discussion'))`,
      );
    } catch {
      // Ignore if the engine does not support CHECK replacement.
    }
  }
  if (!(await mysqlHasConstraint('notifications_article_fk'))) {
    try {
      await pool.query(
        `ALTER TABLE notifications
           ADD CONSTRAINT notifications_article_fk
           FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE`,
      );
    } catch {
      // Ignore if the column or table is not ready yet.
    }
  }

  if (!(await mysqlHasConstraint('posts_accepted_reply_fk'))) {
    await pool.query(
      `ALTER TABLE posts
         ADD CONSTRAINT posts_accepted_reply_fk
         FOREIGN KEY (accepted_reply_id) REFERENCES replies(id)`,
    );
  }
  if (
    (await mysqlHasColumn('replies', 'parent_reply_id')) &&
    !(await mysqlHasConstraint('replies_parent_fk'))
  ) {
    await pool.query(
      `ALTER TABLE replies
         ADD CONSTRAINT replies_parent_fk
         FOREIGN KEY (parent_reply_id) REFERENCES replies(id) ON DELETE CASCADE`,
    );
  }

  await ensureMysqlIndex(
    'idx_posts_created_at',
    'CREATE INDEX idx_posts_created_at ON posts(created_at DESC)',
  );
  await ensureMysqlIndex(
    'idx_replies_post_id',
    'CREATE INDEX idx_replies_post_id ON replies(post_id)',
  );
  await ensureMysqlIndex(
    'idx_replies_parent',
    'CREATE INDEX idx_replies_parent ON replies(parent_reply_id)',
  );
  await ensureMysqlIndex(
    'idx_attachments_post_id',
    'CREATE INDEX idx_attachments_post_id ON attachments(post_id)',
  );
  await ensureMysqlIndex(
    'idx_attachments_reply_id',
    'CREATE INDEX idx_attachments_reply_id ON attachments(reply_id)',
  );
  await ensureMysqlIndex(
    'idx_mentions_post_id',
    'CREATE INDEX idx_mentions_post_id ON mentions(post_id)',
  );
  await ensureMysqlIndex(
    'idx_mentions_reply_id',
    'CREATE INDEX idx_mentions_reply_id ON mentions(reply_id)',
  );
  await ensureMysqlIndex(
    'idx_notifications_user',
    'CREATE INDEX idx_notifications_user ON notifications(user_id, created_at DESC)',
  );
  await ensureMysqlIndex(
    'idx_notifications_article',
    'CREATE INDEX idx_notifications_article ON notifications(article_id)',
  );
  await ensureMysqlIndex(
    'idx_password_resets_token',
    'CREATE INDEX idx_password_resets_token ON password_resets(token)',
  );
  // MySQL unique indexes treat NULL as distinct, so post reactions (reply_id NULL)
  // and reply reactions (post_id NULL) can share these keys safely.
  await ensureMysqlIndex(
    'idx_reactions_post_unique',
    'CREATE UNIQUE INDEX idx_reactions_post_unique ON reactions(user_id, post_id, kind)',
  );
  await ensureMysqlIndex(
    'idx_reactions_reply_unique',
    'CREATE UNIQUE INDEX idx_reactions_reply_unique ON reactions(user_id, reply_id, kind)',
  );
  await ensureMysqlIndex(
    'idx_thoughts_created_at',
    'CREATE INDEX idx_thoughts_created_at ON thoughts(created_at DESC)',
  );
  await ensureMysqlIndex(
    'idx_articles_created_at',
    'CREATE INDEX idx_articles_created_at ON articles(created_at DESC)',
  );
  await ensureMysqlIndex(
    'idx_articles_category',
    'CREATE INDEX idx_articles_category ON articles(category)',
  );
  await ensureMysqlIndex(
    'idx_article_attachments_article',
    'CREATE INDEX idx_article_attachments_article ON article_attachments(article_id)',
  );
  await ensureMysqlIndex(
    'idx_post_bookmarks_user',
    'CREATE INDEX idx_post_bookmarks_user ON post_bookmarks(user_id, created_at DESC)',
  );
  await ensureMysqlIndex(
    'idx_discussion_drafts_user',
    'CREATE INDEX idx_discussion_drafts_user ON discussion_drafts(user_id, updated_at DESC)',
  );
}

async function publishExistingDiscussions() {
  // Discussions no longer require admin approval — publish any leftover
  // pending/rejected posts so Saved Discussions and the feed stay consistent.
  await execRaw(
    `UPDATE posts
     SET approval_status = 'approved'
     WHERE COALESCE(approval_status, 'approved') != 'approved'`,
  );
}

async function init() {
  if (useMysql) {
    let lastError = null;
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      try {
        const [rows] = await pool.query('SELECT DATABASE() AS db');
        const current = rows[0]?.db;
        if (current !== mysqlConfig.database) {
          throw new Error(
            `Connected to unexpected database ${current || '(none)'}; expected ${mysqlConfig.database}.`,
          );
        }
        lastError = null;
        break;
      } catch (err) {
        lastError = err;
        console.error(
          `MySQL connection attempt ${attempt} failed: ${err.message}`,
        );
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
    if (lastError) {
      console.error(
        'Could not connect to MySQL. Set MYSQL_HOST, MYSQL_PORT, MYSQL_USER, MYSQL_PASSWORD, and MYSQL_DATABASE, or a mysql:// DATABASE_URL. On RDS this app uses only the discussions database.',
      );
      throw lastError;
    }
    await migrateMysql();
    await publishExistingDiscussions();
    console.log(
      `MySQL database: ${mysqlConfig.host}${mysqlConfig.port ? `:${mysqlConfig.port}` : ''}/${mysqlConfig.database}`,
    );
    return;
  }
  if (usePg) {
    let lastError = null;
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      try {
        await pool.query('SELECT 1');
        lastError = null;
        break;
      } catch (err) {
        lastError = err;
        console.error(
          `Postgres connection attempt ${attempt} failed: ${err.message}`,
        );
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
    if (lastError) {
      console.error(
        'Could not connect using DATABASE_URL. On Render, use the Internal Database URL of a Postgres database in the same region as this web service.',
      );
      throw lastError;
    }
    await execScript(postgresSchema);
    await publishExistingDiscussions();
    let host = 'postgres';
    try {
      const parsed = new URL(databaseUrl);
      host = `${parsed.hostname}${parsed.port ? `:${parsed.port}` : ''}/${parsed.pathname.replace(/^\//, '')}`;
    } catch {
      // Keep the generic label. Never print the connection string.
    }
    console.log(`Postgres database: ${host}`);
    return;
  }
  await migrateSqlite();
  await publishExistingDiscussions();
}

await init();

const db = {
  prepare,
  transaction,
  driver: useMysql ? 'mysql' : usePg ? 'postgres' : 'sqlite',
};

export default db;
