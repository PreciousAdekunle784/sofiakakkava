'use strict';
const db = require('../db');
const settings = require('./settings');
const emails = require('./emails');
const tracking = require('./tracking');
const contactSync = require('./contactSync');
const { publicId, hashIp } = require('../lib/crypto');
const { clean } = require('../lib/validate');

function deriveSource(utm, referrer) {
  if (utm.utm_source) return utm.utm_source.toLowerCase();
  if (referrer) {
    try {
      const host = new URL(referrer).hostname.replace(/^www\./, '');
      if (/instagram\.com$/.test(host)) return 'instagram';
      if (/(facebook|fb)\.com$/.test(host)) return 'facebook';
      if (/linkedin\.com$/.test(host)) return 'linkedin';
      if (/google\./.test(host)) return 'google';
      return host;
    } catch {
      /* ignore */
    }
  }
  return 'direct';
}

function utmFromBody(body) {
  const pick = (k) => clean(body[k], { max: 100 });
  return { utm_source: pick('utm_source'), utm_medium: pick('utm_medium'), utm_campaign: pick('utm_campaign'), utm_content: pick('utm_content'), utm_term: pick('utm_term') };
}

function consentTexts(marketing) {
  const mode = settings.get('privacy.consent_mode');
  if (mode === 'combined') return settings.get('privacy.combined_consent_text');
  return [settings.get('privacy.privacy_consent_text'), marketing ? settings.get('privacy.marketing_consent_text') : null].filter(Boolean).join(' | ');
}

/**
 * Creates a lead (or updates an existing one for the same email) and triggers:
 * delivery + nurture scheduling, ESP sync, funnel event, server-side conversion.
 * @returns {{lead, isNew:boolean}}
 */
function captureLead(values, req) {
  const d = db.get();
  const now = db.now();
  const utm = utmFromBody(req.body);
  const referrer = clean(req.body.referrer, { max: 300 });
  const landingPath = clean(req.body.landing_path, { max: 200 }) || '/';
  const marketing = values.marketing_consent ? 1 : 0;
  const ids = tracking.trackingIdsFromReq(req);
  let lead = d.prepare('SELECT * FROM leads WHERE email = ?').get(values.email);
  let isNew = false;

  if (!lead) {
    isNew = true;
    const r = d
      .prepare(`INSERT INTO leads (public_id, first_name, email, website, source, utm_source, utm_medium, utm_campaign, utm_content, utm_term, referrer, landing_path,
                privacy_consent_at, marketing_consent, marketing_consent_at, consent_text, consent_ip_hash, status, sequence_status, enrolled_at, tracking_ids, created_at, updated_at)
                VALUES (@public_id, @first_name, @email, @website, @source, @utm_source, @utm_medium, @utm_campaign, @utm_content, @utm_term, @referrer, @landing_path,
                @now, @marketing, @marketing_at, @consent_text, @ip, 'active', 'active', @now, @tracking_ids, @now, @now)`)
      .run({
        public_id: publicId('ld_'), first_name: values.first_name, email: values.email, website: values.website || null,
        source: deriveSource(utm, referrer), ...utm, referrer: referrer || null, landing_path: landingPath,
        now, marketing, marketing_at: marketing ? now : null, consent_text: consentTexts(marketing), ip: hashIp(req.ip), tracking_ids: tracking.stripVolatile(ids),
      });
    lead = d.prepare('SELECT * FROM leads WHERE id = ?').get(r.lastInsertRowid);
    emails.enrollLead(lead);
    tracking.record('lead_submit', { lead_id: lead.id, dedupe_key: `lead_submit:${lead.id}`, page: landingPath, session_id: req.body.sid, ...utm, referrer });
    tracking.serverConversion('lead_submit', `lead_${lead.public_id}`, { email: lead.email, firstName: lead.first_name, ids, sourceUrl: `${require('../config').baseUrl}${landingPath}` });
    setImmediate(() => contactSync.syncLead(lead.id));
  } else {
    // Returning lead: refresh details, honour newly given consent, re-send the framework (throttled).
    const gaveConsentNow = marketing && !lead.marketing_consent;
    const reactivate = lead.status === 'unsubscribed' && marketing;
    d.prepare(`UPDATE leads SET first_name = ?, website = COALESCE(?, website), submission_count = submission_count + 1,
               marketing_consent = CASE WHEN ? THEN 1 ELSE marketing_consent END,
               marketing_consent_at = CASE WHEN ? THEN ? ELSE marketing_consent_at END,
               consent_text = CASE WHEN ? THEN ? ELSE consent_text END,
               status = CASE WHEN ? THEN 'active' ELSE status END,
               sequence_status = CASE WHEN ? THEN 'active' ELSE sequence_status END,
               updated_at = ? WHERE id = ?`)
      .run(values.first_name, values.website || null, marketing, gaveConsentNow ? 1 : 0, now, gaveConsentNow ? 1 : 0, consentTexts(marketing), reactivate ? 1 : 0, gaveConsentNow || reactivate ? 1 : 0, now, lead.id);
    lead = d.prepare('SELECT * FROM leads WHERE id = ?').get(lead.id);
    if (gaveConsentNow || reactivate) {
      // Enrol into the nurture emails not yet received, timed from now.
      d.prepare('UPDATE leads SET enrolled_at = ? WHERE id = ?').run(now, lead.id);
      emails.enrollLead({ ...lead, enrolled_at: now });
    }
    const recent = d.prepare(`SELECT 1 FROM email_sends WHERE lead_id = ? AND template_key = 'nurture_1' AND created_at > ?`).get(lead.id, new Date(Date.now() - 10 * 60_000).toISOString());
    if (!recent) emails.queueTransactional('nurture_1', { to: lead.email, lead });
  }
  emails.kick();
  return { lead, isNew };
}

function recordDownload(lead, req) {
  const d = db.get();
  const now = db.now();
  d.prepare('UPDATE leads SET download_count = download_count + 1, first_downloaded_at = COALESCE(first_downloaded_at, ?), last_downloaded_at = ?, updated_at = ? WHERE id = ?').run(now, now, now, lead.id);
  // Count the first download per lead as the conversion; every download is still reflected in download_count.
  tracking.record('lead_magnet_download', { lead_id: lead.id, dedupe_key: `download:${lead.id}`, page: '/download', label: req.query.src ? clean(req.query.src, { max: 30 }) : null, is_sample: lead.is_sample });
}

/** GDPR erasure: removes personal data but keeps anonymous aggregate counts. */
function erase(leadId) {
  const d = db.get();
  const now = db.now();
  d.transaction(() => {
    const lead = d.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
    if (!lead) return;
    d.prepare(`UPDATE leads SET first_name = '[erased]', email = ?, website = NULL, referrer = NULL, consent_ip_hash = NULL, tracking_ids = NULL, consent_text = NULL,
               status = 'erased', sequence_status = 'stopped', marketing_consent = 0, updated_at = ? WHERE id = ?`).run(`erased-${lead.public_id}@erased.invalid`, now, leadId);
    d.prepare(`UPDATE email_sends SET to_email = '[erased]', status = CASE WHEN status = 'scheduled' THEN 'canceled' ELSE status END WHERE lead_id = ?`).run(leadId);
    d.prepare(`DELETE FROM notes WHERE entity_type = 'lead' AND entity_id = ?`).run(leadId);
    const apps = d.prepare('SELECT id FROM applications WHERE lead_id = ? OR email = ?').all(leadId, lead.email);
    for (const a of apps) eraseApplication(a.id, true);
  })();
}

function eraseApplication(appId, nested = false) {
  const d = db.get();
  const run = () => {
    const app = d.prepare('SELECT * FROM applications WHERE id = ?').get(appId);
    if (!app) return;
    const blank = '[erased]';
    d.prepare(`UPDATE applications SET full_name = ?, email = ?, business_name = ?, website = NULL, industry = ?, primary_offer = ?, flagship_price = ?, growth_constraint = ?,
               tried_already = ?, target_outcome = ?, why_now = ?, additional_info = NULL, ip_hash = NULL, tracking_ids = NULL, updated_at = ? WHERE id = ?`)
      .run(blank, `erased-${app.public_id}@erased.invalid`, blank, blank, blank, blank, blank, blank, blank, blank, db.now(), appId);
    d.prepare(`UPDATE bookings SET invitee_name = '[erased]', invitee_email = NULL WHERE application_id = ?`).run(appId);
    d.prepare(`DELETE FROM notes WHERE entity_type = 'application' AND entity_id = ?`).run(appId);
  };
  if (nested) run();
  else d.transaction(run)();
}

/** Full export of everything held about a person (GDPR access request). */
function exportSubject(leadId) {
  const d = db.get();
  const lead = d.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
  if (!lead) return null;
  return {
    exported_at: db.now(),
    lead,
    email_sends: d.prepare('SELECT template_key, subject, status, scheduled_for, sent_at, opened_at, clicked_at FROM email_sends WHERE lead_id = ?').all(leadId),
    email_events: d.prepare('SELECT type, url, created_at FROM email_events WHERE lead_id = ?').all(leadId),
    applications: d.prepare('SELECT * FROM applications WHERE lead_id = ? OR email = ?').all(leadId, lead.email),
    bookings: d.prepare('SELECT * FROM bookings WHERE lead_id = ? OR invitee_email = ?').all(leadId, lead.email),
  };
}

module.exports = { captureLead, recordDownload, erase, eraseApplication, exportSubject, deriveSource, utmFromBody };
