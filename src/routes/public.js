'use strict';
const fs = require('fs');
const path = require('path');
const express = require('express');
const config = require('../config');
const db = require('../db');
const settings = require('../services/settings');
const content = require('../services/content');
const storage = require('../services/storage');
const leadsSvc = require('../services/leads');
const appsSvc = require('../services/applications');
const bookings = require('../services/bookings');
const emails = require('../services/emails');
const tracking = require('../services/tracking');
const links = require('../services/links');
const { verifyClick } = require('../services/emailRender');
const { QUESTIONS } = require('../services/contentSchema');
const { validateFields, clean } = require('../lib/validate');
const { limiter } = require('../lib/ratelimit');
const spam = require('../middleware/spam');

const router = express.Router();
const wantsJson = (req) => (req.get('accept') || '').includes('application/json');

// ───────────────────────────── Landing page ─────────────────────────────
function landingData(req) {
  const d = db.get();
  return {
    caseStudy: d.prepare('SELECT * FROM case_studies WHERE is_published = 1 ORDER BY is_featured DESC, position LIMIT 1').get(),
    testimonials: d.prepare(`SELECT * FROM testimonials WHERE is_published = 1 AND show_on IN ('landing','both') ORDER BY position, id LIMIT 6`).all(),
    query: req.query,
  };
}

router.get('/', (req, res) => {
  res.render('pages/landing', { ...landingData(req), errors: {}, values: {}, pageEvent: 'landing_view', meta: { title: content.get('landing.seo.title'), description: content.get('landing.seo.description'), image: res.locals.img('landing.seo.og_image') } });
});

const leadLimiter = limiter('lead', 6, 10 * 60_000, {
  onLimit: (req, res) => (wantsJson(req) ? res.status(429).json({ ok: false, message: 'Too many attempts. Please wait a few minutes and try again.' }) : res.status(429).send('Too many attempts. Please wait a few minutes and try again.')),
});

router.post('/lead', leadLimiter, async (req, res, next) => {
  try {
    const spamReason = await spam.check(req);
    if (spamReason) {
      // Respond as if successful so bots learn nothing; nothing is stored.
      if (wantsJson(req)) return res.json({ ok: true, redirect: '/thank-you' });
      return res.redirect(303, '/thank-you');
    }
    const combined = settings.get('privacy.consent_mode') === 'combined';
    const { values, errors } = validateFields(req.body, {
      first_name: { required: true, max: 80, label: 'First name', message: 'Please enter your first name.' },
      email: { required: true, type: 'email', max: 254, label: 'Email', message: 'Please enter your email address.' },
      website: { required: false, type: 'web', max: 200 },
    });
    if (req.body.privacy_consent !== 'yes') errors.privacy_consent = 'Please confirm you agree to the Privacy Policy.';
    values.marketing_consent = combined ? req.body.privacy_consent === 'yes' : req.body.marketing_consent === 'yes';
    if (Object.keys(errors).length) {
      if (wantsJson(req)) return res.status(422).json({ ok: false, errors });
      return res.status(422).render('pages/landing', { ...landingData(req), errors, values: req.body, pageEvent: null, meta: { title: content.get('landing.seo.title'), description: content.get('landing.seo.description') } });
    }
    const { lead } = leadsSvc.captureLead(values, req);
    const redirect = `/thank-you?t=${encodeURIComponent(links.thankYouToken(lead))}`;
    if (wantsJson(req)) return res.json({ ok: true, redirect });
    return res.redirect(303, redirect);
  } catch (e) {
    return next(e);
  }
});

// ───────────────────────────── Thank-you / delivery ─────────────────────────────
router.get('/thank-you', (req, res) => {
  const pid = links.readLead(String(req.query.t || ''), 'thankyou', 7 * 86400_000);
  const d = db.get();
  const lead = pid ? d.prepare(`SELECT * FROM leads WHERE public_id = ? AND status != 'erased'`).get(pid) : null;
  const conversions = [];
  if (lead && !lead.conversion_rendered_at) {
    // Fire the browser Lead conversion exactly once per lead (event_id shared with CAPI for dedupe).
    d.prepare('UPDATE leads SET conversion_rendered_at = ? WHERE id = ?').run(db.now(), lead.id);
    conversions.push({ event: 'lead_submit', eventId: `lead_${lead.public_id}` });
  }
  res.set('Cache-Control', 'no-store');
  res.render('pages/thank-you', {
    lead,
    downloadUrl: lead ? `/download/${links.downloadToken(lead)}?src=thankyou` : null,
    conversions,
    pageEvent: 'thankyou_view',
    meta: { title: content.get('thankyou.seo.title'), noindex: true },
  });
});

// ───────────────────────────── Lead magnet download ─────────────────────────────
router.get('/download/:token', limiter('download', 30, 10 * 60_000), (req, res) => {
  const pid = links.readLead(req.params.token, 'download');
  const lead = pid ? db.get().prepare(`SELECT * FROM leads WHERE public_id = ? AND status != 'erased'`).get(pid) : null;
  if (!lead) return res.status(404).render('pages/message', { meta: { title: 'Link not valid', noindex: true }, eyebrow: 'Download', headline: 'This download link is not valid.', body: 'Request the framework again from the homepage and a fresh link will be emailed to you.', cta: { href: '/', label: 'Request the framework' } });
  leadsSvc.recordDownload(lead, req);
  res.set('Cache-Control', 'private, no-store');
  res.set('X-Robots-Tag', 'noindex');
  const media = storage.getMedia(settings.get('leadmagnet.media_id'));
  const file = media && media.kind === 'lead_magnet' ? storage.filePath(media) : null;
  if (file) return res.download(file, 'The-30K-Client-Ecosystem-Sofia-Kakkava.pdf');
  res.type('application/pdf');
  res.set('Content-Disposition', 'attachment; filename="PLACEHOLDER-The-30K-Client-Ecosystem.pdf"');
  return res.send(storage.placeholderPdf());
});

// ───────────────────────────── Application (sales) page ─────────────────────────────
function rememberRef(req, res) {
  const ref = String(req.query.ref || '');
  if (ref && links.readLead(ref, 'ref')) res.cookie('sk_ref', ref, { httpOnly: true, sameSite: 'lax', secure: config.isProd, maxAge: 30 * 86400_000 });
}

router.get('/apply', (req, res) => {
  rememberRef(req, res);
  const d = db.get();
  res.render('pages/apply', {
    caseStudies: d.prepare('SELECT * FROM case_studies WHERE is_published = 1 ORDER BY is_featured DESC, position LIMIT 4').all(),
    testimonials: d.prepare(`SELECT * FROM testimonials WHERE is_published = 1 AND show_on IN ('apply','both') ORDER BY position, id LIMIT 6`).all(),
    pageEvent: 'application_page_view',
    meta: { title: content.get('apply.seo.title'), description: content.get('apply.seo.description'), image: res.locals.img('apply.hero.image') },
  });
});

function formView(req, res, { values = {}, errors = {}, status = 200 } = {}) {
  const ref = req.cookies.sk_ref || req.query.ref;
  if (!values.email && ref) {
    const pid = links.readLead(String(ref), 'ref');
    const lead = pid ? db.get().prepare(`SELECT first_name, email, website FROM leads WHERE public_id = ? AND status != 'erased'`).get(pid) : null;
    if (lead) Object.assign(values, { full_name: lead.first_name, email: lead.email, website: lead.website || '' });
  }
  res.status(status).render('pages/application-form', {
    values, errors, questions: QUESTIONS, options: settings.json('application.options'),
    consentText: settings.get('privacy.application_consent_text'),
    pageEvent: status === 200 ? 'application_form_view' : null,
    meta: { title: content.get('form.seo.title'), noindex: true },
  });
}

router.get('/apply/application', (req, res) => {
  rememberRef(req, res);
  formView(req, res);
});

const appLimiter = limiter('application', 5, 60 * 60_000, { onLimit: (req, res) => res.status(429).send('Too many applications from this connection. Please try again later.') });

router.post('/apply/application', appLimiter, async (req, res, next) => {
  try {
    const spamReason = await spam.check(req);
    if (spamReason) return res.redirect(303, '/apply/confirmed/received');
    const { values, errors } = validateFields(req.body, appsSvc.formSchema());
    if (req.body.application_consent !== 'yes') errors.application_consent = 'Please confirm you agree to how your application data is used.';
    if (Object.keys(errors).length) return formView(req, res, { values: req.body, errors, status: 422 });
    const refPid = links.readLead(String(req.cookies.sk_ref || ''), 'ref');
    const app = appsSvc.create(values, req, refPid);
    const token = links.appToken(app);
    const target = app.qualification_status === 'qualified' && appsSvc.bookingAvailable() && settings.bool('booking.redirect_qualified') ? `/apply/book/${token}` : `/apply/confirmed/${token}`;
    return res.redirect(303, `${target}?submitted=1`);
  } catch (e) {
    return next(e);
  }
});

// ───────────────────────────── Booking ─────────────────────────────
function appFromToken(token) {
  const pid = links.readApp(String(token || ''));
  return pid ? appsSvc.byPublicId(pid) : null;
}

router.get('/apply/book/:token', (req, res) => {
  const app = appFromToken(req.params.token);
  if (!app || app.full_name === '[erased]') return res.status(404).render('pages/message', { meta: { title: 'Not found', noindex: true }, eyebrow: 'Booking', headline: 'This booking link is not valid.', body: 'If you submitted an application, please use the link in your confirmation email.', cta: { href: '/apply', label: 'Back to the application page' } });
  const cfg = bookings.providerConfig();
  if (app.qualification_status !== 'qualified' || !cfg.ready || bookings.activeBookingFor(app.id)) return res.redirect(303, `/apply/confirmed/${req.params.token}`);
  const conversions = req.query.submitted ? [{ event: 'application_submit', eventId: `app_${app.public_id}` }] : [];
  let calendlyUrl = '';
  if (cfg.provider === 'calendly') {
    const u = new URL(cfg.calendlyUrl);
    u.searchParams.set('name', app.full_name);
    u.searchParams.set('email', app.email);
    u.searchParams.set('utm_source', 'funnel');
    u.searchParams.set('utm_medium', 'application');
    u.searchParams.set('utm_content', app.public_id);
    u.searchParams.set('hide_gdpr_banner', '1');
    calendlyUrl = u.toString();
  }
  res.set('Cache-Control', 'no-store');
  res.render('pages/booking', { app, cfg, calendlyUrl, token: req.params.token, conversions, firstName: app.full_name.split(/\s+/)[0], pageEvent: 'booking_page_view', meta: { title: 'Book your strategy session | Sofia Kakkava', noindex: true } });
});

router.post('/apply/book/:token/scheduled', limiter('booking', 10, 10 * 60_000), async (req, res) => {
  const app = appFromToken(req.params.token);
  if (!app) return res.status(404).json({ ok: false });
  try {
    const booking = await bookings.recordFromEmbed(app, { eventUri: clean(req.body.eventUri, { max: 200 }), inviteeUri: clean(req.body.inviteeUri, { max: 260 }) }, req);
    return res.json({ ok: true, eventId: `booking_${booking.id}`, redirect: `/apply/confirmed/${req.params.token}?booked=1` });
  } catch (e) {
    // Calendly has the booking regardless; the webhook will reconcile. Send the visitor on.
    return res.status(202).json({ ok: false, redirect: `/apply/confirmed/${req.params.token}?booked=1`, message: e.message });
  }
});

router.get('/apply/confirmed/:token', (req, res) => {
  const app = req.params.token === 'received' ? null : appFromToken(req.params.token);
  const booking = app ? bookings.activeBookingFor(app.id) : null;
  const cfg = bookings.providerConfig();
  const conversions = [];
  if (app && req.query.submitted) conversions.push({ event: 'application_submit', eventId: `app_${app.public_id}` });
  res.set('Cache-Control', 'no-store');
  res.render('pages/confirmed', {
    app, booking, cfg, justBooked: !!req.query.booked,
    bookingUrl: app && app.qualification_status === 'qualified' && cfg.ready && !booking ? `/apply/book/${req.params.token}` : null,
    externalUrl: app && app.qualification_status === 'qualified' && cfg.provider === 'external' ? cfg.externalUrl : null,
    fallback: settings.get('booking.fallback_instructions'),
    conversions, pageEvent: 'confirmation_view',
    meta: { title: content.get('confirm.seo.title'), noindex: true },
  });
});

// ───────────────────────────── Privacy & unsubscribe ─────────────────────────────
router.get('/privacy', (req, res) => {
  res.render('pages/privacy', { s: (k) => settings.get(k), meta: { title: 'Privacy Policy | Sofia Kakkava' } });
});

function leadFromUnsub(token) {
  const pid = links.readLead(String(token || ''), 'unsubscribe');
  return pid ? db.get().prepare('SELECT * FROM leads WHERE public_id = ?').get(pid) : null;
}

router.get('/unsubscribe/:token', (req, res) => {
  const lead = leadFromUnsub(req.params.token);
  res.render('pages/unsubscribe', { lead, done: false, token: req.params.token, meta: { title: 'Email preferences | Sofia Kakkava', noindex: true } });
});

// Handles both the confirmation form and RFC 8058 one-click (List-Unsubscribe-Post) requests.
router.post('/unsubscribe/:token', limiter('unsub', 20, 10 * 60_000), (req, res) => {
  const lead = leadFromUnsub(req.params.token);
  if (lead) emails.unsubscribe(lead.id, req.body['List-Unsubscribe'] === 'One-Click' ? 'one-click' : 'link');
  if (req.body['List-Unsubscribe'] === 'One-Click') return res.status(200).send('Unsubscribed');
  res.render('pages/unsubscribe', { lead, done: true, token: req.params.token, meta: { title: 'Unsubscribed | Sofia Kakkava', noindex: true } });
});

// ───────────────────────────── Email open/click tracking ─────────────────────────────
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
router.get('/e/o/:token.gif', (req, res) => {
  if (/^[\w-]{10,40}$/.test(req.params.token)) emails.recordOpen(req.params.token);
  res.set({ 'Content-Type': 'image/gif', 'Cache-Control': 'no-store, max-age=0' });
  res.send(GIF);
});

router.get('/e/c/:token', (req, res) => {
  const url = String(req.query.u || '');
  // Signed links only — never an open redirect.
  if (!/^https?:\/\//i.test(url) || !verifyClick(req.params.token, url, String(req.query.s || ''))) return res.redirect(302, '/');
  emails.recordClick(req.params.token, url);
  return res.redirect(302, url);
});

// ───────────────────────────── First-party event beacon ─────────────────────────────
router.post('/t', limiter('beacon', 120, 60_000, { onLimit: (req, res) => res.status(204).end() }), (req, res) => {
  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }
  const name = String(body.e || '');
  if (tracking.CLIENT_EVENTS.has(name)) {
    const sid = /^[\w-]{8,40}$/.test(body.sid || '') ? body.sid : null;
    // Page-level funnel events count once per browser session to avoid refresh inflation.
    const oncePerSession = ['landing_view', 'lead_form_start', 'application_page_view', 'application_form_view', 'application_start', 'booking_page_view', 'thankyou_view', 'confirmation_view'];
    tracking.record(name, {
      session_id: sid, page: clean(body.p, { max: 200 }), label: clean(body.l, { max: 120 }),
      utm_source: clean(body.us, { max: 100 }), utm_medium: clean(body.um, { max: 100 }), utm_campaign: clean(body.uc, { max: 100 }), referrer: clean(body.r, { max: 200 }),
      dedupe_key: sid && oncePerSession.includes(name) ? `${name}:${sid}` : null,
    });
  }
  res.status(204).end();
});

// ───────────────────────────── Media, SEO, health ─────────────────────────────
router.get('/media/:name', (req, res) => {
  if (!/^[a-f0-9]{32}\.(jpg|png|webp|avif)$/.test(req.params.name)) return res.status(404).end();
  const m = db.get().prepare(`SELECT * FROM media WHERE stored_name = ? AND kind = 'image'`).get(req.params.name);
  const file = m && storage.filePath(m);
  if (!file) return res.status(404).end();
  res.set({ 'Content-Type': m.mime, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'inline' });
  return fs.createReadStream(file).pipe(res);
});

router.get('/robots.txt', (req, res) => {
  res.type('text').send(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /thank-you\nDisallow: /download/\nDisallow: /apply/book/\nDisallow: /apply/confirmed/\nDisallow: /unsubscribe/\nSitemap: ${config.baseUrl}/sitemap.xml\n`);
});

router.get('/sitemap.xml', (req, res) => {
  const urls = ['/', '/apply', '/privacy'].map((u) => `<url><loc>${config.baseUrl}${u}</loc></url>`).join('');
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`);
});

router.get('/healthz', (req, res) => {
  try {
    db.get().prepare('SELECT 1').get();
    res.json({ ok: true });
  } catch {
    res.status(500).json({ ok: false });
  }
});

module.exports = router;
module.exports.publicDir = path.join(config.root, 'public');
