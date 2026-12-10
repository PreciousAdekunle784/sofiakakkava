'use strict';
/**
 * Central configuration. Every secret comes from the environment — never from
 * source code. Integration credentials may alternatively be entered in the admin
 * (stored AES-256-GCM encrypted); environment variables always take precedence.
 */
const path = require('path');
const crypto = require('crypto');
require('dotenv').config({ quiet: true });

const env = process.env;
const ROOT = path.resolve(__dirname, '..');
const isProd = env.NODE_ENV === 'production';

function bool(v, def = false) {
  if (v === undefined || v === '') return def;
  return ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
}
function int(v, def) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : def;
}

// In development we derive stable throwaway keys so the app boots without setup.
// In production the server refuses to start without real secrets (see assertProductionConfig).
function devKey(label) {
  return crypto.createHash('sha256').update(`dev-only-${label}-${ROOT}`).digest('hex');
}

const config = {
  root: ROOT,
  isProd,
  isTest: env.NODE_ENV === 'test',
  port: int(env.PORT, 3000),
  baseUrl: (env.BASE_URL || `http://localhost:${int(env.PORT, 3000)}`).replace(/\/$/, ''),
  trustProxy: env.TRUST_PROXY === undefined ? (isProd ? 1 : false) : (/^\d+$/.test(env.TRUST_PROXY) ? int(env.TRUST_PROXY) : bool(env.TRUST_PROXY)),

  dbPath: env.DATABASE_PATH || path.join(ROOT, 'storage', 'funnel.db'),
  uploadDir: env.UPLOAD_DIR || path.join(ROOT, 'storage', 'uploads'),

  sessionSecret: env.SESSION_SECRET || devKey('session'),
  encryptionKey: env.APP_ENCRYPTION_KEY || devKey('encryption'), // 64 hex chars (32 bytes)
  ipHashSalt: env.IP_HASH_SALT || devKey('ip'),
  sessionTtlHours: int(env.ADMIN_SESSION_TTL_HOURS, 12),

  runScheduler: bool(env.RUN_SCHEDULER, true),
  schedulerIntervalMs: int(env.SCHEDULER_INTERVAL_SECONDS, 60) * 1000,
  cronSecret: env.CRON_SECRET || '',

  bootstrapAdmin: {
    email: env.ADMIN_BOOTSTRAP_EMAIL || '',
    password: env.ADMIN_BOOTSTRAP_PASSWORD || '',
    name: env.ADMIN_BOOTSTRAP_NAME || 'Sofia Kakkava',
  },

  // Integration credentials (env takes precedence over admin-entered values).
  integrations: {
    emailProvider: env.EMAIL_PROVIDER || '',              // log | smtp | postmark | resend
    smtp: {
      host: env.SMTP_HOST || '',
      port: int(env.SMTP_PORT, 587),
      secure: bool(env.SMTP_SECURE, false),
      user: env.SMTP_USER || '',
      pass: env.SMTP_PASS || '',
    },
    postmarkToken: env.POSTMARK_SERVER_TOKEN || '',
    postmarkStream: env.POSTMARK_MESSAGE_STREAM || '',
    resendApiKey: env.RESEND_API_KEY || '',
    emailWebhookSecret: env.EMAIL_WEBHOOK_SECRET || '',

    espProvider: env.ESP_PROVIDER || '',                  // none | webhook | mailchimp | brevo | kit
    espWebhookUrl: env.ESP_WEBHOOK_URL || '',
    espWebhookSecret: env.ESP_WEBHOOK_SECRET || '',
    mailchimpApiKey: env.MAILCHIMP_API_KEY || '',
    mailchimpListId: env.MAILCHIMP_LIST_ID || '',
    brevoApiKey: env.BREVO_API_KEY || '',
    brevoListId: env.BREVO_LIST_ID || '',
    kitApiKey: env.KIT_API_KEY || '',
    kitFormId: env.KIT_FORM_ID || '',

    calendlyToken: env.CALENDLY_PERSONAL_ACCESS_TOKEN || '',
    calendlyWebhookSigningKey: env.CALENDLY_WEBHOOK_SIGNING_KEY || '',

    metaCapiToken: env.META_CAPI_ACCESS_TOKEN || '',
    metaTestEventCode: env.META_TEST_EVENT_CODE || '',
    ga4ApiSecret: env.GA4_API_SECRET || '',
    turnstileSecret: env.TURNSTILE_SECRET_KEY || '',
  },
};

function assertProductionConfig() {
  if (!isProd) return;
  const missing = ['SESSION_SECRET', 'APP_ENCRYPTION_KEY', 'IP_HASH_SALT', 'BASE_URL'].filter((k) => !env[k]);
  if (missing.length) {
    throw new Error(`Missing required production environment variables: ${missing.join(', ')}. See docs/ENVIRONMENT.md`);
  }
  if (!/^[0-9a-f]{64}$/i.test(env.APP_ENCRYPTION_KEY)) {
    throw new Error('APP_ENCRYPTION_KEY must be 64 hex characters (32 bytes). Generate with: openssl rand -hex 32');
  }
  if (env.SESSION_SECRET.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters.');
  if (!config.baseUrl.startsWith('https://')) {
    // eslint-disable-next-line no-console
    console.warn('[config] BASE_URL is not https — secure cookies require HTTPS in production.');
  }
}

config.assertProductionConfig = assertProductionConfig;
module.exports = config;
