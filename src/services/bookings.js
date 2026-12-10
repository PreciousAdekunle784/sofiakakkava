'use strict';
/**
 * Booking integration (Calendly first-class; generic external link supported).
 *
 * Calendly owns availability, double-booking prevention, rescheduling and cancellation.
 * We link bookings to applications via utm_content=<application public id>, and learn about
 * bookings from (a) the embed's postMessage, verified against the Calendly API when a token is
 * configured, and (b) signed webhooks (invitee.created / invitee.canceled) — the source of truth.
 * No slots are ever invented: without a provider, applicants get configurable instructions.
 */
const crypto = require('crypto');
const db = require('../db');
const settings = require('./settings');
const emails = require('./emails');
const tracking = require('./tracking');
const applications = require('./applications');

const API = 'https://api.calendly.com';
const URI_RE = /^https:\/\/api\.calendly\.com\/scheduled_events\/[A-Za-z0-9-]+(\/invitees\/[A-Za-z0-9-]+)?$/;

function providerConfig() {
  const provider = settings.get('booking.provider');
  return {
    provider,
    calendlyUrl: settings.get('booking.calendly_url'),
    externalUrl: settings.get('booking.external_url'),
    hasToken: !!settings.secret('calendly_token'),
    hasSigningKey: !!settings.secret('calendly_signing_key'),
    ready: applications.bookingAvailable(),
  };
}

async function calendly(path, { method = 'GET', body } = {}) {
  const token = settings.secret('calendly_token');
  if (!token) throw new Error('Calendly token not configured');
  const url = path.startsWith('https://') ? path : `${API}${path}`;
  if (!url.startsWith(API)) throw new Error('Refusing non-Calendly URL');
  const res = await fetch(url, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(12000) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Calendly HTTP ${res.status}: ${data.message || data.title || 'error'}`);
  return data;
}

function activeBookingFor(appId) {
  return db.get().prepare(`SELECT * FROM bookings WHERE application_id = ? AND status = 'scheduled' ORDER BY start_time DESC LIMIT 1`).get(appId);
}

/** Inserts or updates a booking keyed by the provider invitee URI. Returns { booking, created }. */
function upsert(data) {
  const d = db.get();
  const now = db.now();
  const existing = data.provider_invitee_uri ? d.prepare('SELECT * FROM bookings WHERE provider_invitee_uri = ?').get(data.provider_invitee_uri) : null;
  if (existing) {
    d.prepare(`UPDATE bookings SET application_id = COALESCE(?, application_id), lead_id = COALESCE(?, lead_id), invitee_name = COALESCE(?, invitee_name), invitee_email = COALESCE(?, invitee_email),
               start_time = COALESCE(?, start_time), end_time = COALESCE(?, end_time), cancel_url = COALESCE(?, cancel_url), reschedule_url = COALESCE(?, reschedule_url),
               verified = MAX(verified, ?), updated_at = ? WHERE id = ?`)
      .run(data.application_id || null, data.lead_id || null, data.invitee_name || null, data.invitee_email || null, data.start_time || null, data.end_time || null, data.cancel_url || null, data.reschedule_url || null, data.verified ? 1 : 0, now, existing.id);
    return { booking: d.prepare('SELECT * FROM bookings WHERE id = ?').get(existing.id), created: false };
  }
  const r = d
    .prepare(`INSERT INTO bookings (application_id, lead_id, provider, provider_event_uri, provider_invitee_uri, invitee_name, invitee_email, start_time, end_time, status, cancel_url, reschedule_url, verified, is_sample, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?, ?, ?, ?)`)
    .run(data.application_id || null, data.lead_id || null, data.provider || 'calendly', data.provider_event_uri || null, data.provider_invitee_uri || null, data.invitee_name || null, data.invitee_email || null, data.start_time || null, data.end_time || null, data.cancel_url || null, data.reschedule_url || null, data.verified ? 1 : 0, data.is_sample ? 1 : 0, now, now);
  return { booking: d.prepare('SELECT * FROM bookings WHERE id = ?').get(r.lastInsertRowid), created: true };
}

/** Side effects of a new booking: pipeline stage, funnel event, CAPI, emails. Idempotent via dedupe keys. */
function onCreated(booking, { ids } = {}) {
  const d = db.get();
  const app = booking.application_id ? d.prepare('SELECT * FROM applications WHERE id = ?').get(booking.application_id) : null;
  if (app && ['new', 'reviewing', 'contacted'].includes(app.pipeline_stage)) d.prepare(`UPDATE applications SET pipeline_stage = 'call_booked', updated_at = ? WHERE id = ?`).run(db.now(), app.id);
  const first = tracking.record('booking_complete', { application_id: booking.application_id, lead_id: booking.lead_id, dedupe_key: `booking:${booking.provider_invitee_uri || booking.id}`, page: '/apply/book', is_sample: booking.is_sample });
  if (!first) return false;
  if (app && !booking.is_sample) tracking.serverConversion('booking_complete', `booking_${booking.id}`, { email: booking.invitee_email || app.email, firstName: (booking.invitee_name || app.full_name).split(' ')[0], ids: ids || tracking.parseIds(app.tracking_ids) });
  if (settings.bool('booking.send_confirmation_email') && booking.invitee_email) emails.queueTransactional('booking_confirmed', { to: booking.invitee_email, booking, app });
  const notify = settings.get('sender.notify_email');
  if (notify) emails.queueTransactional('internal_new_booking', { to: notify, booking, app });
  emails.kick();
  return true;
}

/**
 * Called from the booking page when the Calendly embed reports `calendly.event_scheduled`.
 * With an API token we fetch the invitee to verify it and obtain the details; without one we
 * record an unverified booking that the webhook (or Sofia) can confirm later.
 */
async function recordFromEmbed(app, { eventUri, inviteeUri }, req) {
  if (!URI_RE.test(eventUri || '') || !URI_RE.test(inviteeUri || '') || !inviteeUri.startsWith(eventUri)) throw new Error('Invalid booking reference');
  const data = { application_id: app.id, lead_id: app.lead_id, provider: 'calendly', provider_event_uri: eventUri, provider_invitee_uri: inviteeUri, invitee_name: app.full_name, invitee_email: app.email };
  if (providerConfig().hasToken) {
    const inv = (await calendly(inviteeUri)).resource;
    const ev = (await calendly(eventUri)).resource;
    Object.assign(data, { invitee_name: inv.name, invitee_email: inv.email, cancel_url: inv.cancel_url, reschedule_url: inv.reschedule_url, start_time: ev.start_time, end_time: ev.end_time, verified: 1 });
    if (inv.status === 'canceled') throw new Error('Booking was canceled');
  }
  const { booking } = upsert(data);
  onCreated(booking, { ids: tracking.trackingIdsFromReq(req) });
  return booking;
}

/** Verifies the Calendly-Webhook-Signature header ("t=<ts>,v1=<hex>"). */
function verifySignature(rawBody, header) {
  const key = settings.secret('calendly_signing_key');
  if (!key) return { ok: false, reason: 'Signing key not configured' };
  const parts = Object.fromEntries(String(header || '').split(',').map((p) => p.split('=').map((s) => s.trim())));
  if (!parts.t || !parts.v1) return { ok: false, reason: 'Missing signature' };
  if (Math.abs(Date.now() / 1000 - Number(parts.t)) > 180) return { ok: false, reason: 'Stale signature' };
  const expected = crypto.createHmac('sha256', key).update(`${parts.t}.${rawBody}`).digest('hex');
  const ok = expected.length === parts.v1.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts.v1));
  return { ok, reason: ok ? '' : 'Bad signature' };
}

function findApplication(payload) {
  const d = db.get();
  const pid = payload.tracking && payload.tracking.utm_content;
  if (pid && /^ap_[\w-]+$/.test(pid)) {
    const a = d.prepare('SELECT * FROM applications WHERE public_id = ?').get(pid);
    if (a) return a;
  }
  return payload.email ? d.prepare('SELECT * FROM applications WHERE email = ? ORDER BY created_at DESC LIMIT 1').get(payload.email) : null;
}

function handleWebhook(body) {
  const event = body && body.event;
  const p = body && body.payload;
  if (!event || !p) return { handled: false, reason: 'Malformed payload' };
  const d = db.get();
  if (event === 'invitee.created') {
    const app = findApplication(p);
    const { booking } = upsert({
      application_id: app ? app.id : null, lead_id: app ? app.lead_id : null, provider: 'calendly',
      provider_event_uri: p.scheduled_event ? p.scheduled_event.uri : p.event, provider_invitee_uri: p.uri,
      invitee_name: p.name, invitee_email: p.email, start_time: p.scheduled_event && p.scheduled_event.start_time, end_time: p.scheduled_event && p.scheduled_event.end_time,
      cancel_url: p.cancel_url, reschedule_url: p.reschedule_url, verified: 1,
    });
    // A reschedule arrives as invitee.created with old_invitee set.
    if (p.old_invitee) d.prepare(`UPDATE bookings SET status = 'rescheduled', updated_at = ? WHERE provider_invitee_uri = ?`).run(db.now(), p.old_invitee);
    onCreated(booking);
    return { handled: true, bookingId: booking.id };
  }
  if (event === 'invitee.canceled') {
    const b = d.prepare('SELECT * FROM bookings WHERE provider_invitee_uri = ?').get(p.uri);
    if (!b) return { handled: false, reason: 'Unknown booking' };
    const status = p.rescheduled ? 'rescheduled' : 'canceled';
    d.prepare('UPDATE bookings SET status = ?, cancel_reason = ?, updated_at = ? WHERE id = ?').run(status, (p.cancellation && p.cancellation.reason) || null, db.now(), b.id);
    if (status === 'canceled') {
      tracking.record('booking_canceled', { application_id: b.application_id, dedupe_key: `booking_canceled:${b.id}` });
      if (b.application_id) d.prepare(`UPDATE applications SET pipeline_stage = 'reviewing', updated_at = ? WHERE id = ? AND pipeline_stage = 'call_booked'`).run(db.now(), b.application_id);
      d.prepare(`UPDATE email_sends SET status = 'canceled', skip_reason = 'Booking canceled' WHERE booking_id = ? AND status = 'scheduled'`).run(b.id);
    }
    return { handled: true, bookingId: b.id, status };
  }
  return { handled: false, reason: `Ignored event ${event}` };
}

function setStatus(bookingId, status) {
  if (!['scheduled', 'canceled', 'rescheduled', 'completed', 'no_show'].includes(status)) return null;
  const d = db.get();
  const b = d.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
  if (!b) return null;
  d.prepare('UPDATE bookings SET status = ?, completed_at = CASE WHEN ? = \'completed\' THEN ? ELSE completed_at END, updated_at = ? WHERE id = ?').run(status, status, db.now(), db.now(), bookingId);
  if (status === 'completed' && b.application_id) {
    const app = d.prepare('SELECT pipeline_stage FROM applications WHERE id = ?').get(b.application_id);
    if (app && ['new', 'reviewing', 'contacted', 'call_booked'].includes(app.pipeline_stage)) applications.setStage(b.application_id, 'call_completed');
  }
  return d.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
}

/** Admin: create a manual booking (e.g. arranged by email when no provider is connected). */
function createManual({ applicationId, startTime }) {
  const d = db.get();
  const app = d.prepare('SELECT * FROM applications WHERE id = ?').get(applicationId);
  if (!app) throw new Error('Application not found');
  const start = new Date(startTime);
  if (Number.isNaN(start.getTime())) throw new Error('Invalid date/time');
  const clash = d.prepare(`SELECT 1 FROM bookings WHERE status = 'scheduled' AND start_time = ?`).get(start.toISOString());
  if (clash) throw new Error('Another session is already booked at that exact time.');
  const { booking } = upsert({ application_id: app.id, lead_id: app.lead_id, provider: 'manual', provider_invitee_uri: `manual:${crypto.randomUUID()}`, invitee_name: app.full_name, invitee_email: app.email, start_time: start.toISOString(), verified: 1, is_sample: app.is_sample });
  onCreated(booking);
  return booking;
}

async function testConnection() {
  const me = await calendly('/users/me');
  return { name: me.resource.name, email: me.resource.email, organization: me.resource.current_organization, schedulingUrl: me.resource.scheduling_url };
}

/** Creates a Calendly webhook subscription pointing at /webhooks/calendly (paid Calendly plans). */
async function createWebhookSubscription(callbackUrl, updatedBy) {
  const me = (await calendly('/users/me')).resource;
  const signingKey = crypto.randomBytes(24).toString('hex');
  const res = await calendly('/webhook_subscriptions', {
    method: 'POST',
    body: { url: callbackUrl, events: ['invitee.created', 'invitee.canceled'], organization: me.current_organization, user: me.uri, scope: 'user', signing_key: signingKey },
  });
  settings.setSecret('calendly_signing_key', signingKey, updatedBy);
  return res.resource;
}

module.exports = { providerConfig, upsert, onCreated, recordFromEmbed, verifySignature, handleWebhook, setStatus, createManual, testConnection, createWebhookSubscription, activeBookingFor, URI_RE };
