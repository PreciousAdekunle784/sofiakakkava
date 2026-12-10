'use strict';

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Inline formatting for admin-editable site copy. Escapes everything first, then
 * allows only: *italic serif emphasis*, **bold**, and line breaks.
 */
function inline(s) {
  return esc(s)
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
    .replace(/\n/g, '<br>');
}

/** Paragraph formatting: blank lines separate paragraphs. */
function paragraphs(s, cls = '') {
  const parts = String(s ?? '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const c = cls ? ` class="${esc(cls)}"` : '';
  return parts.map((p) => `<p${c}>${inline(p)}</p>`).join('\n');
}

/**
 * Minimal, safe Markdown for email bodies.
 * Supports: paragraphs, ## headings, - bullet lists, > pull quotes, **bold**, *italic*, [label](url).
 * `linkFn(url)` lets the caller rewrite links (click tracking). Only http(s) and {{merge}} links survive.
 */
function emailMarkdown(src, { linkFn = (u) => u, styles = {} } = {}) {
  const st = (k) => (styles[k] ? ` style="${styles[k]}"` : '');
  const inlineMd = (text) =>
    esc(text)
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, url) => {
        const raw = url.replace(/&amp;/g, '&');
        if (!/^https?:\/\//i.test(raw)) return label;
        return `<a href="${esc(linkFn(raw))}"${st('a')}>${label}</a>`;
      })
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*\n]+)\*/g, '<em>$1</em>');

  const blocks = String(src || '').replace(/\r\n?/g, '\n').split(/\n\s*\n/);
  const html = [];
  const text = [];
  for (const raw of blocks) {
    const block = raw.trim();
    if (!block) continue;
    const lines = block.split('\n');
    if (lines.every((l) => /^\s*[-•]\s+/.test(l))) {
      const items = lines.map((l) => l.replace(/^\s*[-•]\s+/, ''));
      html.push(`<ul${st('ul')}>${items.map((i) => `<li${st('li')}>${inlineMd(i)}</li>`).join('')}</ul>`);
      text.push(items.map((i) => `- ${stripMd(i)}`).join('\n'));
    } else if (/^##\s+/.test(block)) {
      const h = block.replace(/^##\s+/, '');
      html.push(`<h2${st('h2')}>${inlineMd(h)}</h2>`);
      text.push(stripMd(h).toUpperCase());
    } else if (lines.every((l) => /^>\s?/.test(l))) {
      const q = lines.map((l) => l.replace(/^>\s?/, '')).join('\n');
      html.push(`<blockquote${st('blockquote')}>${inlineMd(q).replace(/\n/g, '<br>')}</blockquote>`);
      text.push(stripMd(q));
    } else {
      html.push(`<p${st('p')}>${inlineMd(block).replace(/\n/g, '<br>')}</p>`);
      text.push(stripMd(block));
    }
  }
  return { html: html.join('\n'), text: text.join('\n\n') };
}

function stripMd(s) {
  return String(s)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1 ($2)')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1');
}

function money(n, currency = 'EUR') {
  if (n === null || n === undefined || n === '') return '';
  try {
    return new Intl.NumberFormat('en-IE', { style: 'currency', currency, maximumFractionDigits: 0 }).format(n);
  } catch {
    return `€${n}`;
  }
}

function date(iso, withTime = false) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const opts = { day: '2-digit', month: 'short', year: 'numeric' };
  if (withTime) Object.assign(opts, { hour: '2-digit', minute: '2-digit', timeZone: 'UTC', timeZoneName: 'short' });
  return d.toLocaleString('en-GB', opts);
}

function pct(n, d) {
  if (!d) return '—';
  return `${((n / d) * 100).toFixed(1)}%`;
}

function truncate(s, n = 80) {
  s = String(s ?? '');
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

/** Renders a site URL only when it is http(s) — protects admin views from javascript: links. */
function hrefFor(v) {
  const s = String(v || '').trim();
  if (/^@[A-Za-z0-9._]+$/.test(s)) return `https://instagram.com/${s.slice(1)}`;
  if (/^https?:\/\//i.test(s)) return s;
  return '';
}

module.exports = { esc, inline, paragraphs, emailMarkdown, stripMd, money, date, pct, truncate, hrefFor };
