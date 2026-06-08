'use strict';

/**
 * One-off SEO content upgrade for the "How Does Cashless Vending Work?" post.
 * Boots Strapi headless (no HTTP server) and writes via the Document Service,
 * so it needs no API token and won't clash with the running dev server.
 *
 * Run:  node scripts/seo-update/update-cashless.js
 */
const fs = require('fs');
const path = require('path');

const DOCUMENT_ID = 'qh5v02qst5tkickaydgpvp9h';
const UID = 'api::blog-post.blog-post';

const body = fs.readFileSync(path.join(__dirname, 'cashless-body.md'), 'utf8');

const excerpt =
  "Cashless vending lets shoppers tap a card or phone and get their snack in about 6 seconds. Here's how the readers, networks, and fees really work.";

const blogHeading = 'Tap-to-pay vending transactions, broken down second by second';

const faqItems = [
  {
    question: 'What payment methods do cashless vending machines accept?',
    answer:
      'Modern readers accept contactless tap-to-pay cards and phone wallets (Apple Pay, Google Pay, Samsung Pay), EMV chip cards, magnetic-stripe cards, and closed-loop options like campus cards or employee badges. Some operators also support QR-code and in-app payments. Contactless tap-to-pay is now the dominant method, at about 77% of cashless vending transactions.',
  },
  {
    question: 'How fast is a cashless vending payment?',
    answer:
      'The tap itself takes 1 to 2 seconds for purchases under about $5, which need no PIN or signature. Counting product selection, authorization over the cellular network, and dispensing, the full transaction completes in roughly 5 to 7 seconds. Chip-card and larger payments take slightly longer but are still usually under five seconds at the reader.',
  },
  {
    question: 'Are there fees for paying by card at a vending machine?',
    answer:
      'Customers almost never pay a surcharge — the price is the same whether you tap or use cash. The operator absorbs the processing cost, which typically runs about 3% to 6% of the sale depending on the provider and ticket size (for example, roughly 5.95% blended on small vends, or 2.5% plus 10 cents on larger ones), plus a small monthly device fee.',
  },
  {
    question: 'Are cashless vending transactions secure?',
    answer:
      'Yes. EMV chip and contactless payments generate a one-time cryptogram per transaction, point-to-point encryption scrambles card data the instant it is read, and tokenization replaces the card number for processing. Readers from major vendors are PCI DSS compliant, and no cardholder data is stored on the machine itself.',
  },
  {
    question: 'What happens if the card reader breaks or there is no cell signal?',
    answer:
      'For brief outages, readers use store-and-forward: small transactions are approved locally and uploaded once the connection returns, so a dropped signal rarely costs a sale. Telemetry also alerts the operator automatically when a reader fails, so it can be swapped quickly — usually as routine a fix as replacing an old bill validator.',
  },
  {
    question: 'Does cashless vending actually increase sales?',
    answer:
      'Consistently, yes. The average cashless ticket is about $2.24 versus $1.78 for cash — roughly a 37% increase — because customers without exact change can still buy and often add a second item. Cashless also reduces cash-handling costs and shrinkage, which is why about 71% of U.S. vending sales were cashless by 2025.',
  },
  {
    question: 'Why do some vending machines still take cash?',
    answer:
      'Many machines stay hybrid to serve unbanked or underbanked customers, accommodate people who prefer cash, comply with local rules on cash-free retail, and capture sales when a phone battery dies. Operators weigh the upkeep of a bill validator against the sales it still captures; the long-term trend is toward cashless, but good programs meet customers where they are.',
  },
];

const blogPoints = {
  heading: 'Why cashless vending wins for hosts and operators',
  description:
    'A cashless-ready machine matches how people already pay and quietly improves the economics of the whole program.',
  points: [
    { text: 'Faster checkout: a full tap-to-pay sale completes in about 5 to 7 seconds.' },
    { text: 'Higher revenue: the average cashless ticket runs ~37% above cash ($2.24 vs $1.78).' },
    { text: 'Lower overhead: less cash collection, counting, reconciliation, and shrinkage.' },
    { text: 'Stronger security: EMV, encryption, and tokenization protect every transaction.' },
    { text: 'Live visibility: telemetry flags low stock and reader faults before they cost a sale.' },
  ],
};

const seo = {
  metaTitle: 'How Does Cashless Vending Work? Tap-to-Pay Explained',
  metaDescription:
    'How cashless vending works: tap-to-pay readers process cards over cellular in ~6 seconds, plus the fees, security, and why most vending is cashless.',
  canonicalUrl: 'https://www.letusvending.com/vending-faq/how-does-cashless-vending-work',
  ogTitle: 'How Does Cashless Vending Work? The Tap-to-Pay Tech Explained',
  ogDescription:
    'A small reader on the machine handles tap-to-pay, chip, and mobile-wallet payments over a cellular link — the whole sale takes about 5 to 7 seconds.',
  twitterCard: 'summary_large_image',
  noIndex: false,
  keywords:
    'cashless vending, how does cashless vending work, vending card reader, tap to pay vending, mobile wallet vending, contactless vending payments, Nayax, Cantaloupe',
  structuredData: {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: 'How Does Cashless Vending Work?',
    description:
      'How cashless vending works: tap-to-pay readers authorize cards over cellular in ~6 seconds, plus the technology, fees, and security behind it.',
    author: { '@type': 'Organization', name: 'Let Us Vending' },
    publisher: { '@type': 'Organization', name: 'Let Us Vending' },
    datePublished: '2026-05-08',
    dateModified: '2026-06-07',
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': 'https://www.letusvending.com/vending-faq/how-does-cashless-vending-work',
    },
  },
};

async function main() {
  const { createStrapi, compileStrapi } = require('@strapi/strapi');
  const appContext = await compileStrapi();
  const app = await createStrapi(appContext).load();
  app.log.level = 'error';

  try {
    const docs = app.documents(UID);

    // Word count for an accurate reading time (~225 wpm).
    const words = body.replace(/[#>*`\-|]/g, ' ').split(/\s+/).filter(Boolean).length;
    const readingTime = Math.max(1, Math.round(words / 225));

    // Ensure a truthful editorial author exists, then connect it.
    const authorUid = 'api::author.author';
    const EDITOR_NAME = 'Let Us Vending Editorial Team';
    let author = (await app.documents(authorUid).findMany({
      filters: { name: EDITOR_NAME },
      limit: 1,
    }))[0];
    if (!author) {
      author = await app.documents(authorUid).create({
        data: { name: EDITOR_NAME, email: 'editorial@letusvending.com' },
      });
      console.log('Created author:', author.documentId);
    } else {
      console.log('Reusing author:', author.documentId);
    }

    const data = {
      excerpt,
      body,
      blogHeading,
      readingTime,
      faqItems,
      blogPoints,
      seo,
      author: author.documentId,
    };

    await docs.update({ documentId: DOCUMENT_ID, data });
    const published = await docs.publish({ documentId: DOCUMENT_ID });

    console.log('--- UPDATE COMPLETE ---');
    console.log('words:', words, '| readingTime:', readingTime, 'min');
    console.log('faqItems:', faqItems.length, '| blogPoints:', blogPoints.points.length);
    console.log('published versions:', published?.entries?.length ?? 'n/a');
  } finally {
    await app.destroy();
  }
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
