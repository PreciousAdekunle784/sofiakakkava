'use strict';
/** Email sequence & template management, queue monitoring, previews and test sends. */
const express = require('express');
const db = require('../../db');
const audit = require('../../services/audit');
const emails = require('../../services/emails');
const analytics = require('../../services/analytics');
const { clean, toInt, isEmail, safeUrl } = require('../../lib/validate');
const { requirePermission } = require('../../middleware/auth');

const router = express.Router();

router.get('/', (req, res) => {
  const d = db.get();
  const stats = analytics.emailStats(req.query.sample === '1');
  res.render('admin/emails', {
    title: 'Email automation',
    sequence: d.prepare(`SELECT * FROM email_sequences WHERE key = 'nurture'`).get(),
    nurture: stats.filter((t) => t.kind === 'sequence'),
    transactional: stats.filter((t) => t.kind === 'transactional'),
    queue: Object.fromEntries(d.prepare(`SELECT status, COUNT(*) n FROM email_sends WHERE is_sample = 0 GROUP BY status`).all().map((r) => [r.status, r.n])),
    leadStatus: Object.fromEntries(d.prepare(`SELECT sequence_status s, COUNT(*) n FROM leads WHERE status != 'erased' AND is_sample = 0 GROUP BY s`).all().map((r) => [r.s, r.n])),
    unsubscribes: d.prepare(`SELECT COUNT(*) n FROM email_events WHERE type = 'unsubscribe'`).get().n,
    bounces: d.prepare(`SELECT COUNT(*) n FROM email_events WHERE type IN ('bounce','complaint')`).get().n,
  });
});

router.post('/sequence', requirePermission('edit_emails'), (req, res) => {
  const active = req.body.is_active === '1' ? 1 : 0;
  db.get().prepare(`UPDATE email_sequences SET is_active = ?, updated_at = ? WHERE key = 'nurture'`).run(active, db.now());
  audit.log(req, active ? 'sequence.activated' : 'sequence.paused', 'email_sequence', 'nurture');
  res.flash('success', active ? 'Nurture sequence activated. Held emails will resume, spaced by the minimum gap.' : 'Nurture sequence paused. The framework delivery email still sends.');
  res.redirect(303, '/admin/emails');
});

router.get('/queue', (req, res) => {
  const status = ['scheduled', 'sent', 'failed', 'skipped', 'canceled', 'sending'].includes(req.query.status) ? req.query.status : 'scheduled';
  const rows = db
    .get()
    .prepare(`SELECT s.*, l.first_name, t.name AS template_name FROM email_sends s LEFT JOIN leads l ON l.id = s.lead_id LEFT JOIN email_templates t ON t.id = s.template_id
              WHERE s.status = ? ORDER BY ${status === 'scheduled' ? 's.scheduled_for ASC' : 's.updated_at DESC'} LIMIT 200`)
    .all(status);
  res.render('admin/email-queue', { title: 'Email queue', rows, status });
});

router.post('/queue/:id/retry', requirePermission('edit_emails'), (req, res) => {
  db.get().prepare(`UPDATE email_sends SET status = 'scheduled', attempts = 0, scheduled_for = ?, last_error = NULL, updated_at = ? WHERE id = ? AND status IN ('failed','skipped','canceled')`).run(db.now(), db.now(), toInt(req.params.id));
  emails.kick();
  audit.log(req, 'email_send.retry', 'email_send', req.params.id);
  res.flash('success', 'Email re-queued.');
  res.redirect(303, '/admin/emails/queue?status=scheduled');
});

router.post('/queue/:id/cancel', requirePermission('edit_emails'), (req, res) => {
  db.get().prepare(`UPDATE email_sends SET status = 'canceled', skip_reason = 'Canceled by admin', updated_at = ? WHERE id = ? AND status = 'scheduled'`).run(db.now(), toInt(req.params.id));
  audit.log(req, 'email_send.cancel', 'email_send', req.params.id);
  res.flash('success', 'Scheduled email canceled.');
  res.redirect(303, '/admin/emails/queue');
});

router.post('/process', requirePermission('edit_emails'), async (req, res) => {
  const r = await emails.processDue(100);
  audit.log(req, 'email_queue.processed', null, null, r);
  res.flash('success', r.skipped === true ? 'The queue is already being processed.' : `Queue processed: ${r.sent} sent, ${r.skipped} skipped, ${r.failed} failed, ${r.held} held.`);
  res.redirect(303, '/admin/emails/queue');
});

function loadTemplate(req, res, next) {
  const t = db.get().prepare('SELECT * FROM email_templates WHERE id = ?').get(toInt(req.params.id));
  if (!t) return res.status(404).render('admin/not-found', { title: 'Not found' });
  req.tpl = t;
  return next();
}

router.get('/:id', loadTemplate, (req, res) => {
  const stats = analytics.emailStats().find((s) => s.id === req.tpl.id);
  res.render('admin/email-edit', { title: req.tpl.name, t: req.tpl, stats, errors: {} });
});

router.get('/:id/preview', loadTemplate, (req, res) => {
  const out = emails.preview(req.tpl);
  // Rendered inside a sandboxed iframe in the editor.
  res.set('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; frame-ancestors 'self'");
  res.type('html').send(out.html);
});

router.post('/:id', requirePermission('edit_emails'), loadTemplate, (req, res) => {
  const t = req.tpl;
  const values = {
    name: clean(req.body.name, { max: 120 }) || t.name,
    subject: clean(req.body.subject, { max: 200 }),
    preheader: clean(req.body.preheader, { max: 200 }),
    body: clean(req.body.body, { max: 20000, multiline: true }),
    cta_label: clean(req.body.cta_label, { max: 80 }),
    cta_url: clean(req.body.cta_url, { max: 500 }),
    delay_hours: t.kind === 'sequence' ? toInt(req.body.delay_value, t.delay_hours, { min: 0, max: 24 * 365 }) * (req.body.delay_unit === 'days' ? 24 : 1) : 0,
    is_active: req.body.is_active === '1' ? 1 : 0,
  };
  const errors = {};
  if (!values.subject) errors.subject = 'Subject is required.';
  if (!values.body) errors.body = 'Body is required.';
  if (values.cta_url && !/^\{\{\w+\}\}$/.test(values.cta_url) && !safeUrl(values.cta_url, { allowRelative: false })) errors.cta_url = 'Use a full https:// URL or a merge tag such as {{apply_link}}.';
  if (values.cta_label && !values.cta_url) errors.cta_url = 'Add a URL for the button, or remove the label.';
  if (t.key === 'nurture_1' && !values.is_active) errors.is_active = 'The delivery email cannot be deactivated — leads must receive what they requested.';
  if (Object.keys(errors).length) return res.status(422).render('admin/email-edit', { title: t.name, t: { ...t, ...values }, stats: null, errors });
  db.get()
    .prepare('UPDATE email_templates SET name = @name, subject = @subject, preheader = @preheader, body = @body, cta_label = @cta_label, cta_url = @cta_url, delay_hours = @delay_hours, is_active = @is_active, updated_by = @by, updated_at = @now WHERE id = @id')
    .run({ ...values, by: req.admin.email, now: db.now(), id: t.id });
  let moved = 0;
  if (values.delay_hours !== t.delay_hours) moved = emails.rescheduleTemplate(t.id);
  audit.log(req, 'email_template.updated', 'email_template', t.id, { key: t.key, active: values.is_active, delay_hours: values.delay_hours });
  res.flash('success', `Email saved.${moved ? ` ${moved} scheduled send(s) moved to the new timing.` : ''}`);
  res.redirect(303, `/admin/emails/${t.id}`);
});

router.post('/:id/test', requirePermission('edit_emails'), loadTemplate, async (req, res) => {
  const to = clean(req.body.to, { max: 254 }).toLowerCase() || req.admin.email;
  if (!isEmail(to)) {
    res.flash('error', 'Enter a valid email address for the test.');
    return res.redirect(303, `/admin/emails/${req.tpl.id}`);
  }
  try {
    const r = await emails.sendTest(req.tpl.id, to);
    audit.log(req, 'email_template.test_sent', 'email_template', req.tpl.id, { to });
    res.flash('success', r.provider === 'log' ? `Test rendered (provider is “log” — nothing was delivered). Configure an email provider under Integrations.` : `Test email sent to ${to}.`);
  } catch (e) {
    res.flash('error', `Test failed: ${e.message}`);
  }
  res.redirect(303, `/admin/emails/${req.tpl.id}`);
});

module.exports = router;
