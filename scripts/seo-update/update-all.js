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
const DIR = path.join(__dirname, 'all');

const clamp = (s, n) => {
  s = (s || '').trim();
  return s.length > n ? s.slice(0, n).trim() : s;
};

async function main() {
  const { createStrapi, compileStrapi } = require('@strapi/strapi');
  const app = await createStrapi(await compileStrapi()).load();
  app.log.level = 'error';

  let ok = 0, skip = 0, fail = 0;
  try {
    const docs = app.documents(UID);
    const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json'));
    console.log(`Found ${files.length} content bundles to apply.`);

    for (const f of files) {
      let d;
      try {
        d = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
      } catch (e) {
        console.log(`SKIP ${f} (bad JSON: ${e.message})`);
        skip++; continue;
      }
      if (!d.slug || !d.body) { console.log(`SKIP ${f} (missing slug/body)`); skip++; continue; }

      // Resolve the post by slug (drafts + published share the slug/documentId).
      const found = await docs.findMany({ filters: { slug: d.slug }, limit: 1, status: 'published' });
      const post = found && found[0];
      if (!post) { console.log(`SKIP ${d.slug} (no matching post)`); skip++; continue; }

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
            dateModified: '2026-06-08',
            mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
          },
        },
      };

      try {
        await docs.update({ documentId: post.documentId, data });
        await docs.publish({ documentId: post.documentId });
        ok++;
        if (ok % 25 === 0) console.log(`...published ${ok}`);
      } catch (e) {
        console.log(`FAIL ${d.slug}: ${e.message}`);
        fail++;
      }
    }
    console.log(`--- DONE --- published=${ok} skipped=${skip} failed=${fail}`);
  } finally {
    await app.destroy();
  }
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
