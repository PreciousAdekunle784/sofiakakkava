#!/usr/bin/env node
'use strict';
/**
 * Inserts clearly-labelled SAMPLE data so the dashboard can be previewed before launch.
 * Every record has is_sample = 1, uses @example.com addresses and "(Sample)" names,
 * is excluded from metrics by default, and can be removed in Admin → Overview → "Delete sample data"
 * or with: npm run seed:sample -- --remove
 *
 * No email is ever sent for sample records.
 */
const db = require('../src/db');
const { publicId, randomToken } = require('../src/lib/crypto');
const qualification = require('../src/services/qualification');
const settings = require('../src/services/settings');

const d = db.get();
db.migrate(d);
require('../src/services/seed').seedDefaults();

function remove() {
  d.transaction(() => {
    d.prepare('DELETE FROM tracking_events WHERE is_sample = 1').run();
    d.prepare('DELETE FROM email_sends WHERE is_sample = 1').run();
    d.prepare('DELETE FROM bookings WHERE is_sample = 1').run();
    d.prepare(`DELETE FROM notes WHERE (entity_type = 'application' AND entity_id IN (SELECT id FROM applications WHERE is_sample = 1)) OR (entity_type = 'lead' AND entity_id IN (SELECT id FROM leads WHERE is_sample = 1))`).run();
    d.prepare('DELETE FROM applications WHERE is_sample = 1').run();
    d.prepare('DELETE FROM leads WHERE is_sample = 1').run();
  })();
}

if (process.argv.includes('--remove')) {
  remove();
  console.log('Sample data removed.');
  db.close();
  process.exit(0);
}

// Deterministic pseudo-random so repeated runs look the same.
let seed = 42;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const iso = (daysAgo, hour = 9 + Math.floor(rnd() * 10)) => {
  const t = new Date(Date.now() - daysAgo * 86400_000);
  t.setUTCHours(hour, Math.floor(rnd() * 60), 0, 0);
  return t.toISOString();
};
const plusHours = (s, h) => new Date(new Date(s).getTime() + h * 3600_000).toISOString();

const NAMES = ['Alex', 'Jordan', 'Sam', 'Taylor', 'Morgan', 'Robin', 'Charlie', 'Jamie', 'Avery', 'Quinn', 'Riley', 'Casey', 'Drew', 'Elliot', 'Harper', 'Kai', 'Noa', 'Sasha', 'Rowan', 'Emery'];
const SOURCES = [
  { source: 'instagram', utm_source: 'instagram', utm_medium: 'social', utm_campaign: 'framework-launch' },
  { source: 'instagram', utm_source: 'instagram', utm_medium: 'bio', utm_campaign: null },
  { source: 'facebook', utm_source: 'facebook', utm_medium: 'paid', utm_campaign: 'ecosystem-q4' },
  { source: 'linkedin', utm_source: 'linkedin', utm_medium: 'social', utm_campaign: 'framework-launch' },
  { source: 'direct', utm_source: null, utm_medium: null, utm_campaign: null },
  { source: 'podcast', utm_source: 'podcast', utm_medium: 'referral', utm_campaign: 'guest-episode' },
];
const opts = settings.json('application.options');
const templates = Object.fromEntries(d.prepare('SELECT id, key, subject, delay_hours FROM email_templates').all().map((t) => [t.key, t]));

remove();
const counts = { leads: 0, applications: 0, bookings: 0, events: 0 };

const insEvent = d.prepare(`INSERT INTO tracking_events (event_name, session_id, page, lead_id, application_id, utm_source, utm_medium, utm_campaign, is_sample, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`);
const event = (name, sid, page, at, src, leadId = null, appId = null) => {
  insEvent.run(name, sid, page, leadId, appId, src.utm_source, src.utm_medium, src.utm_campaign, at);
  counts.events++;
};

d.transaction(() => {
  // Anonymous visitors who did not convert
  for (let i = 0; i < 420; i++) {
    const day = Math.floor(rnd() * 60);
    const src = pick(SOURCES);
    const sid = `sample_${randomToken(6)}`;
    const at = iso(day);
    event('landing_view', sid, '/', at, src);
    if (rnd() < 0.28) event('lead_form_start', sid, '/', plusHours(at, 0.02), src);
  }

  for (let i = 0; i < 64; i++) {
    const day = Math.floor(rnd() * 60);
    const src = pick(SOURCES);
    const sid = `sample_${randomToken(6)}`;
    const created = iso(day);
    const name = NAMES[i % NAMES.length];
    const consent = rnd() < 0.78 ? 1 : 0;
    const downloaded = rnd() < 0.83;
    const unsub = consent && rnd() < 0.06;
    const lead = d
      .prepare(`INSERT INTO leads (public_id, first_name, email, website, source, utm_source, utm_medium, utm_campaign, landing_path, privacy_consent_at, marketing_consent, marketing_consent_at, consent_text,
        status, sequence_status, enrolled_at, download_count, first_downloaded_at, last_downloaded_at, unsubscribed_at, is_sample, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, '/', ?, ?, ?, 'Sample record — no consent text', ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`)
      .run(
        publicId('ld_'), `${name} (Sample)`, `sample.${name.toLowerCase()}.${i}@example.com`, rnd() < 0.6 ? `@sample_${name.toLowerCase()}` : null,
        src.source, src.utm_source, src.utm_medium, src.utm_campaign, created, consent, consent ? created : null,
        unsub ? 'unsubscribed' : 'active', !consent ? 'not_enrolled' : unsub ? 'stopped' : day > 12 ? 'completed' : 'active', consent ? created : null,
        downloaded ? 1 + Math.floor(rnd() * 2) : 0, downloaded ? plusHours(created, 0.05) : null, downloaded ? plusHours(created, 0.05) : null, unsub ? plusHours(created, 70) : null, created, created,
      );
    const leadId = lead.lastInsertRowid;
    counts.leads++;
    event('landing_view', sid, '/', plusHours(created, -0.05), src, leadId);
    event('lead_form_start', sid, '/', plusHours(created, -0.02), src, leadId);
    event('lead_submit', sid, '/', created, src, leadId);
    if (downloaded) event('lead_magnet_download', sid, '/thank-you', plusHours(created, 0.05), src, leadId);

    // Email sends
    for (const key of ['nurture_1', 'nurture_2', 'nurture_3', 'nurture_4', 'nurture_5', 'nurture_6', 'nurture_7']) {
      const t = templates[key];
      if (!t || (key !== 'nurture_1' && !consent)) continue;
      const when = plusHours(created, t.delay_hours);
      const due = new Date(when) < new Date();
      const cut = unsub && t.delay_hours > 70;
      const status = cut ? 'canceled' : due ? 'sent' : 'scheduled';
      const opened = status === 'sent' && rnd() < 0.55;
      const clicked = opened && rnd() < 0.3;
      d.prepare(`INSERT INTO email_sends (template_id, template_key, lead_id, to_email, subject, scheduled_for, status, skip_reason, provider, tracking_token, sent_at, opened_at, open_count, clicked_at, click_count, is_sample, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'sample', ?, ?, ?, ?, ?, ?, 1, ?, ?)`).run(
        t.id, key, leadId, `sample.${name.toLowerCase()}.${i}@example.com`, t.subject, when, status, cut ? 'Unsubscribed' : null, `sample_${randomToken(12)}`,
        status === 'sent' ? when : null, opened ? plusHours(when, 2) : null, opened ? 1 : 0, clicked ? plusHours(when, 2.2) : null, clicked ? 1 : 0, created, when,
      );
    }

    // ~1 in 4 leads apply
    if (rnd() < 0.27) {
      const appAt = plusHours(created, 24 + rnd() * 24 * 9);
      if (new Date(appAt) > new Date()) continue;
      event('application_page_view', sid, '/apply', plusHours(appAt, -0.3), src, leadId);
      event('application_start', sid, '/apply/application', plusHours(appAt, -0.2), src, leadId);
      const values = {
        monthly_revenue: pick(opts.monthly_revenue.slice(1)),
        years_operating: pick(opts.years_operating.slice(1)),
        investment_readiness: rnd() < 0.75 ? opts.investment_readiness[0] : pick(opts.investment_readiness),
      };
      const q = qualification.evaluate(values);
      const stage = q.status === 'qualified' ? pick(['call_booked', 'call_booked', 'call_completed', 'proposal_sent', 'won', 'reviewing']) : pick(['new', 'reviewing']);
      const app = d
        .prepare(`INSERT INTO applications (public_id, lead_id, full_name, email, business_name, website, industry, years_operating, monthly_revenue, primary_offer, flagship_price, growth_constraint, tried_already,
          target_outcome, why_now, investment_readiness, additional_info, qualification_status, qualification_source, qualification_reasons, pipeline_stage, deal_value, converted_at, next_follow_up_at,
          utm_source, utm_medium, utm_campaign, consent_at, is_sample, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'rules', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`)
        .run(
          publicId('ap_'), leadId, `${name} Example (Sample)`, `sample.${name.toLowerCase()}.${i}@example.com`, `Sample Advisory ${i}`, `@sample_${name.toLowerCase()}`,
          pick(['Executive coaching', 'Leadership consulting', 'Business coaching', 'HR consulting', 'Wellbeing for founders']), values.years_operating, values.monthly_revenue,
          'SAMPLE ANSWER — 1:1 advisory programme for senior leaders, delivered over six months.', pick(['€4,500', '€6,000', '€8,000', '€12,000']),
          'SAMPLE ANSWER — Revenue depends on my personal time; referrals are inconsistent.', 'SAMPLE ANSWER — More content, a group programme, a VA.',
          'SAMPLE ANSWER — A premium flagship offer and a predictable flow of aligned clients.', 'SAMPLE ANSWER — I am at capacity and growth has plateaued.',
          values.investment_readiness, null, q.status, JSON.stringify(q.reasons), stage, stage === 'won' ? pick([12000, 15000, 18000]) : null, stage === 'won' ? plusHours(appAt, 24 * 9) : null,
          stage === 'reviewing' || stage === 'proposal_sent' ? plusHours(new Date().toISOString(), 24 * Math.floor(rnd() * 4 - 1)) : null,
          src.utm_source, src.utm_medium, src.utm_campaign, appAt, appAt, appAt,
        );
      const appId = app.lastInsertRowid;
      counts.applications++;
      event('application_submit', sid, '/apply/application', appAt, src, leadId, appId);
      if (q.status === 'qualified') {
        event('qualified_application', sid, '/apply/application', appAt, src, leadId, appId);
        if (['call_booked', 'call_completed', 'proposal_sent', 'won'].includes(stage)) {
          event('booking_click', sid, '/apply/book', plusHours(appAt, 0.05), src, leadId, appId);
          const start = stage === 'call_booked' ? iso(-(1 + Math.floor(rnd() * 6)), 9 + Math.floor(rnd() * 7)) : plusHours(appAt, 24 * 3);
          d.prepare(`INSERT INTO bookings (application_id, lead_id, provider, invitee_name, invitee_email, start_time, end_time, status, verified, confirmation_sent_at, completed_at, is_sample, created_at, updated_at)
            VALUES (?, ?, 'calendly', ?, ?, ?, ?, ?, 1, ?, ?, 1, ?, ?)`).run(
            appId, leadId, `${name} Example (Sample)`, `sample.${name.toLowerCase()}.${i}@example.com`, start, plusHours(start, 0.75),
            stage === 'call_booked' ? 'scheduled' : 'completed', plusHours(appAt, 0.1), stage === 'call_booked' ? null : plusHours(start, 0.75), plusHours(appAt, 0.1), plusHours(appAt, 0.1),
          );
          counts.bookings++;
          event('booking_complete', sid, '/apply/book', plusHours(appAt, 0.1), src, leadId, appId);
          if (stage !== 'call_booked') event('call_completed', null, null, plusHours(start, 0.75), src, leadId, appId);
          if (stage === 'won') event('sale', null, null, plusHours(appAt, 24 * 9), src, leadId, appId);
        }
      }
    }
  }
})();

console.log(`Sample data created: ${counts.leads} leads, ${counts.applications} applications, ${counts.bookings} bookings, ${counts.events} funnel events.`);
console.log('Tick “Include sample data” in the dashboard to see it. Remove it with: npm run seed:sample -- --remove');
db.close();
