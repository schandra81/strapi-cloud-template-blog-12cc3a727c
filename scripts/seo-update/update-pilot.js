'use strict';

/**
 * Bulk-apply pilot SEO content bundles to Strapi blog posts.
 * Reads every JSON in ./pilot and updates + publishes the matching post via
 * the Document Service. Boots Strapi headless (no HTTP port). Run with a small
 * DB pool while the dev server is stopped:
 *   DATABASE_POOL_MIN=0 DATABASE_POOL_MAX=3 node scripts/seo-update/update-pilot.js
 */
const fs = require('fs');
const path = require('path');

const UID = 'api::blog-post.blog-post';
const DIR = path.join(__dirname, 'pilot');

// slug -> category slug (for a correct stored canonical URL)
const CAT = {
  'how-do-vending-machine-commissions-work': 'vending-faq',
  'best-vending-machines-for-hospitals': 'vending-for-healthcare',
  'vending-franchise-royalty-fees': 'vending-franchises',
};

const clamp = (s, n) => {
  s = (s || '').trim();
  return s.length > n ? s.slice(0, n).trim() : s;
};

async function main() {
  const { createStrapi, compileStrapi } = require('@strapi/strapi');
  const app = await createStrapi(await compileStrapi()).load();
  app.log.level = 'error';

  try {
    const docs = app.documents(UID);
    const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json'));
    for (const f of files) {
      const d = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
      const words = (d.body || '').split(/\s+/).filter(Boolean).length;
      const readingTime = Math.max(1, Math.round(words / 225));
      const cat = CAT[d.slug] || 'vending-faq';
      const canonical = `https://www.letusvending.com/${cat}/${d.slug}`;

      const data = {
        excerpt: clamp(d.excerpt, 160),
        body: d.body,
        ...(d.blogHeading ? { blogHeading: d.blogHeading } : {}),
        readingTime,
        faqItems: (d.faqs || []).map((x) => ({ question: x.question, answer: x.answer })),
        ...(d.blogPoints
          ? {
              blogPoints: {
                heading: d.blogPoints.heading,
                points: (d.blogPoints.points || []).map((t) => ({ text: t })),
              },
            }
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
            dateModified: '2026-06-07',
            mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
          },
        },
      };

      await docs.update({ documentId: d.documentId, data });
      await docs.publish({ documentId: d.documentId });
      console.log(
        `updated ${d.slug} | words=${words} rt=${readingTime} faqs=${data.faqItems.length} pts=${data.blogPoints ? data.blogPoints.points.length : 0}`
      );
    }
    console.log('--- PILOT SAVE COMPLETE ---');
  } finally {
    await app.destroy();
  }
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
