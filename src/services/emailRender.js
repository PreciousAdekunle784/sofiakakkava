'use strict';
/**
 * Renders a stored template into a branded, table-based HTML email plus a plain-text part.
 * Body supports a safe Markdown subset (see lib/format.emailMarkdown). Merge tags are
 * resolved before rendering; user-supplied merge values are stripped of markup characters.
 */
const config = require('../config');
const settings = require('./settings');
const { esc, emailMarkdown } = require('../lib/format');
const { hmac } = require('../lib/crypto');

const C = { charcoal: '#171411', espresso: '#493126', gold: '#C49A5A', ivory: '#F3EDE4', white: '#FFFFFF', beige: '#D4C5B5', muted: '#6b5d52' };
const FONT_SANS = "'Jost','Helvetica Neue',Helvetica,Arial,sans-serif";
const FONT_SERIF = "'Cormorant Garamond',Georgia,'Times New Roman',serif";

const STYLES = {
  p: `margin:0 0 18px;font-family:${FONT_SANS};font-size:16px;line-height:1.7;color:${C.charcoal};`,
  h2: `margin:28px 0 14px;font-family:${FONT_SANS};font-size:14px;letter-spacing:0.14em;text-transform:uppercase;font-weight:600;color:${C.espresso};`,
  ul: `margin:0 0 20px;padding:0 0 0 20px;`,
  li: `margin:0 0 8px;font-family:${FONT_SANS};font-size:16px;line-height:1.6;color:${C.charcoal};`,
  blockquote: `margin:24px 0;padding:4px 0 4px 18px;border-left:2px solid ${C.gold};font-family:${FONT_SERIF};font-style:italic;font-size:22px;line-height:1.4;color:${C.espresso};`,
  a: `color:${C.espresso};text-decoration:underline;`,
};

const USER_FIELDS = new Set(['first_name', 'full_name', 'business_name', 'email']);

function sanitiseMergeValue(v) {
  return String(v ?? '').replace(/[*[\]()<>{}\\`]/g, '').slice(0, 200);
}

function merge(str, ctx) {
  return String(str || '').replace(/\{\{\s*([a-z_]+)(?:\|([^}]*))?\s*\}\}/g, (m, key, fallback) => {
    let v = ctx[key];
    if (USER_FIELDS.has(key)) v = sanitiseMergeValue(v);
    if (v === undefined || v === null || v === '') return fallback !== undefined ? fallback : '';
    return String(v);
  });
}

function clickUrl(token, url) {
  return `${config.baseUrl}/e/c/${token}?u=${encodeURIComponent(url)}&s=${hmac(`click:${token}:${url}`).slice(0, 22)}`;
}
function verifyClick(token, url, sig) {
  return typeof sig === 'string' && hmac(`click:${token}:${url}`).slice(0, 22) === sig;
}

/**
 * @param {object} tpl email_templates row
 * @param {object} ctx merge values
 * @param {{token?:string, unsubscribeUrl?:string, marketing?:boolean, internal?:boolean}} opts
 */
function render(tpl, ctx, opts = {}) {
  const trackClicks = !!opts.token && !opts.internal && settings.bool('email.track_clicks');
  const trackOpens = !!opts.token && !opts.internal && settings.bool('email.track_opens');
  const linkFn = (u) => (trackClicks ? clickUrl(opts.token, u) : u);

  const subject = merge(tpl.subject, ctx).replace(/[\r\n]+/g, ' ').trim();
  const preheader = merge(tpl.preheader || '', ctx);
  const body = emailMarkdown(merge(tpl.body, ctx), { linkFn, styles: STYLES });
  const ctaUrl = merge(tpl.cta_url || '', ctx);
  const ctaLabel = merge(tpl.cta_label || '', ctx);
  const hasCta = ctaLabel && /^https?:\/\//.test(ctaUrl);

  const brand = settings.get('brand.name');
  const address = settings.get('brand.business_address');
  const footerReason = opts.internal
    ? 'Internal notification from your funnel.'
    : opts.marketing
      ? `You are receiving this because you requested The €30K Client Ecosystem from ${esc(brand)} and agreed to receive the email series.`
      : `You are receiving this because of your request on ${esc(settings.get('brand.website').replace(/^https?:\/\//, ''))}.`;

  const ctaHtml = hasCta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:10px 0 28px;"><tr><td style="background:${C.charcoal};">
         <a href="${esc(linkFn(ctaUrl))}" style="display:inline-block;padding:16px 30px;font-family:${FONT_SANS};font-size:13px;letter-spacing:0.16em;text-transform:uppercase;font-weight:600;color:${C.ivory};text-decoration:none;">${esc(ctaLabel)}</a>
       </td></tr></table>`
    : '';
  const unsub = opts.unsubscribeUrl
    ? `<a href="${esc(opts.unsubscribeUrl)}" style="color:${C.muted};text-decoration:underline;">Unsubscribe</a>`
    : '';
  const pixel = trackOpens ? `<img src="${config.baseUrl}/e/o/${opts.token}.gif" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px;">` : '';

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.ivory};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.ivory};">${esc(preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.ivory};">
  <tr><td align="center" style="padding:40px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">
      <tr><td style="padding:0 0 28px;text-align:left;border-bottom:1px solid ${C.beige};">
        <span style="font-family:${FONT_SANS};font-size:13px;letter-spacing:0.32em;text-transform:uppercase;font-weight:500;color:${C.charcoal};">${esc(brand)}</span>
      </td></tr>
      <tr><td style="background:${C.white};padding:40px 40px 20px;">
        ${body.html}
        ${ctaHtml}
      </td></tr>
      <tr><td style="padding:28px 4px 0;font-family:${FONT_SANS};font-size:12px;line-height:1.6;color:${C.muted};">
        <p style="margin:0 0 8px;font-family:${FONT_SERIF};font-style:italic;font-size:16px;color:${C.espresso};">Visibility doesn’t scale a business. Structure does.</p>
        <p style="margin:0 0 6px;">${footerReason}</p>
        ${address ? `<p style="margin:0 0 6px;">${esc(brand)} · ${esc(address)}</p>` : ''}
        ${unsub ? `<p style="margin:0;">${unsub}</p>` : ''}
      </td></tr>
    </table>
  </td></tr>
</table>
${pixel}
</body></html>`;

  const text = [body.text, hasCta ? `${ctaLabel}: ${ctaUrl}` : '', '—', footerReason.replace(/<[^>]+>/g, ''), address ? `${brand} · ${address}` : '', opts.unsubscribeUrl ? `Unsubscribe: ${opts.unsubscribeUrl}` : '']
    .filter(Boolean)
    .join('\n\n');

  return { subject, preheader, html, text };
}

module.exports = { render, merge, clickUrl, verifyClick, COLORS: C };
