'use strict';
/** Leads, applications and bookings management. */
const express = require('express');
const db = require('../../db');
const audit = require('../../services/audit');
const emails = require('../../services/emails');
const mailer = require('../../services/mailer');
const leadsSvc = require('../../services/leads');
const appsSvc = require('../../services/applications');
const bookings = require('../../services/bookings');
const qualification = require('../../services/qualification');
const links = require('../../services/links');
const settings = require('../../services/settings');
const { toCsv } = require('../../lib/csv');
const { clean, toInt } = require('../../lib/validate');
const { render: renderEmail } = require('../../services/emailRender');
const { requirePermission } = require('../../middleware/auth');

const router = express.Router();
const PAGE = 50;

function addNote(entityType, entityId, req, body, kind = 'note') {
  db.get()
    .prepare('INSERT INTO notes (entity_type, entity_id, author_id, author_name, kind, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(entityType, entityId, req.admin.id, req.admin.name || req.admin.email, kind, body, db.now());
}
function notes(entityType, id) {
  return db.get().prepare('SELECT * FROM notes WHERE entity_type = ? AND entity_id = ? ORDER BY created_at DESC').all(entityType, id);
}

// ═════════════════════════════ LEADS ═════════════════════════════
function leadQuery(q) {
  const where = [`l.status != 'erased'`];
  const params = [];
  if (q.q) {
    where.push('(l.first_name LIKE ? OR l.email LIKE ? OR l.website LIKE ?)');
    const like = `%${clean(q.q, { max: 100 })}%`;
    params.push(like, like, like);
  }
  if (['active', 'unsubscribed', 'bounced', 'complained'].includes(q.status)) {
    where.push('l.status = ?');
    params.push(q.status);
  }
  if (q.consent === 'yes') where.push('l.marketing_consent = 1');
  if (q.consent === 'no') where.push('l.marketing_consent = 0');
  if (q.download === 'yes') where.push('l.download_count > 0');
  if (q.download === 'no') where.push('l.download_count = 0');
  if (q.source) {
    where.push('l.source = ?');
    params.push(clean(q.source, { max: 100 }));
  }
  if (q.applied === 'yes') where.push('EXISTS (SELECT 1 FROM applications a WHERE a.lead_id = l.id)');
  if (q.sample === 'only') where.push('l.is_sample = 1');
  if (q.sample === 'hide') where.push('l.is_sample = 0');
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.from || '')) {
    where.push('l.created_at >= ?');
    params.push(`${q.from}T00:00:00.000Z`);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.to || '')) {
    where.push('l.created_at <= ?');
    params.push(`${q.to}T23:59:59.999Z`);
  }
  return { sql: where.join(' AND '), params };
}

const LEAD_SELECT = `SELECT l.*,
  (SELECT COUNT(*) FROM email_sends s WHERE s.lead_id = l.id AND s.status = 'sent') AS emails_sent,
  (SELECT COUNT(*) FROM email_sends s WHERE s.lead_id = l.id AND s.opened_at IS NOT NULL) AS emails_opened,
  (SELECT COUNT(*) FROM email_sends s WHERE s.lead_id = l.id AND s.clicked_at IS NOT NULL) AS emails_clicked,
  (SELECT id FROM applications a WHERE a.lead_id = l.id ORDER BY created_at DESC LIMIT 1) AS application_id
  FROM leads l`;

router.get('/leads', (req, res) => {
  const { sql, params } = leadQuery(req.query);
  const page = Math.max(1, toInt(req.query.page, 1));
  const d = db.get();
  const total = d.prepare(`SELECT COUNT(*) n FROM leads l WHERE ${sql}`).get(...params).n;
  const rows = d.prepare(`${LEAD_SELECT} WHERE ${sql} ORDER BY l.created_at DESC LIMIT ? OFFSET ?`).all(...params, PAGE, (page - 1) * PAGE);
  const sources = d.prepare(`SELECT DISTINCT source FROM leads WHERE source IS NOT NULL AND status != 'erased' ORDER BY source`).all().map((r) => r.source);
  res.render('admin/leads', { title: 'Leads', rows, total, page, pages: Math.ceil(total / PAGE) || 1, sources });
});

router.get('/leads/export.csv', requirePermission('export'), (req, res) => {
  const { sql, params } = leadQuery(req.query);
  const rows = db.get().prepare(`${LEAD_SELECT} WHERE ${sql} ORDER BY l.created_at DESC`).all(...params);
  audit.log(req, 'leads.exported', 'lead', null, { count: rows.length, filters: req.query });
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(toCsv(rows, [
    { label: 'Created', key: 'created_at' }, { label: 'First name', key: 'first_name' }, { label: 'Email', key: 'email' }, { label: 'Website/Instagram', key: 'website' },
    { label: 'Source', key: 'source' }, { label: 'UTM source', key: 'utm_source' }, { label: 'UTM medium', key: 'utm_medium' }, { label: 'UTM campaign', key: 'utm_campaign' },
    { label: 'Status', key: 'status' }, { label: 'Marketing consent', value: (r) => (r.marketing_consent ? 'yes' : 'no') }, { label: 'Consent date', value: (r) => r.marketing_consent_at || r.privacy_consent_at },
    { label: 'Sequence', key: 'sequence_status' }, { label: 'Downloads', key: 'download_count' }, { label: 'Emails sent', key: 'emails_sent' }, { label: 'Emails opened', key: 'emails_opened' },
    { label: 'Emails clicked', key: 'emails_clicked' }, { label: 'Applied', value: (r) => (r.application_id ? 'yes' : 'no') }, { label: 'Sample data', value: (r) => (r.is_sample ? 'yes' : '') },
  ]));
});

function loadLead(req, res, next) {
  const lead = db.get().prepare(`${LEAD_SELECT} WHERE l.id = ?`).get(toInt(req.params.id));
  if (!lead) return res.status(404).render('admin/not-found', { title: 'Not found' });
  req.lead = lead;
  return next();
}

router.get('/leads/:id', loadLead, (req, res) => {
  const d = db.get();
  const lead = req.lead;
  res.render('admin/lead', {
    title: lead.first_name,
    lead,
    sends: d.prepare('SELECT * FROM email_sends WHERE lead_id = ? ORDER BY scheduled_for').all(lead.id),
    events: d.prepare('SELECT * FROM email_events WHERE lead_id = ? ORDER BY created_at DESC LIMIT 50').all(lead.id),
    funnelEvents: d.prepare('SELECT event_name, created_at, page FROM tracking_events WHERE lead_id = ? ORDER BY created_at').all(lead.id),
    apps: d.prepare('SELECT id, created_at, qualification_status, pipeline_stage FROM applications WHERE lead_id = ? OR email = ? ORDER BY created_at DESC').all(lead.id, lead.email),
    notes: notes('lead', lead.id),
    downloadUrl: links.downloadUrl(lead),
  });
});

router.post('/leads/:id/notes', requirePermission('manage_records'), loadLead, (req, res) => {
  const body = clean(req.body.body, { max: 4000, multiline: true });
  if (body) {
    addNote('lead', req.lead.id, req, body);
    audit.log(req, 'lead.note_added', 'lead', req.lead.id);
  }
  res.redirect(303, `/admin/leads/${req.lead.id}#notes`);
});

router.post('/leads/:id/sequence', requirePermission('manage_records'), loadLead, (req, res) => {
  const action = req.body.action;
  const d = db.get();
  const map = { pause: 'paused', resume: 'active', stop: 'stopped' };
  if (!map[action]) return res.redirect(303, `/admin/leads/${req.lead.id}`);
  if (action === 'resume' && (!req.lead.marketing_consent || req.lead.status !== 'active')) {
    res.flash('error', 'The sequence can only resume for active leads with marketing consent.');
    return res.redirect(303, `/admin/leads/${req.lead.id}`);
  }
  d.prepare('UPDATE leads SET sequence_status = ?, updated_at = ? WHERE id = ?').run(map[action], db.now(), req.lead.id);
  if (action === 'stop') d.prepare(`UPDATE email_sends SET status = 'canceled', skip_reason = 'Stopped by admin' WHERE lead_id = ? AND status = 'scheduled' AND template_key LIKE 'nurture_%'`).run(req.lead.id);
  audit.log(req, `lead.sequence_${action}`, 'lead', req.lead.id);
  res.flash('success', `Email sequence ${map[action]}.`);
  res.redirect(303, `/admin/leads/${req.lead.id}`);
});

router.post('/leads/:id/unsubscribe', requirePermission('manage_records'), loadLead, (req, res) => {
  emails.unsubscribe(req.lead.id, 'admin');
  audit.log(req, 'lead.unsubscribed', 'lead', req.lead.id);
  res.flash('success', 'Lead unsubscribed from marketing emails.');
  res.redirect(303, `/admin/leads/${req.lead.id}`);
});

router.post('/leads/:id/resend', requirePermission('manage_records'), loadLead, (req, res) => {
  emails.queueTransactional('nurture_1', { to: req.lead.email, lead: req.lead });
  emails.kick();
  audit.log(req, 'lead.framework_resent', 'lead', req.lead.id);
  res.flash('success', 'The framework email has been queued.');
  res.redirect(303, `/admin/leads/${req.lead.id}`);
});

router.get('/leads/:id/export.json', requirePermission('export'), loadLead, (req, res) => {
  audit.log(req, 'lead.subject_export', 'lead', req.lead.id);
  res.set('Content-Disposition', `attachment; filename="data-export-${req.lead.public_id}.json"`);
  res.json(leadsSvc.exportSubject(req.lead.id));
});

router.post('/leads/:id/erase', requirePermission('erase'), loadLead, (req, res) => {
  if (req.body.confirm !== 'ERASE') {
    res.flash('error', 'Type ERASE to confirm permanent erasure.');
    return res.redirect(303, `/admin/leads/${req.lead.id}`);
  }
  leadsSvc.erase(req.lead.id);
  audit.log(req, 'lead.erased', 'lead', req.lead.id);
  res.flash('success', 'Personal data erased. Anonymous counts are kept.');
  res.redirect(303, '/admin/leads');
});

// ═════════════════════════════ APPLICATIONS ═════════════════════════════
function appQuery(q) {
  const where = [`a.full_name != '[erased]'`];
  const params = [];
  if (q.q) {
    where.push('(a.full_name LIKE ? OR a.email LIKE ? OR a.business_name LIKE ? OR a.industry LIKE ?)');
    const like = `%${clean(q.q, { max: 100 })}%`;
    params.push(like, like, like, like);
  }
  if (['pending', 'qualified', 'unqualified'].includes(q.status)) {
    where.push('a.qualification_status = ?');
    params.push(q.status);
  }
  if (appsSvc.STAGES.includes(q.stage)) {
    where.push('a.pipeline_stage = ?');
    params.push(q.stage);
  }
  if (q.followup === 'due') where.push(`a.next_follow_up_at IS NOT NULL AND a.next_follow_up_at <= '${new Date().toISOString()}' AND a.pipeline_stage NOT IN ('won','lost')`);
  if (q.revenue) {
    where.push('a.monthly_revenue = ?');
    params.push(clean(q.revenue, { max: 60 }));
  }
  if (q.sample === 'hide') where.push('a.is_sample = 0');
  return { sql: where.join(' AND '), params };
}

const APP_SELECT = `SELECT a.*, (SELECT status FROM bookings b WHERE b.application_id = a.id ORDER BY b.created_at DESC LIMIT 1) AS booking_status,
  (SELECT start_time FROM bookings b WHERE b.application_id = a.id ORDER BY b.created_at DESC LIMIT 1) AS booking_time FROM applications a`;

router.get('/applications', (req, res) => {
  const { sql, params } = appQuery(req.query);
  const page = Math.max(1, toInt(req.query.page, 1));
  const d = db.get();
  const total = d.prepare(`SELECT COUNT(*) n FROM applications a WHERE ${sql}`).get(...params).n;
  const rows = d.prepare(`${APP_SELECT} WHERE ${sql} ORDER BY a.created_at DESC LIMIT ? OFFSET ?`).all(...params, PAGE, (page - 1) * PAGE);
  const counts = Object.fromEntries(d.prepare(`SELECT qualification_status s, COUNT(*) n FROM applications WHERE full_name != '[erased]' GROUP BY s`).all().map((r) => [r.s, r.n]));
  res.render('admin/applications', { title: 'Applications', rows, total, page, pages: Math.ceil(total / PAGE) || 1, counts, stages: appsSvc.STAGES, revenueOptions: settings.json('application.options').monthly_revenue });
});

router.get('/applications/export.csv', requirePermission('export'), (req, res) => {
  const { sql, params } = appQuery(req.query);
  const rows = db.get().prepare(`${APP_SELECT} WHERE ${sql} ORDER BY a.created_at DESC`).all(...params);
  audit.log(req, 'applications.exported', 'application', null, { count: rows.length });
  const cols = ['created_at', 'full_name', 'email', 'business_name', 'website', 'industry', 'years_operating', 'monthly_revenue', 'primary_offer', 'flagship_price', 'growth_constraint', 'tried_already', 'target_outcome', 'why_now', 'investment_readiness', 'additional_info', 'qualification_status', 'qualification_source', 'pipeline_stage', 'next_follow_up_at', 'deal_value', 'booking_status', 'booking_time', 'utm_source', 'utm_medium', 'utm_campaign'];
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="applications-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(toCsv(rows, [...cols.map((k) => ({ label: k, key: k })), { label: 'sample_data', value: (r) => (r.is_sample ? 'yes' : '') }]));
});

function loadApp(req, res, next) {
  const app = db.get().prepare(`${APP_SELECT} WHERE a.id = ?`).get(toInt(req.params.id));
  if (!app) return res.status(404).render('admin/not-found', { title: 'Not found' });
  req.app_ = app;
  return next();
}

router.get('/applications/:id', loadApp, (req, res) => {
  const app = req.app_;
  const d = db.get();
  let reasons = null;
  try {
    reasons = JSON.parse(app.qualification_reasons || 'null');
  } catch {
    /* ignore */
  }
  res.render('admin/application', {
    title: app.full_name,
    app,
    reasons,
    currentEval: qualification.evaluate(app),
    lead: app.lead_id ? d.prepare('SELECT * FROM leads WHERE id = ?').get(app.lead_id) : null,
    bookingsList: d.prepare('SELECT * FROM bookings WHERE application_id = ? ORDER BY created_at DESC').all(app.id),
    sends: d.prepare('SELECT * FROM email_sends WHERE application_id = ? ORDER BY created_at DESC').all(app.id),
    notes: notes('application', app.id),
    stages: appsSvc.STAGES,
    bookingUrl: links.bookingUrl(app),
    bookingReady: appsSvc.bookingAvailable(),
    questions: require('../../services/contentSchema').QUESTIONS,
  });
});

router.post('/applications/:id/qualification', requirePermission('manage_records'), loadApp, (req, res) => {
  const status = req.body.status;
  const updated = appsSvc.setQualification(req.app_.id, status);
  if (updated) {
    addNote('application', req.app_.id, req, `Qualification changed: ${req.app_.qualification_status} → ${status}`, 'status');
    audit.log(req, 'application.qualification', 'application', req.app_.id, { from: req.app_.qualification_status, to: status });
    if (status === 'qualified' && req.body.send_invite === '1' && appsSvc.bookingAvailable()) {
      emails.queueTransactional('application_received_qualified', { to: updated.email, app: updated });
      emails.kick();
      addNote('application', req.app_.id, req, 'Booking invitation email sent.', 'email');
    }
    res.flash('success', `Marked as ${status}.`);
  }
  res.redirect(303, `/admin/applications/${req.app_.id}`);
});

router.post('/applications/:id/stage', requirePermission('manage_records'), loadApp, (req, res) => {
  const stage = req.body.stage;
  const updated = appsSvc.setStage(req.app_.id, stage, { dealValue: req.body.deal_value });
  if (updated) {
    if (stage !== req.app_.pipeline_stage) addNote('application', req.app_.id, req, `Stage changed: ${appsSvc.STAGE_LABELS[req.app_.pipeline_stage]} → ${appsSvc.STAGE_LABELS[stage]}`, 'status');
    audit.log(req, 'application.stage', 'application', req.app_.id, { from: req.app_.pipeline_stage, to: stage, deal_value: updated.deal_value });
    res.flash('success', 'Pipeline stage updated.');
  }
  res.redirect(303, `/admin/applications/${req.app_.id}`);
});

router.post('/applications/:id/follow-up', requirePermission('manage_records'), loadApp, (req, res) => {
  const v = String(req.body.next_follow_up_at || '');
  const date = /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T09:00:00.000Z` : null;
  db.get().prepare('UPDATE applications SET next_follow_up_at = ?, updated_at = ? WHERE id = ?').run(date, db.now(), req.app_.id);
  const note = clean(req.body.note, { max: 2000, multiline: true });
  addNote('application', req.app_.id, req, `${date ? `Follow-up scheduled for ${v}` : 'Follow-up cleared'}${note ? ` — ${note}` : ''}`, 'follow_up');
  audit.log(req, 'application.follow_up', 'application', req.app_.id, { date });
  res.flash('success', date ? 'Follow-up scheduled.' : 'Follow-up cleared.');
  res.redirect(303, `/admin/applications/${req.app_.id}`);
});

router.post('/applications/:id/notes', requirePermission('manage_records'), loadApp, (req, res) => {
  const body = clean(req.body.body, { max: 4000, multiline: true });
  if (body) {
    addNote('application', req.app_.id, req, body);
    audit.log(req, 'application.note_added', 'application', req.app_.id);
  }
  res.redirect(303, `/admin/applications/${req.app_.id}#notes`);
});

router.post('/applications/:id/contact', requirePermission('contact'), loadApp, async (req, res) => {
  const subject = clean(req.body.subject, { max: 200 });
  const body = clean(req.body.body, { max: 8000, multiline: true });
  if (!subject || !body) {
    res.flash('error', 'Subject and message are required.');
    return res.redirect(303, `/admin/applications/${req.app_.id}#contact`);
  }
  try {
    const rendered = renderEmail({ key: 'direct_message', kind: 'transactional', subject, preheader: '', body, cta_label: '', cta_url: '' }, {}, { internal: false });
    await mailer.send({ to: req.app_.email, subject: rendered.subject, html: rendered.html, text: rendered.text, replyTo: settings.get('sender.reply_to') || undefined });
    const now = db.now();
    db.get().prepare(`UPDATE applications SET last_contacted_at = ?, pipeline_stage = CASE WHEN pipeline_stage IN ('new','reviewing') THEN 'contacted' ELSE pipeline_stage END, updated_at = ? WHERE id = ?`).run(now, now, req.app_.id);
    addNote('application', req.app_.id, req, `Email sent — “${subject}”\n\n${body}`, 'email');
    audit.log(req, 'application.contacted', 'application', req.app_.id, { subject });
    res.flash('success', `Email sent to ${req.app_.email}.`);
  } catch (e) {
    res.flash('error', `Email could not be sent: ${e.message}`);
  }
  res.redirect(303, `/admin/applications/${req.app_.id}`);
});

router.post('/applications/:id/booking', requirePermission('manage_records'), loadApp, (req, res) => {
  try {
    const b = bookings.createManual({ applicationId: req.app_.id, startTime: String(req.body.start_time || '') });
    addNote('application', req.app_.id, req, `Session recorded manually for ${b.start_time}.`, 'status');
    audit.log(req, 'booking.manual_created', 'booking', b.id);
    res.flash('success', 'Session recorded.');
  } catch (e) {
    res.flash('error', e.message);
  }
  res.redirect(303, `/admin/applications/${req.app_.id}`);
});

router.post('/applications/:id/erase', requirePermission('erase'), loadApp, (req, res) => {
  if (req.body.confirm !== 'ERASE') {
    res.flash('error', 'Type ERASE to confirm.');
    return res.redirect(303, `/admin/applications/${req.app_.id}`);
  }
  leadsSvc.eraseApplication(req.app_.id);
  audit.log(req, 'application.erased', 'application', req.app_.id);
  res.flash('success', 'Application personal data erased.');
  res.redirect(303, '/admin/applications');
});

// ═════════════════════════════ BOOKINGS ═════════════════════════════
router.get('/bookings', (req, res) => {
  const status = ['scheduled', 'completed', 'canceled', 'no_show', 'rescheduled'].includes(req.query.status) ? req.query.status : null;
  const when = req.query.when === 'past' ? 'past' : req.query.when === 'all' ? 'all' : 'upcoming';
  const where = ['1=1'];
  const params = [];
  if (status) {
    where.push('b.status = ?');
    params.push(status);
  }
  if (when === 'upcoming') {
    where.push('(b.start_time IS NULL OR b.start_time >= ?)');
    params.push(new Date(Date.now() - 3 * 3600_000).toISOString());
  } else if (when === 'past') {
    where.push('b.start_time < ?');
    params.push(new Date().toISOString());
  }
  const rows = db
    .get()
    .prepare(`SELECT b.*, a.full_name, a.business_name, a.id AS app_id, a.pipeline_stage FROM bookings b LEFT JOIN applications a ON a.id = b.application_id WHERE ${where.join(' AND ')} ORDER BY b.start_time ${when === 'past' ? 'DESC' : 'ASC'} LIMIT 200`)
    .all(...params);
  res.render('admin/bookings', { title: 'Bookings', rows, status, when, cfg: bookings.providerConfig() });
});

router.post('/bookings/:id/status', requirePermission('manage_records'), (req, res) => {
  const b = bookings.setStatus(toInt(req.params.id), req.body.status);
  if (b) {
    audit.log(req, 'booking.status', 'booking', b.id, { status: b.status });
    res.flash('success', `Booking marked ${b.status.replace('_', ' ')}.`);
  }
  res.redirect(303, req.body.back && /^\/admin\//.test(req.body.back) ? req.body.back : '/admin/bookings');
});

module.exports = router;
