'use strict';
/** Integrations (credentials stored encrypted) and settings (brand, sender, privacy, qualification…). */
const express = require('express');
const config = require('../../config');
const audit = require('../../services/audit');
const settings = require('../../services/settings');
const mailer = require('../../services/mailer');
const bookings = require('../../services/bookings');
const contactSync = require('../../services/contactSync');
const { clean, isEmail, safeUrl, toInt } = require('../../lib/validate');
const { requirePermission } = require('../../middleware/auth');

const router = express.Router();

const SECTIONS = {
  email: {
    fields: { 'email.provider': ['log', 'smtp', 'postmark', 'resend'], 'email.track_opens': 'bool', 'email.track_clicks': 'bool' },
    secrets: ['smtp_host', 'smtp_port', 'smtp_user', 'smtp_pass', 'postmark_token', 'resend_api_key', 'email_webhook_secret'],
  },
  esp: {
    fields: { 'esp.provider': ['none', 'webhook', 'mailchimp', 'brevo', 'kit'], 'esp.webhook_url': 'url', 'esp.mailchimp_list_id': 'text', 'esp.mailchimp_tags': 'text', 'esp.brevo_list_id': 'text', 'esp.kit_form_id': 'text', 'esp.kit_tag': 'text' },
    secrets: ['esp_webhook_secret', 'mailchimp_api_key', 'brevo_api_key', 'kit_api_key'],
  },
  booking: {
    fields: { 'booking.provider': ['none', 'calendly', 'external'], 'booking.calendly_url': 'calendly', 'booking.external_url': 'url', 'booking.redirect_qualified': 'bool', 'booking.send_confirmation_email': 'bool', 'booking.send_reminder_email': 'bool', 'booking.reminder_hours': 'int', 'booking.fallback_instructions': 'textarea' },
    secrets: ['calendly_token', 'calendly_signing_key'],
  },
  analytics: {
    fields: { 'tracking.consent_banner': 'bool', 'tracking.ga4_id': 'ga4', 'tracking.gtm_id': 'gtm', 'tracking.meta_pixel_id': 'pixel', 'tracking.meta_capi_enabled': 'bool', 'tracking.ga4_mp_enabled': 'bool' },
    secrets: ['meta_capi_token', 'meta_test_event_code', 'ga4_api_secret'],
  },
  spam: { fields: { 'spam.turnstile_site_key': 'text' }, secrets: ['turnstile_secret'] },
};

const VALIDATORS = {
  url: (v) => (v ? safeUrl(v, { allowRelative: false }) || null : ''),
  calendly: (v) => (v ? (/^https:\/\/calendly\.com\/[\w\-/]+$/.test(v) ? v : null) : ''),
  ga4: (v) => (v ? (/^G-[A-Z0-9]{4,15}$/.test(v) ? v : null) : ''),
  gtm: (v) => (v ? (/^GTM-[A-Z0-9]{4,10}$/.test(v) ? v : null) : ''),
  pixel: (v) => (v ? (/^\d{8,20}$/.test(v) ? v : null) : ''),
  text: (v) => v,
  textarea: (v) => v,
  int: (v) => String(toInt(v, 24, { min: 1, max: 168 })),
};

function saveSection(name, body, req) {
  const section = SECTIONS[name];
  const errors = [];
  const values = {};
  for (const [key, type] of Object.entries(section.fields)) {
    const formKey = key.replace(/\./g, '__');
    if (type === 'bool') {
      values[key] = body[formKey] === 'true' ? 'true' : 'false';
    } else if (Array.isArray(type)) {
      if (type.includes(body[formKey])) values[key] = body[formKey];
    } else {
      const raw = clean(body[formKey], { max: type === 'textarea' ? 2000 : 300, multiline: type === 'textarea' });
      const v = VALIDATORS[type](raw);
      if (v === null) errors.push(`“${raw}” is not a valid value for ${key.split('.')[1].replace(/_/g, ' ')}.`);
      else values[key] = v;
    }
  }
  if (errors.length) return errors;
  settings.setMany(values, req.admin.email);
  for (const s of section.secrets) {
    if (body[`clear_${s}`] === '1') settings.setSecret(s, '', req.admin.email);
    else if (body[`secret_${s}`]) settings.setSecret(s, clean(body[`secret_${s}`], { max: 1000 }), req.admin.email);
  }
  audit.log(req, 'integrations.updated', 'integration', name, { fields: Object.keys(values), secrets_changed: section.secrets.filter((s) => body[`secret_${s}`] || body[`clear_${s}`] === '1') });
  return [];
}

router.get('/integrations', requirePermission('integrations'), (req, res) => {
  const secrets = Object.fromEntries(Object.keys(settings.SECRETS).map((k) => [k, settings.secretStatus(k)]));
  res.render('admin/integrations', {
    title: 'Integrations', secrets, s: settings.get, baseUrl: config.baseUrl,
    envProvider: { email: process.env.EMAIL_PROVIDER || '', esp: process.env.ESP_PROVIDER || '' },
    effective: { email: mailer.provider(), esp: contactSync.provider() },
    bookingCfg: bookings.providerConfig(), cronEnabled: !!config.cronSecret,
  });
});

router.post('/integrations/:section', requirePermission('integrations'), (req, res) => {
  if (!SECTIONS[req.params.section]) return res.redirect(303, '/admin/integrations');
  const errors = saveSection(req.params.section, req.body, req);
  res.flash(errors.length ? 'error' : 'success', errors.length ? errors.join(' ') : 'Integration settings saved.');
  res.redirect(303, `/admin/integrations#${req.params.section}`);
});

router.post('/integrations/test/email', requirePermission('integrations'), async (req, res) => {
  try {
    const verify = await mailer.verify();
    const r = await mailer.send({ to: req.admin.email, subject: 'Funnel email test', html: '<p>Your email integration is working.</p>', text: 'Your email integration is working.' });
    res.flash('success', r.provider === 'log' ? 'Provider is “log”: the message was recorded but not delivered.' : `${verify} Test email sent to ${req.admin.email} via ${r.provider}.`);
  } catch (e) {
    res.flash('error', `Email test failed: ${e.message}`);
  }
  res.redirect(303, '/admin/integrations#email');
});

router.post('/integrations/test/esp', requirePermission('integrations'), async (req, res) => {
  if (contactSync.provider() !== 'webhook') {
    res.flash('error', 'A test payload can only be sent for the webhook provider. For Mailchimp, Brevo or Kit, submit the live form with a test address.');
    return res.redirect(303, '/admin/integrations#esp');
  }
  try {
    const url = process.env.ESP_WEBHOOK_URL || settings.get('esp.webhook_url');
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: 'test', lead: contactSync.payloadFor({ public_id: 'ld_test', first_name: 'Test', email: 'test@example.com', marketing_consent: 1, created_at: new Date().toISOString() }).lead }), signal: AbortSignal.timeout(10000) });
    res.flash(r.ok ? 'success' : 'error', r.ok ? 'Test payload delivered.' : `Webhook responded with HTTP ${r.status}.`);
  } catch (e) {
    res.flash('error', `Webhook test failed: ${e.message}`);
  }
  res.redirect(303, '/admin/integrations#esp');
});

router.post('/integrations/test/calendly', requirePermission('integrations'), async (req, res) => {
  try {
    const me = await bookings.testConnection();
    res.flash('success', `Connected to Calendly as ${me.name} (${me.email}). Scheduling page: ${me.schedulingUrl}`);
  } catch (e) {
    res.flash('error', `Calendly connection failed: ${e.message}`);
  }
  res.redirect(303, '/admin/integrations#booking');
});

router.post('/integrations/calendly/webhook', requirePermission('integrations'), async (req, res) => {
  try {
    const sub = await bookings.createWebhookSubscription(`${config.baseUrl}/webhooks/calendly`, req.admin.email);
    audit.log(req, 'calendly.webhook_created', 'integration', 'calendly', { uri: sub && sub.uri });
    res.flash('success', 'Calendly webhook created and signing key stored. Bookings and cancellations will now sync automatically.');
  } catch (e) {
    res.flash('error', `Could not create the webhook: ${e.message} (webhooks require a paid Calendly plan and a public https BASE_URL).`);
  }
  res.redirect(303, '/admin/integrations#booking');
});

// ═════════════════════════════ SETTINGS ═════════════════════════════
router.get('/settings', requirePermission('settings'), (req, res) => {
  res.render('admin/settings', { title: 'Settings', s: settings.get, b: settings.bool, options: settings.json('application.options'), q: settings.json('qualification.config'), criteria: require('../../services/qualification').CRITERIA });
});

router.post('/settings/:section', requirePermission('settings'), (req, res) => {
  const b = req.body;
  const by = req.admin.email;
  const section = req.params.section;
  const errors = [];
  const t = (k, max = 300) => clean(b[k.replace(/\./g, '__')], { max });
  const ta = (k, max = 2000) => clean(b[k.replace(/\./g, '__')], { max, multiline: true });
  if (section === 'brand') {
    const website = safeUrl(t('brand.website'), { allowRelative: false });
    if (t('brand.website') && !website) errors.push('Website must be a full URL.');
    const contact = t('brand.contact_email').toLowerCase();
    if (contact && !isEmail(contact)) errors.push('Contact email is not valid.');
    if (!errors.length) settings.setMany({ 'brand.name': t('brand.name', 80) || 'Sofia Kakkava', 'brand.descriptor': t('brand.descriptor', 160), 'brand.instagram': t('brand.instagram', 60), 'brand.website': website, 'brand.contact_email': contact, 'brand.business_address': t('brand.business_address', 300) }, by);
  } else if (section === 'sender') {
    const vals = { 'sender.from_name': t('sender.from_name', 80), 'sender.from_email': t('sender.from_email').toLowerCase(), 'sender.reply_to': t('sender.reply_to').toLowerCase(), 'sender.notify_email': t('sender.notify_email').toLowerCase() };
    for (const k of ['sender.from_email', 'sender.reply_to', 'sender.notify_email']) if (vals[k] && !isEmail(vals[k])) errors.push(`${k.split('.')[1].replace('_', ' ')} is not a valid email.`);
    if (!errors.length) settings.setMany(vals, by);
  } else if (section === 'privacy') {
    const mode = ['separate', 'combined'].includes(b.privacy__consent_mode) ? b.privacy__consent_mode : 'separate';
    const vals = {
      'privacy.controller_name': t('privacy.controller_name', 160), 'privacy.controller_address': t('privacy.controller_address', 300), 'privacy.contact_email': t('privacy.contact_email').toLowerCase(),
      'privacy.consent_mode': mode, 'privacy.privacy_consent_text': ta('privacy.privacy_consent_text', 400), 'privacy.marketing_consent_text': ta('privacy.marketing_consent_text', 400),
      'privacy.combined_consent_text': ta('privacy.combined_consent_text', 500), 'privacy.application_consent_text': ta('privacy.application_consent_text', 500),
      'privacy.retention_months_leads': String(toInt(b.privacy__retention_months_leads, 24, { min: 0, max: 120 })), 'privacy.retention_months_applications': String(toInt(b.privacy__retention_months_applications, 36, { min: 0, max: 120 })),
      'privacy.policy_last_updated': /^\d{4}-\d{2}-\d{2}$/.test(b.privacy__policy_last_updated || '') ? b.privacy__policy_last_updated : '',
    };
    if (vals['privacy.contact_email'] && !isEmail(vals['privacy.contact_email'])) errors.push('Privacy contact email is not valid.');
    if (!vals['privacy.privacy_consent_text']) errors.push('Privacy consent text is required.');
    if (!errors.length) settings.setMany(vals, by);
  } else if (section === 'automation') {
    const hour = String(b.email__send_hour_utc || '');
    settings.setMany({ 'email.min_gap_hours': String(toInt(b.email__min_gap_hours, 20, { min: 0, max: 168 })), 'email.stop_on_application': b.email__stop_on_application === 'true' ? 'true' : 'false', 'email.send_hour_utc': /^([01]?\d|2[0-3])$/.test(hour) ? hour : '' }, by);
  } else if (section === 'display') {
    settings.set('display.show_placeholders', b.display__show_placeholders === 'true' ? 'true' : 'false', by);
  } else if (section === 'application') {
    const parse = (k) => String(b[k] || '').split('\n').map((l) => clean(l, { max: 120 })).filter(Boolean).slice(0, 12);
    const opts = { monthly_revenue: parse('monthly_revenue'), years_operating: parse('years_operating'), investment_readiness: parse('investment_readiness') };
    if (Object.values(opts).some((o) => o.length < 2)) errors.push('Each question needs at least two options.');
    if (!errors.length) {
      settings.set('application.options', JSON.stringify(opts), by);
      // Drop criteria options that no longer exist.
      const q = settings.json('qualification.config');
      for (const [field, rule] of Object.entries(q.criteria || {})) {
        rule.qualifying = (rule.qualifying || []).filter((o) => opts[field].includes(o));
        rule.flag = (rule.flag || []).filter((o) => opts[field].includes(o));
      }
      settings.set('qualification.config', JSON.stringify(q), by);
    }
  } else if (section === 'qualification') {
    const opts = settings.json('application.options');
    const arr = (v) => (Array.isArray(v) ? v : v ? [v] : []);
    const cfg = { auto_qualify: b.auto_qualify === 'true', auto_unqualify: b.auto_unqualify === 'true', criteria: {} };
    for (const field of ['monthly_revenue', 'investment_readiness', 'years_operating']) {
      cfg.criteria[field] = {
        enabled: b[`${field}__enabled`] === 'true',
        qualifying: arr(b[`${field}__qualifying`]).filter((o) => opts[field].includes(o)),
        flag: arr(b[`${field}__flag`]).filter((o) => opts[field].includes(o)),
      };
      if (cfg.criteria[field].qualifying.some((o) => cfg.criteria[field].flag.includes(o))) errors.push('An option cannot both qualify and flag.');
    }
    if (!errors.length) settings.set('qualification.config', JSON.stringify(cfg), by);
  } else {
    return res.redirect(303, '/admin/settings');
  }
  if (!errors.length) audit.log(req, 'settings.updated', 'settings', section);
  res.flash(errors.length ? 'error' : 'success', errors.length ? errors.join(' ') : 'Settings saved.');
  res.redirect(303, `/admin/settings#${section}`);
});

module.exports = router;
