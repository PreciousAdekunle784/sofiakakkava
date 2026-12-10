'use strict';
/**
 * Funnel tracking.
 *  1. First-party funnel events (tracking_events) — no cookies, no IP, anonymous per-tab session id.
 *     Conversion events carry a dedupe_key so each conversion is counted once.
 *  2. Server-side conversions to Meta Conversions API and GA4 Measurement Protocol — only when
 *     configured AND the visitor granted the relevant consent. Each (destination, event_id) is
 *     delivered at most once; browser Pixel events share the same event_id for deduplication.
 */
const crypto = require('crypto');
const db = require('../db');
const config = require('../config');
const settings = require('./settings');

const CLIENT_EVENTS = new Set([
  'landing_view', 'lead_form_start', 'cta_click', 'thankyou_view', 'lead_magnet_click',
  'application_page_view', 'application_form_view', 'application_start', 'application_step',
  'booking_page_view', 'booking_click', 'confirmation_view',
]);
const SERVER_EVENTS = new Set(['lead_submit', 'lead_magnet_download', 'application_submit', 'qualified_application', 'booking_complete', 'booking_canceled', 'call_completed', 'sale']);

// Standard event mapping used by the browser (tracking.js) and by server-side delivery.
const MAP = {
  lead_submit: { meta: 'Lead', ga4: 'generate_lead' },
  application_submit: { meta: 'SubmitApplication', ga4: 'application_submit' },
  qualified_application: { meta: 'QualifiedApplication', ga4: 'qualify_lead' },
  booking_complete: { meta: 'Schedule', ga4: 'booking_complete' },
  sale: { meta: 'Purchase', ga4: 'purchase' },
};

function record(eventName, data = {}) {
  if (!CLIENT_EVENTS.has(eventName) && !SERVER_EVENTS.has(eventName)) return false;
  try {
    const r = db
      .get()
      .prepare(`INSERT OR IGNORE INTO tracking_events (event_name, session_id, page, label, lead_id, application_id, utm_source, utm_medium, utm_campaign, referrer, dedupe_key, value, is_sample, created_at)
                VALUES (@event_name, @session_id, @page, @label, @lead_id, @application_id, @utm_source, @utm_medium, @utm_campaign, @referrer, @dedupe_key, @value, @is_sample, @created_at)`)
      .run({
        event_name: eventName,
        session_id: data.session_id ? String(data.session_id).slice(0, 40) : null,
        page: data.page ? String(data.page).slice(0, 200) : null,
        label: data.label ? String(data.label).slice(0, 120) : null,
        lead_id: data.lead_id || null,
        application_id: data.application_id || null,
        utm_source: data.utm_source ? String(data.utm_source).slice(0, 100) : null,
        utm_medium: data.utm_medium ? String(data.utm_medium).slice(0, 100) : null,
        utm_campaign: data.utm_campaign ? String(data.utm_campaign).slice(0, 100) : null,
        referrer: data.referrer ? String(data.referrer).slice(0, 200) : null,
        dedupe_key: data.dedupe_key || null,
        value: data.value ?? null,
        is_sample: data.is_sample ? 1 : 0,
        created_at: data.created_at || db.now(),
      });
    return r.changes > 0;
  } catch (e) {
    if (!config.isTest) console.error('[tracking] record failed', e.message); // eslint-disable-line no-console
    return false;
  }
}

/** Reads the visitor's cookie-consent choice (set by the consent banner). */
function consentFromReq(req) {
  if (!settings.bool('tracking.consent_banner')) return { analytics: true, marketing: true };
  try {
    const c = JSON.parse(req.cookies.sk_consent || '{}');
    return { analytics: c.a === 1, marketing: c.m === 1 };
  } catch {
    return { analytics: false, marketing: false };
  }
}

/** Collects identifiers for later server-side conversions — only those the visitor consented to. */
function trackingIdsFromReq(req) {
  const consent = consentFromReq(req);
  const ids = {};
  if (consent.analytics) {
    const ga = String(req.cookies._ga || '').match(/^GA\d\.\d\.(\d+\.\d+)$/);
    if (ga) ids.ga_client_id = ga[1];
  }
  if (consent.marketing) {
    if (/^fb\.\d\.\d+\.[\w-]+$/.test(req.cookies._fbp || '')) ids.fbp = req.cookies._fbp;
    if (/^fb\.\d\.\d+\.[\w-]+$/.test(req.cookies._fbc || '')) ids.fbc = req.cookies._fbc;
    ids.ua = String(req.get('user-agent') || '').slice(0, 300);
    ids.ip = req.ip; // used only for the immediate CAPI call; never persisted (see stripVolatile)
  }
  ids.consent = consent;
  return ids;
}
const stripVolatile = (ids) => {
  const { ip, consent, ...rest } = ids || {};
  return Object.keys(rest).length ? JSON.stringify({ ...rest, m: consent && consent.marketing ? 1 : 0, a: consent && consent.analytics ? 1 : 0 }) : null;
};

const sha = (v) => crypto.createHash('sha256').update(String(v).trim().toLowerCase()).digest('hex');

function alreadyDelivered(dest, eventId) {
  return !!db.get().prepare('SELECT 1 FROM conversion_deliveries WHERE destination = ? AND event_id = ?').get(dest, eventId);
}
function logDelivery(dest, eventName, eventId, status, response) {
  db.get()
    .prepare('INSERT OR REPLACE INTO conversion_deliveries (destination, event_name, event_id, status, response, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(dest, eventName, eventId, status, response ? String(response).slice(0, 500) : null, db.now());
}

async function sendMetaCapi(eventName, eventId, { email, firstName, ids, sourceUrl, value }) {
  const pixelId = settings.get('tracking.meta_pixel_id');
  const token = settings.secret('meta_capi_token');
  if (!settings.bool('tracking.meta_capi_enabled') || !pixelId || !token) return 'not_configured';
  if (!ids || !(ids.consent ? ids.consent.marketing : ids.m)) return 'no_consent';
  if (alreadyDelivered('meta_capi', eventId)) return 'duplicate';
  const userData = { em: email ? [sha(email)] : undefined, fn: firstName ? [sha(firstName)] : undefined, fbp: ids.fbp, fbc: ids.fbc, client_user_agent: ids.ua, client_ip_address: ids.ip };
  const body = {
    data: [{ event_name: MAP[eventName]?.meta || eventName, event_time: Math.floor(Date.now() / 1000), event_id: eventId, action_source: ids.ua ? 'website' : 'system_generated', event_source_url: sourceUrl, user_data: userData, custom_data: value ? { value, currency: 'EUR' } : undefined }],
  };
  const testCode = settings.secret('meta_test_event_code');
  if (testCode) body.test_event_code = testCode;
  const version = process.env.META_GRAPH_VERSION || 'v23.0';
  try {
    const res = await fetch(`https://graph.facebook.com/${version}/${encodeURIComponent(pixelId)}/events?access_token=${encodeURIComponent(token)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
    });
    const text = await res.text();
    logDelivery('meta_capi', eventName, eventId, res.ok ? 'sent' : 'failed', text);
    return res.ok ? 'sent' : 'failed';
  } catch (e) {
    logDelivery('meta_capi', eventName, eventId, 'failed', e.message);
    return 'failed';
  }
}

async function sendGa4(eventName, eventId, { ids, value, leadPublicId }) {
  const measurementId = settings.get('tracking.ga4_id');
  const secret = settings.secret('ga4_api_secret');
  if (!settings.bool('tracking.ga4_mp_enabled') || !measurementId || !secret) return 'not_configured';
  if (!ids || !(ids.consent ? ids.consent.analytics : ids.a) || !ids.ga_client_id) return 'no_consent';
  if (alreadyDelivered('ga4_mp', eventId)) return 'duplicate';
  const params = { event_id: eventId, engagement_time_msec: 1 };
  if (value) Object.assign(params, { value, currency: 'EUR', transaction_id: eventId });
  try {
    const res = await fetch(`https://www.google-analytics.com/mp/collect?measurement_id=${encodeURIComponent(measurementId)}&api_secret=${encodeURIComponent(secret)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: ids.ga_client_id, user_id: leadPublicId || undefined, events: [{ name: MAP[eventName]?.ga4 || eventName, params }] }), signal: AbortSignal.timeout(10000),
    });
    logDelivery('ga4_mp', eventName, eventId, res.ok ? 'sent' : 'failed', `HTTP ${res.status}`);
    return res.ok ? 'sent' : 'failed';
  } catch (e) {
    logDelivery('ga4_mp', eventName, eventId, 'failed', e.message);
    return 'failed';
  }
}

/**
 * Server-side conversion: GA4 MP for events the browser cannot see (qualified, sale), Meta CAPI for all mapped events.
 * Never throws; runs in the background.
 */
function serverConversion(eventName, eventId, payload) {
  const tasks = [sendMetaCapi(eventName, eventId, payload)];
  if (['qualified_application', 'sale', 'call_completed'].includes(eventName)) tasks.push(sendGa4(eventName, eventId, payload));
  return Promise.allSettled(tasks);
}

function parseIds(json) {
  try {
    return json ? JSON.parse(json) : null;
  } catch {
    return null;
  }
}

module.exports = { record, consentFromReq, trackingIdsFromReq, stripVolatile, serverConversion, parseIds, CLIENT_EVENTS, MAP };
