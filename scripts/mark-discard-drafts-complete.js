/**
 * Marks Strapi's one-time v4→v5 discard-drafts migration as complete.
 *
 * Use when your database was imported or built already in Strapi 5 shape
 * (document_id + separate published/draft rows per entry). Running the
 * real migration again would duplicate rows and hang on large component tables.
 *
 * Usage: node scripts/mark-discard-drafts-complete.js
 */

const fs = require('fs');
const path = require('path');
const knex = require('knex');

const envPath = path.join(__dirname, '..', '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

const MIGRATION_NAME = 'core::5.0.0-discard-drafts';

const DP_TABLES = [
  'blog_posts',
  'blog_categories',
  'blog_sections',
  'cities',
  'industries',
  'landing_pages',
  'operator_pages',
];

async function main() {
  const db = knex({
    client: process.env.DATABASE_CLIENT || 'postgres',
    connection: {
      host: process.env.DATABASE_HOST,
      port: Number(process.env.DATABASE_PORT || 5432),
      database: process.env.DATABASE_NAME,
      user: process.env.DATABASE_USERNAME,
      password: process.env.DATABASE_PASSWORD,
      ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== 'false' } : false,
    },
  });

  try {
    const existing = await db('strapi_migrations_internal').where({ name: MIGRATION_NAME }).first();
    if (existing) {
      console.log(`Migration "${MIGRATION_NAME}" is already recorded (id=${existing.id}). Nothing to do.`);
      return;
    }

    console.log('Checking draft/publish pairs…');
    for (const table of DP_TABLES) {
      const hasTable = await db.schema.hasTable(table);
      if (!hasTable) {
        console.log(`  skip ${table} (table missing)`);
        continue;
      }

      const hasPublishedAt = await db.schema.hasColumn(table, 'published_at');
      const hasDocumentId = await db.schema.hasColumn(table, 'document_id');
      if (!hasPublishedAt || !hasDocumentId) {
        console.warn(`  WARN ${table}: missing published_at or document_id — not Strapi 5 ready`);
        continue;
      }

      const missing = await db(`${table} as p`)
        .whereNotNull('p.published_at')
        .whereNotExists(
          db(`${table} as d`)
            .select(db.raw('1'))
            .whereRaw('d.document_id = p.document_id')
            .whereNull('d.published_at')
        )
        .count('* as count')
        .first();

      if (Number(missing.count) > 0) {
        throw new Error(
          `${table}: ${missing.count} published row(s) have no draft sibling. ` +
            'Fix data or run the real migration — do not mark complete.'
        );
      }

      const pub = await db(table).whereNotNull('published_at').count('* as c').first();
      const drf = await db(table).whereNull('published_at').count('* as c').first();
      console.log(`  OK ${table}: ${pub.c} published, ${drf.c} draft`);
    }

    await db('strapi_migrations_internal').insert({
      name: MIGRATION_NAME,
      time: new Date(),
    });

    console.log(`\nRecorded "${MIGRATION_NAME}" in strapi_migrations_internal.`);
    console.log('You can now run: npm run develop');
  } finally {
    await db.destroy();
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
