'use strict';
/**
 * Secure file storage for uploaded images and the lead magnet.
 * - Files live outside /public, under UPLOAD_DIR, with random names.
 * - Type is verified from magic bytes, not the client-supplied MIME type.
 * - SVG/HTML are rejected (XSS vectors). Images are served with nosniff;
 *   the lead magnet is only served through signed, per-lead download links.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../config');
const db = require('../db');

const LIMITS = { image: 8 * 1024 * 1024, lead_magnet: 40 * 1024 * 1024 };

function sniff(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg', kind: 'image' };
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png', kind: 'image' };
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return { mime: 'image/webp', ext: 'webp', kind: 'image' };
  if (buf.slice(4, 12).toString() === 'ftypavif') return { mime: 'image/avif', ext: 'avif', kind: 'image' };
  if (buf.slice(0, 5).toString() === '%PDF-') return { mime: 'application/pdf', ext: 'pdf', kind: 'document' };
  return null;
}

function ensureDir() {
  fs.mkdirSync(config.uploadDir, { recursive: true });
}

/** Persists an uploaded buffer. kind: 'image' | 'lead_magnet'. Throws with a user-safe message. */
function saveUpload({ buffer, originalName, kind, altText, user }) {
  if (!buffer || !buffer.length) throw new Error('The file is empty.');
  if (buffer.length > LIMITS[kind]) throw new Error(`File is too large (max ${Math.round(LIMITS[kind] / 1048576)} MB).`);
  const type = sniff(buffer);
  if (!type) throw new Error('Unsupported file type. Use JPG, PNG, WebP or AVIF for images, and PDF for the lead magnet.');
  if (kind === 'image' && type.kind !== 'image') throw new Error('Please upload an image (JPG, PNG, WebP or AVIF).');
  if (kind === 'lead_magnet' && type.mime !== 'application/pdf') throw new Error('The lead magnet must be a PDF.');
  ensureDir();
  const stored = `${crypto.randomBytes(16).toString('hex')}.${type.ext}`;
  fs.writeFileSync(path.join(config.uploadDir, stored), buffer, { mode: 0o640 });
  const safeOriginal = String(originalName || '').replace(/[^\w.\- ]+/g, '_').slice(0, 120);
  const r = db
    .get()
    .prepare('INSERT INTO media (kind, stored_name, original_name, mime, size, alt_text, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(kind, stored, safeOriginal, type.mime, buffer.length, altText || '', user || 'system', db.now());
  return r.lastInsertRowid;
}

function getMedia(id) {
  if (!id || !/^\d+$/.test(String(id))) return null;
  return db.get().prepare('SELECT * FROM media WHERE id = ?').get(Number(id)) || null;
}

function filePath(media) {
  const p = path.join(config.uploadDir, path.basename(media.stored_name));
  return fs.existsSync(p) ? p : null;
}

function deleteMedia(id) {
  const m = getMedia(id);
  if (!m) return false;
  const p = filePath(m);
  if (p) fs.unlinkSync(p);
  db.get().prepare('DELETE FROM media WHERE id = ?').run(m.id);
  return true;
}

function imageUrl(id) {
  const m = getMedia(id);
  return m && m.kind === 'image' ? `/media/${m.stored_name}` : '';
}

/** Minimal valid one-page PDF used as a clearly-labelled placeholder until the real framework is uploaded. */
function placeholderPdf() {
  const lines = [
    'PLACEHOLDER - THE EUR 30K CLIENT ECOSYSTEM',
    '',
    'This is a placeholder file, not the real framework.',
    'Upload the final PDF in Admin > Funnel > Media & lead magnet.',
  ];
  const text = lines.map((l, i) => `BT /F1 ${i === 0 ? 16 : 11} Tf 60 ${760 - i * 24} Td (${l.replace(/[()\\]/g, '')}) Tj ET`).join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out);
}

module.exports = { saveUpload, getMedia, filePath, deleteMedia, imageUrl, placeholderPdf, sniff, LIMITS };
