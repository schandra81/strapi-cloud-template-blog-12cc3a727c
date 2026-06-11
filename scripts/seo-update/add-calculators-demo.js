'use strict';

/**
 * Demo: attach one interactive calculator block to four topically-relevant
 * published posts (one per calcType) so the rich blog layout renders all four.
 * Boots Strapi headless — RUN WITH THE DEV SERVER STOPPED:
 *   DATABASE_POOL_MIN=0 DATABASE_POOL_MAX=3 node scripts/seo-update/add-calculators-demo.js
 *
 * Idempotent: strips any existing calculator block before re-appending, so it
 * can be re-run safely. Other (non-calculator) content blocks are preserved.
 */
const UID = 'api::blog-post.blog-post';

// slug -> { calcType, heading }
const DEMO = {
  'how-much-money-can-you-make-in-vending': { calcType: 'roi', heading: 'Estimate your vending earnings' },
  'how-do-vending-machine-commissions-work': { calcType: 'commission', heading: 'Estimate your vending commission' },
  'how-much-electricity-does-a-vending-machine-use': { calcType: 'energy', heading: "Estimate a machine's energy cost" },
  'cost-of-micro-market-services': { calcType: 'micro-market', heading: 'Size your micro-market' },
};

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

  // Confirm the component is registered in this build.
  const hasComp = !!app.components['blocks.calculator'];
  console.log(`blocks.calculator registered: ${hasComp}`);
  if (!hasComp) { console.log('ABORT: calculator component not loaded.'); await app.destroy(); process.exit(2); }

  const docs = app.documents(UID);
  try {
    for (const [slug, cfg] of Object.entries(DEMO)) {
      const found = await withRetry(() =>
        docs.findMany({ filters: { slug }, status: 'published', limit: 1, populate: { category: true, contentBlocks: true } })
      );
      const post = found && found[0];
      if (!post) { console.log(`SKIP ${slug} (no published post)`); continue; }

      const existing = Array.isArray(post.contentBlocks) ? post.contentBlocks : [];
      const kept = existing
        .filter((b) => b && b.__component !== 'blocks.calculator')
        .map((b) => { const { id, ...rest } = b; return rest; }); // drop ids so DZ re-creates cleanly
      const blocks = [...kept, { __component: 'blocks.calculator', calcType: cfg.calcType, heading: cfg.heading }];

      await withRetry(() => docs.update({ documentId: post.documentId, data: { contentBlocks: blocks } }));
      await withRetry(() => docs.publish({ documentId: post.documentId }));
      const catSlug = post.category && post.category.slug ? post.category.slug : '(no-category)';
      console.log(`OK  ${slug}  [${cfg.calcType}]  ->  /${catSlug}/${slug}`);
    }
    console.log('--- DONE ---');
  } finally {
    await app.destroy();
  }
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
