'use strict';

/**
 * Apply merged article bodies to blog posts. Reads <slug>.merged.md files (each
 * a complete, non-redundant article that already integrates the OldContent
 * playbook into the SEO body) and REPLACES the post body, then republishes.
 * Boots Strapi headless — RUN WITH THE DEV SERVER STOPPED:
 *   DATABASE_POOL_MIN=0 DATABASE_POOL_MAX=3 node scripts/seo-update/apply-merged-bodies.js
 *
 * Modes (env):
 *   MERGED_DIR=<path>   directory of <slug>.merged.md (default D:\...\merge-src)
 *   DEMO_SLUG=<slug>    only that post (prints category for the verify URL)
 *   LIMIT=<n>           only the first n files
 *   CONCURRENCY=<n>     worker pool (default 6)
 *
 * Full body replace -> any previously appended <!--lv-playbook--> region is gone.
 * Idempotent: re-applying the same .merged.md yields the same body.
 */
const fs = require('fs');
const path = require('path');

const UID = 'api::blog-post.blog-post';
const DIR = process.env.MERGED_DIR || 'D:\\Workdir\\Ownwork\\letusvending\\merge-src';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function withRetry(fn, tries = 4) {
  for (let i = 1; ; i++) {
    try { return await fn(); }
    catch (e) {
      const msg = (e && e.message) || '';
      const transient = /Connection|ECONNRESET|terminated|timeout|ETIMEDOUT|EPIPE|socket|pool/i.test(msg);
      if (i >= tries || !transient) throw e;
      await sleep(1500 * i);
    }
  }
}
process.on('unhandledRejection', (e) => console.log('unhandledRejection:', (e && e.message) || e));

async function main() {
  const { createStrapi, compileStrapi } = require('@strapi/strapi');
  const app = await createStrapi(await compileStrapi()).load();
  app.log.level = 'error';
  const docs = app.documents(UID);

  let files = fs.readdirSync(DIR).filter((f) => f.endsWith('.merged.md'));
  if (process.env.DEMO_SLUG) files = files.filter((f) => f === `${process.env.DEMO_SLUG}.merged.md`);
  if (process.env.LIMIT) files = files.slice(0, Number(process.env.LIMIT));
  console.log(`Applying ${files.length} merged body(ies) from ${DIR}`);

  let ok = 0, skip = 0, fail = 0;
  try {
    async function processOne(f) {
      const slug = f.replace(/\.merged\.md$/, '');
      let body;
      try { body = fs.readFileSync(path.join(DIR, f), 'utf8'); }
      catch (e) { console.log(`SKIP ${slug} (read: ${e.message})`); return 'skip'; }
      if (!body || body.trim().length < 200) { console.log(`SKIP ${slug} (too short)`); return 'skip'; }

      let found;
      try {
        found = await withRetry(() =>
          docs.findMany({ filters: { slug }, status: 'published', limit: 1, populate: process.env.DEMO_SLUG ? { category: true } : {} })
        );
      } catch (e) { console.log(`FAIL ${slug} (lookup): ${e.message}`); return 'fail'; }
      const post = found && found[0];
      if (!post) { console.log(`SKIP ${slug} (no published post)`); return 'skip'; }

      const words = body.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
      const readingTime = Math.max(1, Math.round(words / 225));
      try {
        await withRetry(() => docs.update({ documentId: post.documentId, data: { body, readingTime } }));
        await withRetry(() => docs.publish({ documentId: post.documentId }));
      } catch (e) { console.log(`FAIL ${slug}: ${e.message}`); return 'fail'; }

      if (process.env.DEMO_SLUG) {
        const cat = post.category && post.category.slug ? post.category.slug : '(no-category)';
        console.log(`OK  ${slug}  (${words} words, ~${readingTime} min)  ->  /${cat}/${slug}`);
      }
      return 'ok';
    }

    const CONCURRENCY = Number(process.env.CONCURRENCY || 6);
    let idx = 0;
    async function worker() {
      while (idx < files.length) {
        const r = await processOne(files[idx++]);
        if (r === 'ok') { ok++; if (ok % 25 === 0) console.log(`...applied ${ok}`); }
        else if (r === 'skip') skip++; else fail++;
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
    console.log(`--- DONE --- applied=${ok} skipped=${skip} failed=${fail}`);
  } finally {
    await app.destroy();
  }
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
