'use strict';
/**
 * Email automation engine — a durable queue in `email_sends`.
 *
 * - enrollLead(): schedules the delivery email (always) + nurture emails (only with marketing consent).
 * - processDue(): sends due emails, re-checking consent, status, template/sequence activation at send time.
 * - Retries with exponential backoff; at most one nurture email per lead per `email.min_gap_hours`.
 * - Open pixel + signed click redirects; one-click unsubscribe (RFC 8058 List-Unsubscribe-Post).
 */
const db = require('../db');
const config = require('../config');
const settings = require('./settings');
const mailer = require('./mailer');
const links = require('./links');
const { render } = require('./emailRender');
const { randomToken } = require('../lib/crypto');
const { date } = require('../lib/format');

const MAX_ATTEMPTS = 5;
const hoursFrom = (iso, h) => new Date(new Date(iso).getTime() + h * 3600_000).toISOString();

function template(key) {
  return db.get().prepare('SELECT t.*, s.is_active AS sequence_active FROM email_templates t LEFT JOIN email_sequences s ON s.id = t.sequence_id WHERE t.key = ?').get(key);
}

function leadContext(lead) {
  return {
    first_name: lead.first_name,
    email: lead.email,
    framework_link: links.downloadUrl(lead),
    apply_link: links.applyUrl(lead),
    sender_name: settings.get('sender.from_name') || settings.get('brand.name'),
  };
}

function insertSend({ templateRow, lead, app, booking, to, scheduledFor, isSample = 0 }) {
  const now = db.now();
  const r = db
    .get()
    .prepare(`INSERT OR IGNORE INTO email_sends (template_id, template_key, lead_id, application_id, booking_id, to_email, subject, scheduled_for, status, tracking_token, is_sample, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?, ?)`)
    .run(templateRow.id, templateRow.key, lead ? lead.id : null, app ? app.id : null, booking ? booking.id : null, to, templateRow.subject, scheduledFor, randomToken(18), isSample, now, now);
  return r.changes ? r.lastInsertRowid : null;
}

/** Schedules the lead magnet delivery + nurture sequence for a lead. Idempotent per template. */
function enrollLead(lead) {
  const d = db.get();
  const enrolledAt = lead.enrolled_at || lead.created_at || db.now();
  const templates = d
    .prepare(`SELECT t.* FROM email_templates t JOIN email_sequences s ON s.id = t.sequence_id
              WHERE s.key = 'nurture' AND t.kind = 'sequence' AND t.is_active = 1 ORDER BY t.position`)
    .all();
  const ids = [];
  for (const t of templates) {
    if (t.requires_marketing_consent && !lead.marketing_consent) continue;
    const id = insertSend({ templateRow: t, lead, to: lead.email, scheduledFor: hoursFrom(enrolledAt, t.delay_hours), isSample: lead.is_sample });
    if (id) ids.push(id);
  }
  const hasNurture = templates.some((t) => t.requires_marketing_consent) && lead.marketing_consent;
  d.prepare('UPDATE leads SET enrolled_at = COALESCE(enrolled_at, ?), sequence_status = ?, updated_at = ? WHERE id = ?').run(enrolledAt, hasNurture ? 'active' : 'not_enrolled', db.now(), lead.id);
  return ids;
}

/** Queues a transactional email (sent on the next processing pass, normally immediately). */
function queueTransactional(key, { to, lead = null, app = null, booking = null, scheduledFor = null }) {
  const t = template(key);
  if (!t || !t.is_active || !to) return null;
  return insertSend({ templateRow: t, lead, app, booking, to, scheduledFor: scheduledFor || db.now(), isSample: (lead && lead.is_sample) || (app && app.is_sample) || 0 });
}

function buildContext(send, t) {
  const d = db.get();
  const lead = send.lead_id ? d.prepare('SELECT * FROM leads WHERE id = ?').get(send.lead_id) : null;
  const app = send.application_id ? d.prepare('SELECT * FROM applications WHERE id = ?').get(send.application_id) : null;
  const booking = send.booking_id ? d.prepare('SELECT * FROM bookings WHERE id = ?').get(send.booking_id) : null;
  const ctx = { sender_name: settings.get('sender.from_name') || settings.get('brand.name'), email: send.to_email, apply_link: links.applyUrl(lead) };
  if (lead) Object.assign(ctx, leadContext(lead));
  if (app) {
    Object.assign(ctx, {
      first_name: app.full_name.split(/\s+/)[0],
      full_name: app.full_name,
      business_name: app.business_name,
      email: app.email,
      booking_link: links.bookingUrl(app),
      qualification_status: app.qualification_status,
      admin_link: `${config.baseUrl}/admin/applications/${app.id}`,
    });
  }
  if (booking) {
    Object.assign(ctx, {
      full_name: booking.invitee_name || ctx.full_name,
      first_name: ctx.first_name || String(booking.invitee_name || '').split(/\s+/)[0],
      email: booking.invitee_email || ctx.email,
      session_time: booking.start_time ? date(booking.start_time, true) : 'the agreed time',
      reschedule_link: booking.reschedule_url || '',
      cancel_link: booking.cancel_url || '',
    });
    if (t.key === 'internal_new_booking') ctx.admin_link = `${config.baseUrl}/admin/bookings`;
  }
  return { ctx, lead, app, booking };
}

/** Decides whether a send may go out now. Returns { action: 'send'|'skip'|'hold'|'postpone', reason, until } */
function gate(send, t, lead) {
  if (!t) return { action: 'skip', reason: 'Template deleted' };
  if (!t.is_active) return { action: 'skip', reason: 'Template deactivated' };
  if (t.kind === 'sequence') {
    if (!lead) return { action: 'skip', reason: 'Lead no longer exists' };
    // The delivery email fulfils an explicit request, so only hard-stop states block it.
    if (!t.requires_marketing_consent && ['erased', 'bounced', 'complained'].includes(lead.status)) return { action: 'skip', reason: `Lead is ${lead.status}` };
    if (t.requires_marketing_consent) {
      if (lead.status !== 'active') return { action: 'skip', reason: `Lead is ${lead.status}` };
      if (!lead.marketing_consent) return { action: 'skip', reason: 'No marketing consent' };
      if (!t.sequence_active) return { action: 'hold', reason: 'Sequence paused' };
      if (lead.sequence_status === 'paused') return { action: 'hold', reason: 'Lead sequence paused' };
      if (['stopped', 'completed'].includes(lead.sequence_status)) return { action: 'skip', reason: `Lead sequence ${lead.sequence_status}` };
      const gapH = settings.int('email.min_gap_hours', 20);
      const last = db.get().prepare(`SELECT MAX(sent_at) AS last FROM email_sends WHERE lead_id = ? AND status = 'sent' AND template_key LIKE 'nurture_%' AND template_key != 'nurture_1'`).get(lead.id).last;
      if (gapH > 0 && last && Date.now() - new Date(last).getTime() < gapH * 3600_000) return { action: 'postpone', reason: 'Minimum gap', until: hoursFrom(last, gapH) };
      const sendHour = settings.get('email.send_hour_utc');
      if (/^\d{1,2}$/.test(sendHour) && new Date().getUTCHours() !== Number(sendHour)) {
        const next = new Date();
        next.setUTCMinutes(0, 0, 0);
        next.setUTCHours(Number(sendHour));
        if (next <= new Date()) next.setUTCDate(next.getUTCDate() + 1);
        return { action: 'postpone', reason: 'Send window', until: next.toISOString() };
      }
    }
  } else if (lead && ['unsubscribed', 'erased', 'complained', 'bounced'].includes(lead.status) && !t.key.startsWith('internal_') && !t.key.startsWith('booking_') && !t.key.startsWith('application_')) {
    return { action: 'skip', reason: `Lead is ${lead.status}` };
  }
  return { action: 'send' };
}

async function deliver(sendId) {
  const d = db.get();
  // Atomically claim the row so concurrent workers never double-send.
  const claimed = d.prepare(`UPDATE email_sends SET status = 'sending', attempts = attempts + 1, updated_at = ? WHERE id = ? AND status = 'scheduled'`).run(db.now(), sendId);
  if (!claimed.changes) return { status: 'not_claimed' };
  const send = d.prepare('SELECT * FROM email_sends WHERE id = ?').get(sendId);
  const t = send.template_key ? template(send.template_key) : null;
  const { ctx, lead } = buildContext(send, t || {});
  const g = gate(send, t, lead);
  const now = db.now();
  if (g.action === 'skip') {
    d.prepare(`UPDATE email_sends SET status = 'skipped', skip_reason = ?, attempts = attempts - 1, updated_at = ? WHERE id = ?`).run(g.reason, now, sendId);
    return { status: 'skipped', reason: g.reason };
  }
  if (g.action === 'hold' || g.action === 'postpone') {
    const until = g.until || hoursFrom(now, 1);
    d.prepare(`UPDATE email_sends SET status = 'scheduled', scheduled_for = ?, skip_reason = ?, attempts = attempts - 1, updated_at = ? WHERE id = ?`).run(until, g.reason, now, sendId);
    return { status: g.action, reason: g.reason };
  }

  const internal = t.key.startsWith('internal_');
  const marketing = t.kind === 'sequence' && !!t.requires_marketing_consent;
  const unsubscribeUrl = lead && !internal ? links.unsubscribeUrl(lead) : '';
  const rendered = render(t, ctx, { token: send.tracking_token, unsubscribeUrl, marketing, internal });
  const headers = {};
  if (unsubscribeUrl) {
    headers['List-Unsubscribe'] = `<${unsubscribeUrl}>`;
    headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
  }
  try {
    const res = await mailer.send({ to: send.to_email, subject: rendered.subject, html: rendered.html, text: rendered.text, headers, stream: marketing ? 'broadcast' : 'outbound' });
    d.prepare(`UPDATE email_sends SET status = 'sent', subject = ?, provider = ?, provider_message_id = ?, sent_at = ?, last_error = NULL, skip_reason = NULL, updated_at = ? WHERE id = ?`).run(rendered.subject, res.provider, res.messageId, db.now(), db.now(), sendId);
    d.prepare(`INSERT INTO email_events (send_id, lead_id, type, created_at) VALUES (?, ?, 'sent', ?)`).run(sendId, send.lead_id, db.now());
    if (t.kind === 'sequence' && lead) maybeCompleteSequence(lead.id);
    if (send.booking_id && t.key === 'booking_confirmed') d.prepare('UPDATE bookings SET confirmation_sent_at = ? WHERE id = ?').run(db.now(), send.booking_id);
    if (send.booking_id && t.key === 'booking_reminder') d.prepare('UPDATE bookings SET reminder_sent_at = ? WHERE id = ?').run(db.now(), send.booking_id);
    return { status: 'sent', messageId: res.messageId };
  } catch (err) {
    const attempts = send.attempts;
    const final = attempts >= MAX_ATTEMPTS;
    const retryAt = new Date(Date.now() + 5 * 60_000 * 2 ** (attempts - 1)).toISOString();
    d.prepare(`UPDATE email_sends SET status = ?, scheduled_for = ?, last_error = ?, updated_at = ? WHERE id = ?`).run(final ? 'failed' : 'scheduled', final ? send.scheduled_for : retryAt, String(err.message).slice(0, 500), db.now(), sendId);
    if (final) d.prepare(`INSERT INTO email_events (send_id, lead_id, type, meta, created_at) VALUES (?, ?, 'failed', ?, ?)`).run(sendId, send.lead_id, JSON.stringify({ error: String(err.message).slice(0, 300) }), db.now());
    // eslint-disable-next-line no-console
    if (!config.isTest) console.error(`[emails] send ${sendId} failed (attempt ${attempts}): ${err.message}`);
    return { status: final ? 'failed' : 'retry', error: err.message };
  }
}

function maybeCompleteSequence(leadId) {
  const d = db.get();
  const remaining = d.prepare(`SELECT COUNT(*) AS n FROM email_sends WHERE lead_id = ? AND status IN ('scheduled','sending') AND template_key LIKE 'nurture_%'`).get(leadId).n;
  if (!remaining) d.prepare(`UPDATE leads SET sequence_status = 'completed', updated_at = ? WHERE id = ? AND sequence_status = 'active'`).run(db.now(), leadId);
}

let processing = false;
async function processDue(limit = 50) {
  if (processing) return { skipped: true };
  processing = true;
  const results = { sent: 0, skipped: 0, failed: 0, held: 0 };
  try {
    const due = db.get().prepare(`SELECT id FROM email_sends WHERE status = 'scheduled' AND scheduled_for <= ? ORDER BY scheduled_for LIMIT ?`).all(db.now(), limit);
    for (const { id } of due) {
      const r = await deliver(id);
      if (r.status === 'sent') results.sent++;
      else if (r.status === 'skipped') results.skipped++;
      else if (r.status === 'failed' || r.status === 'retry') results.failed++;
      else results.held++;
    }
  } finally {
    processing = false;
  }
  return results;
}

/** Fire-and-forget immediate processing (used right after a form submission). */
function kick() {
  setImmediate(() => processDue(20).catch(() => {}));
}

function recordOpen(token) {
  const d = db.get();
  const send = d.prepare('SELECT id, lead_id, opened_at FROM email_sends WHERE tracking_token = ?').get(String(token));
  if (!send) return;
  d.prepare('UPDATE email_sends SET open_count = open_count + 1, opened_at = COALESCE(opened_at, ?) WHERE id = ?').run(db.now(), send.id);
  if (!send.opened_at) d.prepare(`INSERT INTO email_events (send_id, lead_id, type, created_at) VALUES (?, ?, 'open', ?)`).run(send.id, send.lead_id, db.now());
}

function recordClick(token, url) {
  const d = db.get();
  const send = d.prepare('SELECT id, lead_id FROM email_sends WHERE tracking_token = ?').get(String(token));
  if (!send) return;
  d.prepare('UPDATE email_sends SET click_count = click_count + 1, clicked_at = COALESCE(clicked_at, ?), opened_at = COALESCE(opened_at, ?) WHERE id = ?').run(db.now(), db.now(), send.id);
  d.prepare(`INSERT INTO email_events (send_id, lead_id, type, url, created_at) VALUES (?, ?, 'click', ?, ?)`).run(send.id, send.lead_id, String(url).slice(0, 500), db.now());
}

function unsubscribe(leadId, via = 'link') {
  const d = db.get();
  const lead = d.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
  if (!lead || lead.status === 'erased') return false;
  const now = db.now();
  d.transaction(() => {
    d.prepare(`UPDATE leads SET status = CASE WHEN status = 'active' THEN 'unsubscribed' ELSE status END, marketing_consent = 0, sequence_status = 'stopped', unsubscribed_at = COALESCE(unsubscribed_at, ?), updated_at = ? WHERE id = ?`).run(now, now, leadId);
    d.prepare(`UPDATE email_sends SET status = 'canceled', skip_reason = 'Unsubscribed', updated_at = ? WHERE lead_id = ? AND status = 'scheduled' AND template_key LIKE 'nurture_%'`).run(now, leadId);
    d.prepare(`INSERT INTO email_events (lead_id, type, meta, created_at) VALUES (?, 'unsubscribe', ?, ?)`).run(leadId, JSON.stringify({ via }), now);
  })();
  // Mirror the opt-out in the connected email platform (lazy require avoids a load cycle).
  setImmediate(() => require('./contactSync').syncLead(leadId).catch(() => {}));
  return true;
}

/** Called when a template's delay changes: moves pending sends to the new offset from each lead's enrolment. */
function rescheduleTemplate(templateId) {
  const d = db.get();
  const t = d.prepare('SELECT * FROM email_templates WHERE id = ?').get(templateId);
  if (!t || t.kind !== 'sequence') return 0;
  const rows = d.prepare(`SELECT s.id, l.enrolled_at FROM email_sends s JOIN leads l ON l.id = s.lead_id WHERE s.template_id = ? AND s.status = 'scheduled'`).all(templateId);
  const upd = d.prepare('UPDATE email_sends SET scheduled_for = ?, updated_at = ? WHERE id = ?');
  for (const r of rows) upd.run(hoursFrom(r.enrolled_at, t.delay_hours), db.now(), r.id);
  return rows.length;
}

/** Sends a rendered test of any template to an address (not tracked, not stored as a lead send). */
async function sendTest(templateId, to) {
  const t = db.get().prepare('SELECT * FROM email_templates WHERE id = ?').get(templateId);
  if (!t) throw new Error('Template not found');
  const sample = sampleContext();
  const rendered = render(t, sample, { unsubscribeUrl: `${config.baseUrl}/unsubscribe/preview`, marketing: t.kind === 'sequence' });
  return mailer.send({ to, subject: `[TEST] ${rendered.subject}`, html: rendered.html, text: rendered.text });
}

function sampleContext() {
  return {
    first_name: 'Alex', full_name: 'Alex Example', email: 'alex@example.com', business_name: 'Example Advisory',
    framework_link: `${config.baseUrl}/download/preview`, apply_link: `${config.baseUrl}/apply`, booking_link: `${config.baseUrl}/apply`,
    session_time: date(new Date(Date.now() + 3 * 86400_000).toISOString(), true), reschedule_link: 'https://calendly.com', cancel_link: 'https://calendly.com',
    qualification_status: 'qualified', admin_link: `${config.baseUrl}/admin`, sender_name: settings.get('sender.from_name'),
  };
}

function preview(templateRow) {
  return render(templateRow, sampleContext(), { unsubscribeUrl: '#unsubscribe', marketing: templateRow.kind === 'sequence', internal: templateRow.key.startsWith('internal_') });
}

/** Booking reminders: queue reminder emails for upcoming sessions. */
function queueBookingReminders() {
  if (!settings.bool('booking.send_reminder_email')) return 0;
  const hours = settings.int('booking.reminder_hours', 24);
  const d = db.get();
  const nowIso = db.now();
  const horizon = hoursFrom(nowIso, hours);
  const rows = d
    .prepare(`SELECT * FROM bookings WHERE status = 'scheduled' AND reminder_sent_at IS NULL AND start_time > ? AND start_time <= ? AND invitee_email IS NOT NULL`)
    .all(hoursFrom(nowIso, 1), horizon);
  let n = 0;
  for (const b of rows) {
    const already = d.prepare(`SELECT 1 FROM email_sends WHERE booking_id = ? AND template_key = 'booking_reminder' AND status IN ('scheduled','sending','sent')`).get(b.id);
    if (already) continue;
    if (queueTransactional('booking_reminder', { to: b.invitee_email, booking: b })) n++;
  }
  return n;
}

module.exports = { enrollLead, queueTransactional, processDue, deliver, kick, recordOpen, recordClick, unsubscribe, rescheduleTemplate, sendTest, preview, queueBookingReminders, template, gate };
