'use strict';
const db = require('../db');

const FUNNEL = [
  { key: 'landing_view', label: 'Landing page views' },
  { key: 'lead_form_start', label: 'Lead form starts' },
  { key: 'lead_submit', label: 'Leads captured' },
  { key: 'lead_magnet_download', label: 'Framework downloads' },
  { key: 'application_page_view', label: 'Application page visits' },
  { key: 'application_start', label: 'Application form starts' },
  { key: 'application_submit', label: 'Applications submitted' },
  { key: 'qualified_application', label: 'Qualified applications' },
  { key: 'booking_click', label: 'Booking interactions' },
  { key: 'booking_complete', label: 'Calls booked' },
  { key: 'call_completed', label: 'Calls completed' },
  { key: 'sale', label: 'Clients converted' },
];

function range(query) {
  const days = [7, 30, 90, 365].includes(Number(query.days)) ? Number(query.days) : query.days === 'all' ? null : 30;
  const to = new Date();
  const from = days ? new Date(to.getTime() - days * 86400_000) : new Date('2000-01-01T00:00:00Z');
  return { days, from: from.toISOString(), to: to.toISOString(), includeSample: query.sample === '1' };
}

function sampleClause(r, col = 'is_sample') {
  return r.includeSample ? '' : ` AND ${col} = 0`;
}

function overview(r) {
  const d = db.get();
  const s = sampleClause(r);
  const one = (sql, ...a) => d.prepare(sql).get(...a).n || 0;
  return {
    totalLeads: one(`SELECT COUNT(*) n FROM leads WHERE status != 'erased'${s}`),
    newLeads: one(`SELECT COUNT(*) n FROM leads WHERE created_at >= ?${s}`, r.from),
    downloads: one(`SELECT COUNT(*) n FROM leads WHERE first_downloaded_at >= ?${s}`, r.from),
    totalDownloads: one(`SELECT COALESCE(SUM(download_count),0) n FROM leads WHERE 1=1${s}`),
    marketingConsent: one(`SELECT COUNT(*) n FROM leads WHERE marketing_consent = 1 AND status = 'active'${s}`),
    applications: one(`SELECT COUNT(*) n FROM applications WHERE created_at >= ?${s}`, r.from),
    totalApplications: one(`SELECT COUNT(*) n FROM applications WHERE 1=1${s}`),
    qualified: one(`SELECT COUNT(*) n FROM applications WHERE qualification_status = 'qualified' AND created_at >= ?${s}`, r.from),
    unqualified: one(`SELECT COUNT(*) n FROM applications WHERE qualification_status = 'unqualified' AND created_at >= ?${s}`, r.from),
    pending: one(`SELECT COUNT(*) n FROM applications WHERE qualification_status = 'pending' AND created_at >= ?${s}`, r.from),
    booked: one(`SELECT COUNT(*) n FROM bookings WHERE status IN ('scheduled','completed','no_show') AND created_at >= ?${s}`, r.from),
    upcoming: one(`SELECT COUNT(*) n FROM bookings WHERE status = 'scheduled' AND (start_time IS NULL OR start_time >= ?)${s}`, new Date().toISOString()),
    completed: one(`SELECT COUNT(*) n FROM bookings WHERE status = 'completed' AND COALESCE(completed_at, created_at) >= ?${s}`, r.from),
    converted: one(`SELECT COUNT(*) n FROM applications WHERE pipeline_stage = 'won' AND converted_at >= ?${s}`, r.from),
    revenue: one(`SELECT COALESCE(SUM(deal_value),0) n FROM applications WHERE pipeline_stage = 'won' AND converted_at >= ?${s}`, r.from),
    followUpsDue: one(`SELECT COUNT(*) n FROM applications WHERE next_follow_up_at IS NOT NULL AND next_follow_up_at <= ? AND pipeline_stage NOT IN ('won','lost')${s}`, new Date().toISOString()),
  };
}

function funnel(r) {
  const d = db.get();
  const s = sampleClause(r);
  const counts = Object.fromEntries(d.prepare(`SELECT event_name, COUNT(*) n FROM tracking_events WHERE created_at >= ? AND created_at <= ?${s} GROUP BY event_name`).all(r.from, r.to).map((x) => [x.event_name, x.n]));
  let prev = null;
  const top = counts[FUNNEL[0].key] || 0;
  return FUNNEL.map((stage) => {
    const n = counts[stage.key] || 0;
    const row = { ...stage, count: n, fromPrev: prev === null ? null : prev ? n / prev : null, fromTop: top ? n / top : null };
    prev = n;
    return row;
  });
}

function keyRates(o, f) {
  const get = (k) => (f.find((x) => x.key === k) || {}).count || 0;
  const ratio = (a, b) => (b ? a / b : null);
  return [
    { label: 'Landing → lead', value: ratio(get('lead_submit'), get('landing_view')) },
    { label: 'Lead → application', value: ratio(get('application_submit'), get('lead_submit')) },
    { label: 'Application → qualified', value: ratio(get('qualified_application'), get('application_submit')) },
    { label: 'Qualified → booked', value: ratio(get('booking_complete'), get('qualified_application')) },
    { label: 'Booked → client', value: ratio(get('sale'), get('booking_complete')) },
  ];
}

function daily(r) {
  const d = db.get();
  const days = Math.min(r.days || 90, 90);
  const start = new Date(Date.now() - (days - 1) * 86400_000);
  start.setUTCHours(0, 0, 0, 0);
  const s = sampleClause(r);
  const leads = Object.fromEntries(d.prepare(`SELECT substr(created_at,1,10) day, COUNT(*) n FROM leads WHERE created_at >= ?${s} GROUP BY day`).all(start.toISOString()).map((x) => [x.day, x.n]));
  const apps = Object.fromEntries(d.prepare(`SELECT substr(created_at,1,10) day, COUNT(*) n FROM applications WHERE created_at >= ?${s} GROUP BY day`).all(start.toISOString()).map((x) => [x.day, x.n]));
  const out = [];
  for (let i = 0; i < days; i++) {
    const day = new Date(start.getTime() + i * 86400_000).toISOString().slice(0, 10);
    out.push({ day, leads: leads[day] || 0, applications: apps[day] || 0 });
  }
  return out;
}

function sources(r) {
  const d = db.get();
  const s = sampleClause(r, 'l.is_sample');
  return d
    .prepare(`SELECT COALESCE(l.source,'direct') source, COUNT(*) leads,
              SUM(CASE WHEN EXISTS (SELECT 1 FROM applications a WHERE a.lead_id = l.id) THEN 1 ELSE 0 END) applied
              FROM leads l WHERE l.created_at >= ?${s} GROUP BY source ORDER BY leads DESC LIMIT 12`)
    .all(r.from);
}

function campaigns(r) {
  const s = sampleClause(r);
  return db
    .get()
    .prepare(`SELECT COALESCE(utm_campaign,'(none)') campaign, COALESCE(utm_source,'(none)') source, COUNT(*) leads FROM leads WHERE created_at >= ?${s} GROUP BY campaign, source ORDER BY leads DESC LIMIT 15`)
    .all(r.from);
}

function emailStats(includeSample = false) {
  const s = includeSample ? '' : ' AND s.is_sample = 0';
  return db
    .get()
    .prepare(`SELECT t.id, t.key, t.name, t.subject, t.kind, t.position, t.delay_hours, t.is_active, t.requires_marketing_consent, t.updated_at,
              SUM(CASE WHEN s.status = 'sent' THEN 1 ELSE 0 END) sent,
              SUM(CASE WHEN s.status = 'scheduled' THEN 1 ELSE 0 END) scheduled,
              SUM(CASE WHEN s.status = 'failed' THEN 1 ELSE 0 END) failed,
              SUM(CASE WHEN s.status IN ('skipped','canceled') THEN 1 ELSE 0 END) skipped,
              SUM(CASE WHEN s.status = 'sent' AND s.opened_at IS NOT NULL THEN 1 ELSE 0 END) opened,
              SUM(CASE WHEN s.status = 'sent' AND s.clicked_at IS NOT NULL THEN 1 ELSE 0 END) clicked
              FROM email_templates t LEFT JOIN email_sends s ON s.template_id = t.id${s}
              GROUP BY t.id ORDER BY t.kind DESC, t.position`)
    .all();
}

function serverDeliveries() {
  return db.get().prepare('SELECT destination, status, COUNT(*) n, MAX(created_at) last FROM conversion_deliveries GROUP BY destination, status').all();
}

module.exports = { FUNNEL, range, overview, funnel, keyRates, daily, sources, campaigns, emailStats, serverDeliveries };
