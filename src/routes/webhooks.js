'use strict';
/**
 * Inbound webhooks + cron. Mounted BEFORE the JSON/CSRF middleware because signatures
 * are computed over the raw request body.
 */
const express = require('express');
const config = require('../config');
const db = require('../db');
const settings = require('../services/settings');
const bookings = require('../services/bookings');
const scheduler = require('../services/scheduler');
const audit = require('../services/audit');
const { safeEqual } = require('../lib/crypto');
const { limiter } = require('../lib/ratelimit');

const router = express.Router();
const raw = express.raw({ type: '*/*', limit: '512kb' });

router.post('/webhooks/calendly', limiter('wh-calendly', 120, 60_000), raw, (req, res) => {
  const body = req.body ? req.body.toString('utf8') : '';
  const sig = bookings.verifySignature(body, req.get('Calendly-Webhook-Signature'));
  if (!sig.ok) return res.status(401).json({ ok: false, error: sig.reason });
  let payload;
  try {
    payload = JSON.parse(body);
  } catch {
    return res.status(400).json({ ok: false, error: 'Invalid JSON' });
  }
  const result = bookings.handleWebhook(payload);
  audit.system('calendly.webhook', 'booking', result.bookingId || null, { event: payload.event, handled: result.handled, reason: result.reason });
  return res.json({ ok: true, ...result });
});

/**
 * Email provider events (bounces, spam complaints, deliveries).
 * Configure the provider to POST to /webhooks/email?key=<EMAIL_WEBHOOK_SECRET>.
 * Supports Postmark and Resend payload shapes.
 */
router.post('/webhooks/email', limiter('wh-email', 300, 60_000), raw, (req, res) => {
  const secret = settings.secret('email_webhook_secret');
  if (!secret || !safeEqual(String(req.query.key || ''), secret)) return res.status(401).json({ ok: false });
  let p;
  try {
    p = JSON.parse(req.body.toString('utf8'));
  } catch {
    return res.status(400).json({ ok: false });
  }
  const d = db.get();
  let type = null;
  let messageId = null;
  let email = null;
  if (p.RecordType) {
    // Postmark
    messageId = p.MessageID;
    email = p.Email || p.Recipient;
    type = { Bounce: p.Type === 'HardBounce' ? 'bounce' : null, SpamComplaint: 'complaint', Delivery: 'delivered' }[p.RecordType] || null;
  } else if (p.type && p.data) {
    // Resend
    messageId = p.data.email_id;
    email = Array.isArray(p.data.to) ? p.data.to[0] : p.data.to;
    type = { 'email.bounced': 'bounce', 'email.complained': 'complaint', 'email.delivered': 'delivered' }[p.type] || null;
  }
  if (!type) return res.json({ ok: true, ignored: true });
  const send = messageId ? d.prepare('SELECT id, lead_id FROM email_sends WHERE provider_message_id = ?').get(String(messageId)) : null;
  const leadId = send ? send.lead_id : email ? (d.prepare('SELECT id FROM leads WHERE email = ?').get(String(email)) || {}).id : null;
  d.prepare('INSERT INTO email_events (send_id, lead_id, type, created_at) VALUES (?, ?, ?, ?)').run(send ? send.id : null, leadId || null, type, db.now());
  if (leadId && (type === 'bounce' || type === 'complaint')) {
    const status = type === 'bounce' ? 'bounced' : 'complained';
    d.prepare(`UPDATE leads SET status = ?, sequence_status = 'stopped', updated_at = ? WHERE id = ? AND status != 'erased'`).run(status, db.now(), leadId);
    d.prepare(`UPDATE email_sends SET status = 'canceled', skip_reason = ? WHERE lead_id = ? AND status = 'scheduled'`).run(`Lead ${status}`, leadId);
    require('../services/contactSync').syncLead(leadId).catch(() => {}); // suppress in the ESP too
  }
  return res.json({ ok: true });
});

/** External cron trigger for hosts without a long-running process. */
router.post('/internal/cron', limiter('cron', 30, 60_000), async (req, res) => {
  if (!config.cronSecret || !safeEqual(String(req.get('x-cron-secret') || ''), config.cronSecret)) return res.status(401).json({ ok: false });
  const result = await scheduler.tick();
  return res.json({ ok: true, result });
});

module.exports = router;
