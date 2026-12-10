'use strict';
const db = require('../db');
const config = require('../config');
const settings = require('./settings');
const emails = require('./emails');
const tracking = require('./tracking');
const qualification = require('./qualification');
const { publicId, hashIp } = require('../lib/crypto');

const STAGES = ['new', 'reviewing', 'contacted', 'call_booked', 'call_completed', 'proposal_sent', 'won', 'lost'];
const STAGE_LABELS = { new: 'New', reviewing: 'Reviewing', contacted: 'Contacted', call_booked: 'Call booked', call_completed: 'Call completed', proposal_sent: 'Proposal sent', won: 'Client (won)', lost: 'Closed (lost)' };

/** Field definitions for the application form (validation lives here, wording is editable content). */
function formSchema() {
  const opts = settings.json('application.options');
  return {
    full_name: { required: true, max: 120, label: 'Full name' },
    email: { required: true, type: 'email', max: 254, label: 'Email address' },
    business_name: { required: true, max: 160, label: 'Business name' },
    website: { required: false, type: 'web', max: 200, label: 'Website or Instagram' },
    industry: { required: true, max: 160, label: 'Industry' },
    years_operating: { required: true, options: opts.years_operating, label: 'Time operating', message: 'Please choose how long you have been operating.' },
    monthly_revenue: { required: true, options: opts.monthly_revenue, label: 'Monthly revenue', message: 'Please choose your average monthly revenue.' },
    primary_offer: { required: true, max: 1500, multiline: true, min: 10, label: 'Primary offer' },
    flagship_price: { required: true, max: 160, label: 'Flagship price' },
    growth_constraint: { required: true, max: 3000, multiline: true, min: 15, label: 'Growth constraint' },
    tried_already: { required: true, max: 3000, multiline: true, min: 5, label: 'What you have tried' },
    target_outcome: { required: true, max: 3000, multiline: true, min: 10, label: 'Target outcome' },
    why_now: { required: true, max: 3000, multiline: true, min: 5, label: 'Why now' },
    investment_readiness: { required: true, options: opts.investment_readiness, label: 'Investment readiness', message: 'Please choose an option.' },
    additional_info: { required: false, max: 3000, multiline: true, label: 'Anything else' },
  };
}

function create(values, req, refLeadPublicId) {
  const d = db.get();
  const now = db.now();
  let lead = refLeadPublicId ? d.prepare('SELECT * FROM leads WHERE public_id = ?').get(refLeadPublicId) : null;
  if (!lead || lead.email.toLowerCase() !== values.email.toLowerCase()) lead = d.prepare('SELECT * FROM leads WHERE email = ?').get(values.email) || null;
  const evaluation = qualification.evaluate(values);
  const ids = tracking.trackingIdsFromReq(req);
  const pick = (k) => String(req.body[k] || '').slice(0, 100) || null;

  const r = d
    .prepare(`INSERT INTO applications (public_id, lead_id, full_name, email, business_name, website, industry, years_operating, monthly_revenue, primary_offer, flagship_price,
              growth_constraint, tried_already, target_outcome, why_now, investment_readiness, additional_info, qualification_status, qualification_source, qualification_reasons,
              pipeline_stage, utm_source, utm_medium, utm_campaign, consent_at, tracking_ids, ip_hash, created_at, updated_at)
              VALUES (@public_id, @lead_id, @full_name, @email, @business_name, @website, @industry, @years_operating, @monthly_revenue, @primary_offer, @flagship_price,
              @growth_constraint, @tried_already, @target_outcome, @why_now, @investment_readiness, @additional_info, @status, 'rules', @reasons,
              'new', @utm_source, @utm_medium, @utm_campaign, @now, @tracking_ids, @ip, @now, @now)`)
    .run({
      ...values, website: values.website || null, additional_info: values.additional_info || null,
      public_id: publicId('ap_'), lead_id: lead ? lead.id : null, status: evaluation.status, reasons: JSON.stringify({ summary: evaluation.summary, items: evaluation.reasons }),
      utm_source: pick('utm_source') || (lead && lead.utm_source) || null, utm_medium: pick('utm_medium') || (lead && lead.utm_medium) || null, utm_campaign: pick('utm_campaign') || (lead && lead.utm_campaign) || null,
      now, tracking_ids: tracking.stripVolatile(ids), ip: hashIp(req.ip),
    });
  const app = d.prepare('SELECT * FROM applications WHERE id = ?').get(r.lastInsertRowid);

  // Stop nurture emails once someone has applied — they've taken the step the sequence leads to.
  if (lead && settings.bool('email.stop_on_application')) {
    d.prepare(`UPDATE leads SET sequence_status = 'completed', updated_at = ? WHERE id = ? AND sequence_status IN ('active','paused')`).run(now, lead.id);
    d.prepare(`UPDATE email_sends SET status = 'canceled', skip_reason = 'Lead applied', updated_at = ? WHERE lead_id = ? AND status = 'scheduled' AND template_key LIKE 'nurture_%'`).run(now, lead.id);
  }

  tracking.record('application_submit', { application_id: app.id, lead_id: lead ? lead.id : null, dedupe_key: `application_submit:${app.id}`, page: '/apply/application', session_id: req.body.sid, utm_source: app.utm_source, utm_medium: app.utm_medium, utm_campaign: app.utm_campaign });
  tracking.serverConversion('application_submit', `app_${app.public_id}`, { email: app.email, firstName: app.full_name.split(' ')[0], ids, sourceUrl: `${config.baseUrl}/apply/application` });
  if (app.qualification_status === 'qualified') onQualified(app, ids);

  const bookingReady = bookingAvailable();
  emails.queueTransactional(app.qualification_status === 'qualified' && bookingReady ? 'application_received_qualified' : 'application_received_review', { to: app.email, app, lead });
  const notify = settings.get('sender.notify_email');
  if (notify) emails.queueTransactional('internal_new_application', { to: notify, app });
  emails.kick();
  return app;
}

function bookingAvailable() {
  const p = settings.get('booking.provider');
  return (p === 'calendly' && !!settings.get('booking.calendly_url')) || (p === 'external' && !!settings.get('booking.external_url'));
}

/** Records the qualified conversion exactly once per application. */
function onQualified(app, ids) {
  const first = tracking.record('qualified_application', { application_id: app.id, lead_id: app.lead_id, dedupe_key: `qualified:${app.id}`, is_sample: app.is_sample });
  if (first && !app.is_sample) tracking.serverConversion('qualified_application', `qualified_${app.public_id}`, { email: app.email, firstName: app.full_name.split(' ')[0], ids: ids || tracking.parseIds(app.tracking_ids) });
}

function setQualification(appId, status) {
  const d = db.get();
  const app = d.prepare('SELECT * FROM applications WHERE id = ?').get(appId);
  if (!app || !['pending', 'qualified', 'unqualified'].includes(status)) return null;
  d.prepare(`UPDATE applications SET qualification_status = ?, qualification_source = 'manual', pipeline_stage = CASE WHEN pipeline_stage = 'new' THEN 'reviewing' ELSE pipeline_stage END, updated_at = ? WHERE id = ?`).run(status, db.now(), appId);
  if (status === 'qualified') onQualified(app);
  return d.prepare('SELECT * FROM applications WHERE id = ?').get(appId);
}

function setStage(appId, stage, { dealValue } = {}) {
  const d = db.get();
  const app = d.prepare('SELECT * FROM applications WHERE id = ?').get(appId);
  if (!app || !STAGES.includes(stage)) return null;
  const now = db.now();
  const value = dealValue !== undefined && dealValue !== '' && Number.isFinite(Number(dealValue)) ? Number(dealValue) : app.deal_value;
  d.prepare('UPDATE applications SET pipeline_stage = ?, deal_value = ?, converted_at = CASE WHEN ? = \'won\' THEN COALESCE(converted_at, ?) ELSE converted_at END, updated_at = ? WHERE id = ?').run(stage, value, stage, now, now, appId);
  if (stage === 'call_completed') tracking.record('call_completed', { application_id: app.id, dedupe_key: `call_completed:${app.id}`, is_sample: app.is_sample });
  if (stage === 'won') {
    const first = tracking.record('sale', { application_id: app.id, lead_id: app.lead_id, dedupe_key: `sale:${app.id}`, value, is_sample: app.is_sample });
    if (first && !app.is_sample) tracking.serverConversion('sale', `sale_${app.public_id}`, { email: app.email, firstName: app.full_name.split(' ')[0], ids: tracking.parseIds(app.tracking_ids), value: value || undefined });
  }
  return d.prepare('SELECT * FROM applications WHERE id = ?').get(appId);
}

function byPublicId(pid) {
  return pid ? db.get().prepare('SELECT * FROM applications WHERE public_id = ?').get(pid) : null;
}

module.exports = { STAGES, STAGE_LABELS, formSchema, create, setQualification, setStage, byPublicId, bookingAvailable, onQualified };
