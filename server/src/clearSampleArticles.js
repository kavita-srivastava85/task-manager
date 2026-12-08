import db from './db.js';

/**
 * One-time cleanup of demo articles previously inserted by seedSampleArticles.
 * Does not seed anything. Safe to run on every boot (idempotent).
 * Employee-written articles with other titles are left alone.
 */
const SAMPLE_TITLES = [
  'Top 10 Productivity Tools for 2026',
  'How to Build Habits That Actually Stick',
  'Learning in Public: A Practical Playbook',
  'Career Growth Without Burning Out',
  'Innovation Rituals for Small Teams',
];

const placeholders = SAMPLE_TITLES.map(() => '?').join(', ');
const rows = await db
  .prepare(`SELECT id, title FROM articles WHERE title IN (${placeholders})`)
  .all(...SAMPLE_TITLES);

if (rows.length === 0) {
  console.log('No sample articles to clear.');
} else {
  await db.transaction(async () => {
    for (const row of rows) {
      // Related likes / bookmarks / attachments cascade via FK.
      await db.prepare(`DELETE FROM articles WHERE id = ?`).run(row.id);
    }
  })();
  console.log(
    `Cleared ${rows.length} sample article(s): ${rows.map((r) => r.title).join('; ')}`,
  );
}
