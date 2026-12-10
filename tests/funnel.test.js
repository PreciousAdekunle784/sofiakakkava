'use strict';
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { start, client, VALID_APPLICATION, resetRateLimits } = require('./helpers');

let srv;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); });
beforeEach(() => resetRateLimits());

const emails = require('../src/services/emails');

async function submitLead(c, extra = {}) {
  const token = await c.csrf('/');
  return c.post('/lead', { form: { _csrf: token, first_name: 'Maria', email: 'maria@example.com', website: '@mariacoach', privacy_consent: 'yes', marketing_consent: 'yes', ...extra } });
}

test('public pages render with no secrets in the HTML', async () => {
  const c = client(srv.base);
  for (const path of ['/', '/apply', '/apply/application', '/privacy', '/thank-you', '/robots.txt', '/sitemap.xml', '/healthz']) {
    const r = await c.get(path);
    assert.equal(r.status, 200, path);
    assert.doesNotMatch(r.text, /SESSION_SECRET|APP_ENCRYPTION_KEY|api[_-]?key"?\s*[:=]\s*"[A-Za-z0-9]/i, `${path} leaks a secret-looking value`);
  }
  const home = await c.get('/');
  assert.match(home.text, /GET THE FREE FRAMEWORK/i);
  assert.match(home.text, /THE €30K CLIENT ECOSYSTEM|The €30K Client Ecosystem/i);
  assert.ok(home.headers.get('content-security-policy'), 'CSP header present');
  assert.equal((await c.get('/does-not-exist')).status, 404);
});

test('lead submission validates, persists, enrols and redirects to the delivery page', async () => {
  const c = client(srv.base);
  const token = await c.csrf('/');
  const bad = await c.post('/lead', { form: { _csrf: token, first_name: '', email: 'nope', privacy_consent: '' } });
  assert.equal(bad.status, 422);
  assert.match(bad.text, /Please enter your first name/);

  const r = await submitLead(c);
  assert.equal(r.status, 303);
  assert.match(r.location, /^\/thank-you\?t=/);
  const lead = srv.db.prepare('SELECT * FROM leads WHERE email = ?').get('maria@example.com');
  assert.ok(lead, 'lead stored');
  assert.equal(lead.marketing_consent, 1);
  assert.equal(lead.website, '@mariacoach');
  const sends = srv.db.prepare('SELECT template_key, status FROM email_sends WHERE lead_id = ? ORDER BY scheduled_for').all(lead.id);
  assert.equal(sends.length, 7, 'delivery email + 6 nurture emails queued');
  assert.equal(sends[0].template_key, 'nurture_1');

  const ty = await c.get(r.location);
  assert.equal(ty.status, 200);
  assert.match(ty.text, /YOUR NEXT BUSINESS SHIFT STARTS HERE|Your next business shift starts here/i);
  assert.match(ty.text, /"lead_submit"/, 'browser conversion emitted once');
  const again = await c.get(r.location);
  assert.doesNotMatch(again.text, /"eventId":"lead_/, 'no duplicate conversion on reload');

  const dl = ty.text.match(/href="(\/download\/[^"]+)"/);
  assert.ok(dl, 'download link present');
  const pdf = await c.get(dl[1].replace(/&amp;/g, '&'));
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.equal(srv.db.prepare('SELECT download_count FROM leads WHERE id = ?').get(lead.id).download_count, 1);
});

test('JSON submission path and duplicate email updates the same lead', async () => {
  const c = client(srv.base);
  const token = await c.csrf('/');
  const r = await c.post('/lead', { json: { _csrf: token, first_name: 'Maria', email: 'MARIA@example.com', privacy_consent: 'yes' } });
  assert.equal(r.status, 200);
  assert.equal(r.json().ok, true);
  assert.equal(srv.db.prepare('SELECT COUNT(*) n FROM leads WHERE email = ?').get('maria@example.com').n, 1);
  assert.equal(srv.db.prepare('SELECT submission_count FROM leads WHERE email = ?').get('maria@example.com').submission_count, 2);
});

test('without marketing consent only the delivery email is queued', async () => {
  const c = client(srv.base);
  await submitLead(c, { email: 'noconsent@example.com', marketing_consent: '' });
  const lead = srv.db.prepare('SELECT * FROM leads WHERE email = ?').get('noconsent@example.com');
  assert.equal(lead.marketing_consent, 0);
  const keys = srv.db.prepare('SELECT template_key FROM email_sends WHERE lead_id = ?').all(lead.id).map((s) => s.template_key);
  assert.deepEqual(keys, ['nurture_1']);
});

test('email queue delivers due emails, tracks opens/clicks and honours unsubscribe', async () => {
  await emails.processDue(50); // the delivery email is usually already sent by the immediate queue kick
  assert.ok(srv.db.prepare(`SELECT COUNT(*) n FROM email_sends WHERE template_key = 'nurture_1' AND status = 'sent' AND provider = 'log'`).get().n >= 1, 'delivery email sent through the log provider');
  assert.equal(srv.db.prepare(`SELECT COUNT(*) n FROM email_sends WHERE template_key = 'nurture_2' AND status = 'sent'`).get().n, 0, 'nurture emails wait for their schedule');
  const lead = srv.db.prepare('SELECT * FROM leads WHERE email = ?').get('maria@example.com');
  const send = srv.db.prepare(`SELECT * FROM email_sends WHERE lead_id = ? AND template_key = 'nurture_1' AND status = 'sent'`).get(lead.id);
  assert.ok(send);
  const c = client(srv.base);
  const open = await c.get(`/e/o/${send.tracking_token}.gif`);
  assert.equal(open.status, 200);
  assert.equal(open.headers.get('content-type'), 'image/gif');
  assert.ok(srv.db.prepare('SELECT opened_at FROM email_sends WHERE id = ?').get(send.id).opened_at);

  // A tampered click link must not redirect anywhere.
  const evil = await c.get(`/e/c/${send.tracking_token}?u=${encodeURIComponent('https://evil.example')}&s=bad`);
  assert.notEqual(evil.headers.get('location'), 'https://evil.example');

  // Unsubscribe (one-click POST, no CSRF token as sent by mail clients)
  const links = require('../src/services/links');
  const url = new URL(links.unsubscribeUrl(lead));
  const u = await c.post(url.pathname, { form: { 'List-Unsubscribe': 'One-Click' } });
  assert.ok([200, 303].includes(u.status));
  const after = srv.db.prepare('SELECT status, sequence_status FROM leads WHERE id = ?').get(lead.id);
  assert.equal(after.status, 'unsubscribed');
  const pending = srv.db.prepare(`SELECT COUNT(*) n FROM email_sends WHERE lead_id = ? AND status = 'scheduled'`).get(lead.id).n;
  assert.equal(pending, 0, 'no marketing emails remain scheduled after unsubscribe');
});

test('nurture emails are skipped (not sent) for leads without consent', async () => {
  const lead = srv.db.prepare('SELECT * FROM leads WHERE email = ?').get('noconsent@example.com');
  // Force a marketing send into the queue and make it due: the gate must refuse it.
  const t = srv.db.prepare(`SELECT id FROM email_templates WHERE key = 'nurture_2'`).get();
  srv.db.prepare(`INSERT INTO email_sends (template_id, template_key, lead_id, to_email, scheduled_for, status, tracking_token, created_at, updated_at) VALUES (?, 'nurture_2', ?, ?, ?, 'scheduled', 'tok_test_gate', ?, ?)`)
    .run(t.id, lead.id, lead.email, new Date(Date.now() - 1000).toISOString(), new Date().toISOString(), new Date().toISOString());
  await emails.processDue(50);
  const s = srv.db.prepare(`SELECT status FROM email_sends WHERE tracking_token = 'tok_test_gate'`).get();
  assert.notEqual(s.status, 'sent');
});

test('application: validation, qualification rules and pending review routing', async () => {
  const c = client(srv.base);
  let token = await c.csrf('/apply/application');
  const bad = await c.post('/apply/application', { form: { _csrf: token, full_name: 'X' } });
  assert.equal(bad.status, 422);

  // Qualified by default rules, but no booking tool is connected → confirmation page with fallback.
  token = await c.csrf('/apply/application');
  const ok = await c.post('/apply/application', { form: { _csrf: token, ...VALID_APPLICATION } });
  assert.equal(ok.status, 303);
  assert.match(ok.location, /^\/apply\/confirmed\//);
  const app = srv.db.prepare('SELECT * FROM applications WHERE email = ?').get(VALID_APPLICATION.email);
  assert.equal(app.qualification_status, 'qualified');
  assert.equal(app.pipeline_stage, 'new');
  const confirmed = await c.get(ok.location);
  assert.equal(confirmed.status, 200);

  // Below the configured revenue band → pending manual review (never auto-rejected by default).
  token = await c.csrf('/apply/application');
  const low = await c.post('/apply/application', { form: { _csrf: token, ...VALID_APPLICATION, email: 'small@example.com', monthly_revenue: 'Under €5K' } });
  assert.equal(low.status, 303);
  assert.equal(srv.db.prepare('SELECT qualification_status FROM applications WHERE email = ?').get('small@example.com').qualification_status, 'pending');

  // Out-of-list option values are rejected server-side.
  token = await c.csrf('/apply/application');
  const forged = await c.post('/apply/application', { form: { _csrf: token, ...VALID_APPLICATION, email: 'forged@example.com', monthly_revenue: '€1M+' } });
  assert.equal(forged.status, 422);
});

test('applying stops the nurture sequence for that lead', async () => {
  const c = client(srv.base);
  await submitLead(c, { email: 'applies@example.com' });
  const token = await c.csrf('/apply/application');
  await c.post('/apply/application', { form: { _csrf: token, ...VALID_APPLICATION, email: 'applies@example.com' } });
  const lead = srv.db.prepare('SELECT * FROM leads WHERE email = ?').get('applies@example.com');
  assert.equal(lead.sequence_status, 'completed', 'sequence ends once the lead converts to an applicant');
  const pending = srv.db.prepare(`SELECT COUNT(*) n FROM email_sends WHERE lead_id = ? AND status = 'scheduled' AND template_key != 'nurture_1'`).get(lead.id).n;
  assert.equal(pending, 0);
});

test('qualified applicants reach booking when Calendly is configured; signed webhooks create bookings', async () => {
  const settings = require('../src/services/settings');
  settings.setMany({ 'booking.provider': 'calendly', 'booking.calendly_url': 'https://calendly.com/example/strategy' }, 'test');
  settings.setSecret('calendly_signing_key', 'whsec_test_key', 'test');
  const c = client(srv.base);
  const token = await c.csrf('/apply/application');
  const r = await c.post('/apply/application', { form: { _csrf: token, ...VALID_APPLICATION, email: 'booker@example.com' } });
  assert.match(r.location, /^\/apply\/book\//);
  const page = await c.get(r.location);
  assert.equal(page.status, 200);
  assert.match(page.text, /calendly\.com\/example\/strategy/);
  const app = srv.db.prepare('SELECT * FROM applications WHERE email = ?').get('booker@example.com');

  const crypto = require('crypto');
  const payload = JSON.stringify({ event: 'invitee.created', payload: { uri: 'https://api.calendly.com/invitees/INV1', email: 'booker@example.com', name: 'Test Applicant', tracking: { utm_content: app.public_id },
    scheduled_event: { uri: 'https://api.calendly.com/scheduled_events/EV1', start_time: new Date(Date.now() + 3 * 86400_000).toISOString(), end_time: new Date(Date.now() + 3 * 86400_000 + 2700_000).toISOString() } } });
  const t = Math.floor(Date.now() / 1000);
  const sig = (body, key = 'whsec_test_key') => `t=${t},v1=${crypto.createHmac('sha256', key).update(`${t}.${body}`).digest('hex')}`;

  const forged = await c.post('/webhooks/calendly', { body: payload, headers: { 'content-type': 'application/json', 'calendly-webhook-signature': sig(payload, 'wrong') } });
  assert.equal(forged.status, 401, 'unsigned/forged webhook rejected');
  assert.equal(srv.db.prepare('SELECT COUNT(*) n FROM bookings').get().n, 0);

  const ok = await c.post('/webhooks/calendly', { body: payload, headers: { 'content-type': 'application/json', 'calendly-webhook-signature': sig(payload) } });
  assert.equal(ok.status, 200);
  const b = srv.db.prepare('SELECT * FROM bookings WHERE application_id = ?').get(app.id);
  assert.ok(b);
  assert.equal(b.verified, 1);
  assert.equal(srv.db.prepare('SELECT pipeline_stage FROM applications WHERE id = ?').get(app.id).pipeline_stage, 'call_booked');
  // Idempotent: the same webhook twice does not duplicate the booking.
  await c.post('/webhooks/calendly', { body: payload, headers: { 'content-type': 'application/json', 'calendly-webhook-signature': sig(payload) } });
  assert.equal(srv.db.prepare('SELECT COUNT(*) n FROM bookings WHERE application_id = ?').get(app.id).n, 1);
  // Booked applicants are sent to the confirmation page instead of booking twice.
  const again = await c.get(r.location);
  assert.equal(again.status, 303);
  settings.set('booking.provider', 'none', 'test');
});

test('CSRF, cross-origin POSTs and honeypot are enforced', async () => {
  const c = client(srv.base);
  await c.get('/');
  const noToken = await c.post('/lead', { form: { first_name: 'A', email: 'a@example.com', privacy_consent: 'yes' } });
  assert.equal(noToken.status, 403);
  const token = await c.csrf('/');
  const xorigin = await c.post('/lead', { form: { _csrf: token, first_name: 'A', email: 'a@example.com', privacy_consent: 'yes' }, headers: { origin: 'https://evil.example' } });
  assert.equal(xorigin.status, 403);
  const bot = await c.post('/lead', { form: { _csrf: token, first_name: 'Bot', email: 'bot@example.com', privacy_consent: 'yes', company_url: 'http://spam.example' } });
  assert.equal(bot.status, 303, 'bots get a normal-looking response');
  assert.equal(srv.db.prepare('SELECT COUNT(*) n FROM leads WHERE email = ?').get('bot@example.com').n, 0, 'nothing stored for bots');
});

test('lead form is rate limited per IP', async () => {
  const c = client(srv.base);
  const token = await c.csrf('/');
  let last;
  for (let i = 0; i < 8; i++) last = await c.post('/lead', { form: { _csrf: token, first_name: 'R', email: `r${i}@example.com`, privacy_consent: 'yes' } });
  assert.equal(last.status, 429);
});

test('first-party tracking beacon accepts known events only and de-duplicates', async () => {
  const c = client(srv.base);
  const before = srv.db.prepare('SELECT COUNT(*) n FROM tracking_events').get().n;
  const send = (body) => c.post('/t', { body: JSON.stringify(body), headers: { 'content-type': 'text/plain' } });
  assert.equal((await send({ e: 'landing_view', sid: 'sess_abc123', p: '/' })).status, 204);
  await send({ e: 'not_a_real_event', sid: 'sess_abc123', p: '/' });
  const after = srv.db.prepare('SELECT COUNT(*) n FROM tracking_events').get().n;
  assert.equal(after - before, 1);
});
