'use strict';
/** Template helpers available in every public view. All helpers escape output. */
const config = require('../config');
const content = require('../services/content');
const settings = require('../services/settings');
const storage = require('../services/storage');
const fmt = require('../lib/format');
const { formStamp } = require('./spam');

function placeholder(label, { tall = false, dark = false, ratio = '' } = {}) {
  if (!settings.bool('display.show_placeholders')) return '';
  const cls = ['ph', tall ? 'ph--tall' : '', dark ? 'ph--dark' : '', ratio ? `ph--${ratio}` : ''].filter(Boolean).join(' ');
  return `<div class="${cls}" role="note"><span class="ph__tag">Placeholder</span><span class="ph__label">${fmt.esc(label)}</span><span class="ph__hint">Replace in Admin → Funnel content</span></div>`;
}

function locals(req, res, next) {
  const site = settings.publicConfig();
  site.logoUrl = storage.imageUrl(settings.get('brand.logo_media_id'));
  Object.assign(res.locals, {
    site,
    baseUrl: config.baseUrl,
    path: req.path,
    esc: fmt.esc,
    c: (key) => content.get(key),
    f: (key, vars) => fmt.inline(applyVars(content.get(key), vars)),
    p: (key, vars, cls) => fmt.paragraphs(applyVars(content.get(key), vars), cls),
    list: (key) => content.list(key),
    on: (key) => content.on(key),
    img: (key) => storage.imageUrl(content.image(key)),
    mediaUrl: (id) => (id ? storage.imageUrl(id) : ''),
    consentMode: settings.get('privacy.consent_mode'),
    consentTexts: { privacy: settings.get('privacy.privacy_consent_text'), marketing: settings.get('privacy.marketing_consent_text'), combined: settings.get('privacy.combined_consent_text') },
    // Escapes consent text and links the words "Privacy Policy" (or appends a link when absent).
    policyText: (text) => {
      const e = fmt.esc(text);
      const link = '<a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>';
      return /Privacy Policy/.test(e) ? e.replace('Privacy Policy', link) : `${e} (${link})`;
    },
    inline: fmt.inline,
    paragraphs: fmt.paragraphs,
    placeholder,
    stamp: formStamp,
    fmtDate: fmt.date,
    trackingConfig: {},
    conversions: [],
    pageEvent: null,
  });
  next();
}

function applyVars(str, vars) {
  if (!vars) return str;
  return String(str).replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
}

module.exports = { locals, placeholder, applyVars };
