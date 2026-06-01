/**
 * Fixes common issues when Strapi 5 data was imported directly into Postgres
 * (bypassing Strapi's one-time discard-drafts migration).
 *
 * Usage: node scripts/fix-imported-database.js
 */

/** @typedef {import('knex').Knex} Knex */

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

/** @returns {Knex} */
function createDb() {
  return knex({
    client: process.env.DATABASE_CLIENT || 'postgres',
    connection: {
      host: process.env.DATABASE_HOST,
      port: Number(process.env.DATABASE_PORT || 5432),
      database: process.env.DATABASE_NAME,
      user: process.env.DATABASE_USERNAME,
      password: process.env.DATABASE_PASSWORD,
      ssl:
        process.env.DATABASE_SSL === 'true'
          ? { rejectUnauthorized: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== 'false' }
          : false,
    },
  });
}

/**
 * @param {Knex} db
 * @param {string} table
 */
async function ensurePrimaryKey(db, table) {
  const hasTable = await db.schema.hasTable(table);
  if (!hasTable) return;

  const { rows } = await db.raw(
    `SELECT 1 FROM pg_constraint WHERE conrelid = ?::regclass AND contype = 'p' LIMIT 1`,
    [table]
  );

  if (rows.length > 0) return;

  console.log(`  Adding PRIMARY KEY on ${table}(id)`);
  await db.raw(`ALTER TABLE "${table}" ADD CONSTRAINT "${table}_pkey" PRIMARY KEY (id)`);
}

/**
 * @param {Knex} db
 * @param {string} childTable
 * @param {string} parentTable
 * @param {string} [fkColumn]
 * @returns {Promise<number>}
 */
async function deleteOrphans(db, childTable, parentTable, fkColumn = 'entity_id') {
  const hasChild = await db.schema.hasTable(childTable);
  const hasParent = await db.schema.hasTable(parentTable);
  if (!hasChild || !hasParent) return 0;

  const deleted = await db(childTable)
    .whereNotExists(db(parentTable).select(db.raw('1')).whereRaw(`${parentTable}.id = ${childTable}.${fkColumn}`))
    .del();

  if (deleted > 0) {
    console.log(`  Removed ${deleted} orphan row(s) from ${childTable}`);
  }
  return deleted;
}

async function main() {
  const db = createDb();

  try {
    console.log('1. Ensuring primary keys…');
    await ensurePrimaryKey(db, 'city_industry_pages');

    console.log('2. Removing orphan city-industry-page rows…');
    await deleteOrphans(db, 'city_industry_pages_cmps', 'city_industry_pages');
    await deleteOrphans(db, 'city_industry_pages_city_lnk', 'city_industry_pages', 'city_industry_page_id');
    await deleteOrphans(db, 'city_industry_pages_industry_lnk', 'city_industry_pages', 'city_industry_page_id');

    console.log('3. Marking discard-drafts migration complete (if needed)…');
    const existing = await db('strapi_migrations_internal').where({ name: MIGRATION_NAME }).first();
    if (!existing) {
      await db('strapi_migrations_internal').insert({ name: MIGRATION_NAME, time: new Date() });
      console.log(`  Recorded ${MIGRATION_NAME}`);
    } else {
      console.log('  Already recorded.');
    }

    console.log('\nDone. Run: npm run develop');
    console.log('First start may take 10–20 minutes while Strapi syncs schema to Supabase.');
    console.log('You will NOT see discard-drafts Stage 1/5 logs anymore.');
  } finally {
    await db.destroy();
  }
}

main().catch((/** @type {unknown} */ err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
