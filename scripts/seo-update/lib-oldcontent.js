'use strict';

/**
 * Convert an OldContent "playbook" HTML file into a Markdown/`.lv-*` block that
 * can be appended to a blog-post body. The body renderer (marked, gfm, no
 * sanitizer) passes block-level HTML through verbatim, and blog-editorial.css
 * styles the `.lv-*` classes inside `.post-prose`.
 *
 * Source files are uniform, flat, template-generated. Elements seen:
 *   <h1>, <p class="subtitle"> (header)   -> section title + intro
 *   <h2>N. Title</h2>                      -> ### Title   (markdown -> TOC anchor)
 *   <p>…</p>                               -> markdown paragraph
 *   <ul class="checklist"><li><span class="box"></span>…</li></ul> -> <ul> bullets
 *   <ol class="steps"><li><strong>T</strong><p>D</p></li></ol>      -> <ol class="lv-process">
 *   <dl><dt>T</dt><dd>D</dd></dl>          -> <table class="lv-comparison"> (term|detail)
 *   <table>…</table>                       -> <table class="lv-comparison">…
 *
 * Pure + dependency-free so it can be unit-checked offline before any DB write.
 */

const START = '<!--lv-playbook-start-->';
const END = '<!--lv-playbook-end-->';

function decodeEntities(s) {
  if (!s) return '';
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

// Strip tags -> decode -> collapse whitespace. For plain-text cells/paragraphs.
function text(html) {
  return decodeEntities(String(html || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

// Escape the few chars that would break an HTML attribute/element we emit.
function esc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// Collapse a multi-line HTML block to a single line so marked treats it as one
// HTML block (a blank line inside an HTML block ends it).
const oneLine = (s) => s.replace(/\s*\n\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();

function liItems(listHtml) {
  return Array.from(String(listHtml).matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)).map((m) => m[1]);
}

function convertChecklist(ulHtml) {
  const items = liItems(ulHtml)
    .map((li) => text(li.replace(/<span\b[^>]*class="box"[^>]*>\s*<\/span>/gi, '')))
    .filter(Boolean)
    .map((t) => `<li>${esc(t)}</li>`);
  if (!items.length) return '';
  return oneLine(`<ul>${items.join('')}</ul>`);
}

function convertSteps(olHtml) {
  const items = liItems(olHtml)
    .map((li, i) => {
      const strong = li.match(/<strong\b[^>]*>([\s\S]*?)<\/strong>/i);
      const para = li.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i);
      let title = strong ? text(strong[1]) : '';
      let desc = para ? text(para[1]) : '';
      if (!title) {
        // No <strong>: use the whole li text as the title.
        title = text(li.replace(/<p\b[^>]*>[\s\S]*?<\/p>/i, ''));
      }
      if (!title && !desc) return '';
      const num = String(i + 1).padStart(2, '0');
      return (
        `<li class="lv-process-step">` +
        `<div class="lv-process-num">STEP ${num}</div>` +
        `<h4>${esc(title)}</h4>` +
        (desc ? `<p>${esc(desc)}</p>` : '') +
        `</li>`
      );
    })
    .filter(Boolean);
  if (!items.length) return '';
  return oneLine(`<ol class="lv-process">${items.join('')}</ol>`);
}

function convertDl(dlHtml) {
  const pairs = Array.from(
    String(dlHtml).matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/gi)
  ).map((m) => `<tr><td>${esc(text(m[1]))}</td><td>${esc(text(m[2]))}</td></tr>`);
  if (!pairs.length) return '';
  return oneLine(`<table class="lv-comparison"><tbody>${pairs.join('')}</tbody></table>`);
}

function convertTable(tableHtml) {
  // Add the comparison class and pass the (valid) inner table HTML through.
  const withClass = String(tableHtml).replace(/^<table\b[^>]*>/i, '<table class="lv-comparison">');
  return oneLine(withClass);
}

function convertH2(h2Html) {
  const t = text(h2Html).replace(/^\s*\d+[.)]\s*/, ''); // drop leading "3. "
  return t ? `### ${t}` : '';
}

const BLOCK_RX =
  /<h2\b[^>]*>[\s\S]*?<\/h2>|<p\b[^>]*>[\s\S]*?<\/p>|<ul\b[^>]*>[\s\S]*?<\/ul>|<ol\b[^>]*>[\s\S]*?<\/ol>|<dl\b[^>]*>[\s\S]*?<\/dl>|<table\b[^>]*>[\s\S]*?<\/table>/gi;

/** Convert a full OldContent HTML document into { title, subtitle, markdown }. */
function convertHtmlToPlaybook(html) {
  const src = String(html || '');
  const title = text((src.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || '');
  const subtitle = text((src.match(/<p\b[^>]*class="subtitle"[^>]*>([\s\S]*?)<\/p>/i) || [])[1] || '');

  let body = (src.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i) || [, src])[1];
  body = body
    .replace(/<header\b[^>]*>[\s\S]*?<\/header>/i, '')
    .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/i, '');

  const parts = [];
  for (const m of body.matchAll(BLOCK_RX)) {
    const block = m[0];
    const tag = block.slice(1, 6).toLowerCase();
    let out = '';
    if (tag.startsWith('h2')) out = convertH2(block);
    else if (tag.startsWith('p')) {
      const t = text(block);
      out = t ? t : '';
    } else if (tag.startsWith('ul')) out = convertChecklist(block);
    else if (tag.startsWith('ol')) out = convertSteps(block);
    else if (tag.startsWith('dl')) out = convertDl(block);
    else if (tag.startsWith('tabl')) out = convertTable(block);
    if (out) parts.push(out);
  }

  const heading = title || 'The complete playbook';
  const lines = [START, '', `## ${heading}`];
  if (subtitle) lines.push('', `*${subtitle}*`);
  for (const p of parts) lines.push('', p);
  lines.push('', END);
  return { title: heading, subtitle, markdown: lines.join('\n') };
}

/** Append (or replace) the playbook region in an existing markdown body. */
function applyToBody(existingBody, playbookMarkdown) {
  const base = String(existingBody || '')
    .replace(new RegExp(`\\n*${START}[\\s\\S]*?${END}\\n*`, 'g'), '')
    .replace(/\s+$/, '');
  return `${base}\n\n${playbookMarkdown}\n`;
}

module.exports = { convertHtmlToPlaybook, applyToBody, decodeEntities, START, END };
