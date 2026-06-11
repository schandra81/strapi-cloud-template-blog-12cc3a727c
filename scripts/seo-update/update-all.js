'use strict';

/**
 * Apply all generated content bundles in ./all to Strapi blog posts.
 * For each <slug>.json: look up the post by slug, update its content
 * (excerpt/body/blogHeading/readingTime/faqItems/blogPoints/seo) and PUBLISH.
 *
 * Boots Strapi headless (no HTTP port). Run with the dev server stopped:
 *   DATABASE_POOL_MIN=0 DATABASE_POOL_MAX=3 node scripts/seo-update/update-all.js
 */
const fs = require('fs');
const path = require('path');

const UID = 'api::blog-post.blog-post';
// Bundles live OUTSIDE the Strapi project so `strapi develop`'s file-watcher
// doesn't auto-restart 1338 on every bundle write (that churn saturated the
// connection pooler and crashed Strapi).
const DIR = process.env.BUNDLE_DIR || 'D:\\Workdir\\Ownwork\\letusvending\\bundles';

const clamp = (s, n) => {
  s = (s || '').trim();
  return s.length > n ? s.slice(0, n).trim() : s;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Retry transient transaction-pooler connection drops instead of crashing.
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
// A late pool error must not abort the whole run.
process.on('unhandledRejection', (e) => console.log('unhandledRejection:', (e && e.message) || e));

async function main() {
  const { createStrapi, compileStrapi } = require('@strapi/strapi');
  const app = await createStrapi(await compileStrapi()).load();
  app.log.level = 'error';

  let ok = 0, skip = 0, fail = 0;
  try {
    const docs = app.documents(UID);
    // Optional incremental mode: only publish bundles modified within the last
    // SINCE_MINUTES (avoids re-publishing the whole growing set every window).
    const sinceMin = process.env.SINCE_MINUTES ? Number(process.env.SINCE_MINUTES) : 0;
    const cutoff = sinceMin > 0 ? Date.now() - sinceMin * 60000 : 0;
    let files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json'));
    if (cutoff) files = files.filter((f) => fs.statSync(path.join(DIR, f)).mtimeMs >= cutoff);
    console.log(`Found ${files.length} content bundles to apply${cutoff ? ` (modified in last ${sinceMin} min)` : ''}.`);

    async function processOne(f) {
      let d;
      try {
        d = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
      } catch (e) { console.log(`SKIP ${f} (bad JSON: ${e.message})`); return 'skip'; }
      if (!d.slug || !d.body) { console.log(`SKIP ${f} (missing slug/body)`); return 'skip'; }

      let found;
      try {
        found = await withRetry(() => docs.findMany({ filters: { slug: d.slug }, limit: 1, status: 'published' }));
      } catch (e) { console.log(`FAIL ${d.slug} (lookup): ${e.message}`); return 'fail'; }
      const post = found && found[0];
      if (!post) { console.log(`SKIP ${d.slug} (no matching post)`); return 'skip'; }

      const words = (d.body || '').split(/\s+/).filter(Boolean).length;
      const readingTime = Math.max(1, Math.round(words / 225));
      const cat = d.category || 'vending-faq';
      const canonical = `https://www.letusvending.com/${cat}/${d.slug}`;

      const data = {
        excerpt: clamp(d.excerpt, 160),
        body: d.body,
        ...(d.blogHeading ? { blogHeading: d.blogHeading } : {}),
        readingTime,
        faqItems: (d.faqs || []).map((x) => ({ question: x.question, answer: x.answer })),
        ...(d.blogPoints
          ? { blogPoints: { heading: d.blogPoints.heading, points: (d.blogPoints.points || []).map((t) => ({ text: t })) } }
          : {}),
        seo: {
          metaTitle: clamp(d.metaTitle, 60),
          metaDescription: clamp(d.metaDescription, 155),
          canonicalUrl: canonical,
          ogTitle: clamp(d.metaTitle, 70),
          ogDescription: clamp(d.metaDescription, 300),
          twitterCard: 'summary_large_image',
          noIndex: false,
          keywords: d.keywords || '',
          structuredData: {
            '@context': 'https://schema.org',
            '@type': 'BlogPosting',
            headline: clamp(d.metaTitle, 110),
            description: clamp(d.metaDescription, 155),
            dateModified: '2026-06-09',
            mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
          },
        },
      };

      try {
        await withRetry(() => docs.update({ documentId: post.documentId, data }));
        await withRetry(() => docs.publish({ documentId: post.documentId }));
        return 'ok';
      } catch (e) { console.log(`FAIL ${d.slug}: ${e.message}`); return 'fail'; }
    }

    // Concurrent worker pool — per-post latency, not CPU, is the bottleneck.
    const CONCURRENCY = Number(process.env.CONCURRENCY || 6);
    let idx = 0;
    async function worker() {
      while (idx < files.length) {
        const r = await processOne(files[idx++]);
        if (r === 'ok') { ok++; if (ok % 25 === 0) console.log(`...published ${ok}`); }
        else if (r === 'skip') skip++; else fail++;
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
    console.log(`--- DONE --- published=${ok} skipped=${skip} failed=${fail}`);
  } finally {
    await app.destroy();
  }
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
