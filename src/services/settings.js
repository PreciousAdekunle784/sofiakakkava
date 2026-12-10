'use strict';
/**
 * Key/value settings with typed defaults. Secret settings (integration credentials)
 * are AES-256-GCM encrypted at rest and never rendered back to the browser — the admin
 * only sees whether a secret is configured and where it comes from (env vs. admin).
 */
const db = require('../db');
const config = require('../config');
const { encrypt, decrypt } = require('../lib/crypto');

const REVENUE_OPTIONS = ['Under €5K', '€5K – €10K', '€10K – €20K', '€20K – €50K', '€50K – €100K', '€100K+'];
const YEARS_OPTIONS = ['Less than 1 year', '1 – 2 years', '3 – 5 years', 'More than 5 years'];
const INVEST_OPTIONS = [
  'Yes — I am ready to invest in the right strategic support',
  'Yes — depending on fit and scope',
  'I would like to understand the options first',
  'Not at this stage',
];

const DEFAULTS = {
  // Brand
  'brand.name': 'Sofia Kakkava',
  'brand.descriptor': 'Business Strategist · Executive Coach · Author · Speaker',
  'brand.instagram': '@sofiakakkavacoach',
  'brand.website': 'https://sofiakakkava.com',
  'brand.contact_email': '',
  'brand.business_address': '',
  'brand.logo_media_id': '',
  'leadmagnet.media_id': '', // active lead magnet PDF (media id); a labelled placeholder PDF is served until set

  // Email sender
  'sender.from_name': 'Sofia Kakkava',
  'sender.from_email': '',
  'sender.reply_to': '',
  'sender.notify_email': '', // internal notifications (new application, new booking)

  // Privacy / GDPR
  'privacy.controller_name': '',
  'privacy.controller_address': '',
  'privacy.contact_email': '',
  'privacy.consent_mode': 'separate', // separate | combined
  'privacy.privacy_consent_text': 'I agree to the Privacy Policy and to receiving the framework by email.',
  'privacy.marketing_consent_text': 'Also send me Sofia’s 6-part email series on business architecture. Unsubscribe at any time.',
  'privacy.combined_consent_text': 'Send me the framework and Sofia’s 6-part email series on business architecture. I agree to the Privacy Policy and can unsubscribe at any time.',
  'privacy.application_consent_text': 'I agree that Sofia Kakkava may process my application data to assess fit and contact me about it, as described in the Privacy Policy.',
  'privacy.retention_months_leads': '24',
  'privacy.retention_months_applications': '36',
  'privacy.policy_last_updated': '',

  // Display
  'display.show_placeholders': 'true',

  // Email automation
  'email.provider': 'log',
  'email.track_opens': 'true',
  'email.track_clicks': 'true',
  'email.min_gap_hours': '20',
  'email.stop_on_application': 'true',
  'email.send_hour_utc': '', // optional: hold nurture emails until this UTC hour

  // Email-marketing system sync
  'esp.provider': 'none', // none | webhook | mailchimp | brevo | kit
  'esp.webhook_url': '',
  'esp.mailchimp_list_id': '',
  'esp.mailchimp_tags': 'lead-magnet-30k-ecosystem',
  'esp.brevo_list_id': '',
  'esp.kit_form_id': '',
  'esp.kit_tag': '',

  // Booking
  'booking.provider': 'none', // none | calendly | external
  'booking.calendly_url': '',
  'booking.external_url': '',
  'booking.fallback_instructions': 'Thank you. Sofia’s team reviews every application personally. If there is a fit, you will receive an email within two business days with the next step.',
  'booking.send_confirmation_email': 'true',
  'booking.send_reminder_email': 'true',
  'booking.reminder_hours': '24',
  'booking.redirect_qualified': 'true',

  // Tracking
  'tracking.consent_banner': 'true',
  'tracking.ga4_id': '',
  'tracking.gtm_id': '',
  'tracking.meta_pixel_id': '',
  'tracking.meta_capi_enabled': 'false',
  'tracking.ga4_mp_enabled': 'false',
  'spam.turnstile_site_key': '',

  // Application form + qualification (JSON)
  'application.options': JSON.stringify({ monthly_revenue: REVENUE_OPTIONS, years_operating: YEARS_OPTIONS, investment_readiness: INVEST_OPTIONS }),
  'qualification.config': JSON.stringify({
    auto_qualify: true,
    auto_unqualify: false,
    criteria: {
      monthly_revenue: { enabled: true, qualifying: ['€10K – €20K', '€20K – €50K', '€50K – €100K', '€100K+'], flag: ['Under €5K'] },
      investment_readiness: { enabled: true, qualifying: [INVEST_OPTIONS[0], INVEST_OPTIONS[1]], flag: [INVEST_OPTIONS[3]] },
      years_operating: { enabled: false, qualifying: [YEARS_OPTIONS[1], YEARS_OPTIONS[2], YEARS_OPTIONS[3]], flag: [] },
    },
  }),
};

/**
 * Secret credentials. `env` maps to config.integrations, which is read from the
 * environment and always wins over a value saved in the admin.
 */
const SECRETS = {
  smtp_host: { label: 'SMTP host', env: () => config.integrations.smtp.host, envName: 'SMTP_HOST', secret: false },
  smtp_port: { label: 'SMTP port', env: () => (process.env.SMTP_PORT ? String(config.integrations.smtp.port) : ''), envName: 'SMTP_PORT', secret: false },
  smtp_user: { label: 'SMTP username', env: () => config.integrations.smtp.user, envName: 'SMTP_USER', secret: false },
  smtp_pass: { label: 'SMTP password', env: () => config.integrations.smtp.pass, envName: 'SMTP_PASS' },
  postmark_token: { label: 'Postmark server token', env: () => config.integrations.postmarkToken, envName: 'POSTMARK_SERVER_TOKEN' },
  resend_api_key: { label: 'Resend API key', env: () => config.integrations.resendApiKey, envName: 'RESEND_API_KEY' },
  email_webhook_secret: { label: 'Email provider webhook secret', env: () => config.integrations.emailWebhookSecret, envName: 'EMAIL_WEBHOOK_SECRET' },
  esp_webhook_secret: { label: 'Outgoing webhook signing secret', env: () => config.integrations.espWebhookSecret, envName: 'ESP_WEBHOOK_SECRET' },
  mailchimp_api_key: { label: 'Mailchimp API key', env: () => config.integrations.mailchimpApiKey, envName: 'MAILCHIMP_API_KEY' },
  brevo_api_key: { label: 'Brevo API key', env: () => config.integrations.brevoApiKey, envName: 'BREVO_API_KEY' },
  kit_api_key: { label: 'Kit (ConvertKit) API key', env: () => config.integrations.kitApiKey, envName: 'KIT_API_KEY' },
  calendly_token: { label: 'Calendly personal access token', env: () => config.integrations.calendlyToken, envName: 'CALENDLY_PERSONAL_ACCESS_TOKEN' },
  calendly_signing_key: { label: 'Calendly webhook signing key', env: () => config.integrations.calendlyWebhookSigningKey, envName: 'CALENDLY_WEBHOOK_SIGNING_KEY' },
  meta_capi_token: { label: 'Meta Conversions API access token', env: () => config.integrations.metaCapiToken, envName: 'META_CAPI_ACCESS_TOKEN' },
  meta_test_event_code: { label: 'Meta test event code (optional)', env: () => config.integrations.metaTestEventCode, envName: 'META_TEST_EVENT_CODE', secret: false },
  ga4_api_secret: { label: 'GA4 Measurement Protocol API secret', env: () => config.integrations.ga4ApiSecret, envName: 'GA4_API_SECRET' },
  turnstile_secret: { label: 'Cloudflare Turnstile secret key', env: () => config.integrations.turnstileSecret, envName: 'TURNSTILE_SECRET_KEY' },
};

let cache = null;
function load() {
  if (!cache) {
    cache = new Map();
    for (const row of db.get().prepare('SELECT key, value, is_secret FROM settings').all()) cache.set(row.key, row);
  }
  return cache;
}
function invalidate() {
  cache = null;
}

function get(key) {
  const row = load().get(key);
  if (row && !row.is_secret) return row.value ?? '';
  return DEFAULTS[key] ?? '';
}
function bool(key) {
  return get(key) === 'true';
}
function int(key, def = 0) {
  const n = parseInt(get(key), 10);
  return Number.isFinite(n) ? n : def;
}
function json(key) {
  try {
    return JSON.parse(get(key));
  } catch {
    return JSON.parse(DEFAULTS[key] || 'null');
  }
}

function set(key, value, updatedBy = 'system') {
  db.get()
    .prepare(`INSERT INTO settings (key, value, is_secret, updated_by, updated_at) VALUES (?, ?, 0, ?, ?)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value, is_secret = 0, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .run(key, value === undefined || value === null ? '' : String(value), updatedBy, db.now());
  invalidate();
}

function setMany(obj, updatedBy) {
  db.get().transaction(() => {
    for (const [k, v] of Object.entries(obj)) set(k, v, updatedBy);
  })();
}

/** Returns the effective secret value (env first, then encrypted admin value). Server-side only. */
function secret(name) {
  const def = SECRETS[name];
  if (!def) throw new Error(`Unknown secret ${name}`);
  const fromEnv = def.env();
  if (fromEnv) return fromEnv;
  const row = load().get(`secret.${name}`);
  if (!row || !row.value) return '';
  return def.secret === false ? row.value : decrypt(row.value);
}

function setSecret(name, value, updatedBy) {
  const def = SECRETS[name];
  if (!def) throw new Error(`Unknown secret ${name}`);
  const stored = value ? (def.secret === false ? String(value) : encrypt(value)) : '';
  db.get()
    .prepare(`INSERT INTO settings (key, value, is_secret, updated_by, updated_at) VALUES (?, ?, 1, ?, ?)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value, is_secret = 1, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .run(`secret.${name}`, stored, updatedBy, db.now());
  invalidate();
}

/** Safe description for the admin UI — never includes the value itself. */
function secretStatus(name) {
  const def = SECRETS[name];
  const fromEnv = !!def.env();
  const row = load().get(`secret.${name}`);
  const fromDb = !!(row && row.value);
  let hint = '';
  if (def.secret === false) hint = fromEnv ? def.env() : row?.value || '';
  else if (fromEnv || fromDb) hint = '••••••••' + String(secret(name)).slice(-4);
  return { name, label: def.label, envName: def.envName, configured: fromEnv || fromDb, source: fromEnv ? 'env' : fromDb ? 'admin' : null, hint, isSecret: def.secret !== false };
}

/** Values exposed to public templates. Contains no secrets. */
function publicConfig() {
  return {
    brandName: get('brand.name'),
    instagram: get('brand.instagram'),
    website: get('brand.website'),
    showPlaceholders: bool('display.show_placeholders'),
    tracking: {
      consentBanner: bool('tracking.consent_banner'),
      ga4Id: get('tracking.ga4_id'),
      gtmId: get('tracking.gtm_id'),
      metaPixelId: get('tracking.meta_pixel_id'),
    },
    turnstileSiteKey: get('spam.turnstile_site_key'),
  };
}

module.exports = { DEFAULTS, SECRETS, REVENUE_OPTIONS, YEARS_OPTIONS, INVEST_OPTIONS, get, bool, int, json, set, setMany, secret, setSecret, secretStatus, publicConfig, invalidate };
