'use strict';

const { createCoreController } = require('@strapi/strapi').factories;
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const UID = 'api::lead-capture.lead-capture';
const ALLOWED_CATEGORIES = ['facility-manager', 'vending-operator'];

// Protected guide storage — OUTSIDE the web root (Strapi only serves /public
// and /uploads), so files are reachable only through the tokenized endpoint.
function guidesDir() {
  return path.join(process.cwd(), 'private-uploads', 'guides');
}

// Resolve a slug to its guide file (any extension). Returns null if none.
function findGuide(slug) {
  const safe = String(slug || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (!safe) return null;
  const dir = guidesDir();
  if (!fs.existsSync(dir)) return null;
  const match = fs.readdirSync(dir).find((f) => {
    const dot = f.lastIndexOf('.');
    return dot > 0 && f.slice(0, dot).toLowerCase() === safe;
  });
  if (!match) return null;
  const ext = match.slice(match.lastIndexOf('.') + 1).toLowerCase();
  return { file: path.join(dir, match), fileName: match, ext };
}

const MIME = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  html: 'text/html',
};

module.exports = createCoreController(UID, ({ strapi }) => ({
  // GET /api/lead-captures/resource-info/:slug  → does a guide exist for this slug?
  async resourceInfo(ctx) {
    const g = findGuide(ctx.params.slug);
    if (!g) {
      ctx.body = { ok: false, error: 'No resource for this slug' };
      return;
    }
    ctx.body = { ok: true, slug: String(ctx.params.slug).toLowerCase(), extension: g.ext, fileName: g.fileName };
  },

  // POST /api/lead-captures/get-resource  → save lead, mint one-time token, return tokenized URL.
  async getResource(ctx) {
    const b = ctx.request.body || {};
    const name = String(b.name || '').trim();
    const email = String(b.email || '').trim().toLowerCase();
    const mobile = String(b.mobile || '').trim();
    const assetSlug = String(b.assetSlug || '').trim().toLowerCase();
    const assetType = String(b.assetType || '').trim();
    const sourceUrl = String(b.sourceUrl || '').trim();
    const rawCat = String(b.category || '').trim().toLowerCase();
    const category = ALLOWED_CATEGORIES.includes(rawCat) ? rawCat : 'facility-manager';

    if (name.length < 2) return ctx.badRequest('Name is required');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return ctx.badRequest('Valid email is required');
    if (!/^[a-z0-9-]+$/.test(assetSlug)) return ctx.badRequest('Invalid asset slug');

    const g = findGuide(assetSlug);
    if (!g) return ctx.notFound('Resource not available');

    const token = crypto.randomBytes(24).toString('hex'); // 48 hex chars
    const tokenExpiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();

    await strapi.documents(UID).create({
      data: { name, email, mobile, category, assetSlug, assetType: assetType || g.ext, sourceUrl, token, tokenExpiresAt, downloaded: false },
    });

    const strapiUrl = (process.env.PUBLIC_STRAPI_URL || `http://localhost:${process.env.PORT || 1337}`).replace(/\/+$/, '');
    ctx.body = { ok: true, downloadUrl: `${strapiUrl}/api/lead-captures/download/${token}`, fileName: g.fileName, category };
  },

  // GET /api/lead-captures/download/:token  → validate one-time token, stream the file.
  async download(ctx) {
    const token = String(ctx.params.token || '');
    if (!/^[a-f0-9]{32,}$/.test(token)) return ctx.badRequest('Invalid token');

    const rows = await strapi.documents(UID).findMany({ filters: { token }, limit: 1 });
    const lead = rows && rows[0];
    if (!lead) return ctx.notFound('Invalid download link');
    if (lead.downloaded) { ctx.status = 410; ctx.body = { ok: false, error: 'This download link has already been used.' }; return; }
    if (lead.tokenExpiresAt && new Date(lead.tokenExpiresAt).getTime() < Date.now()) {
      ctx.status = 410; ctx.body = { ok: false, error: 'This download link has expired.' }; return;
    }

    const g = findGuide(lead.assetSlug);
    if (!g) return ctx.notFound('File not found');

    // Mark used FIRST (one-time / hardened) so a retry can't re-download.
    await strapi.documents(UID).update({ documentId: lead.documentId, data: { downloaded: true, downloadedAt: new Date().toISOString() } });

    ctx.set('Content-Disposition', `attachment; filename="${g.fileName}"`);
    ctx.set('Cache-Control', 'no-store');
    ctx.type = MIME[g.ext] || 'application/octet-stream';
    ctx.body = fs.createReadStream(g.file);
  },
}));
