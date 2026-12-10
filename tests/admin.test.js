'use strict';
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { start, client, adminLogin, VALID_APPLICATION, resetRateLimits } = require('./helpers');

let srv;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); });
beforeEach(() => resetRateLimits());

test('admin routes require authentication', async () => {
  const c = client(srv.base);
  for (const p of ['/admin', '/admin/leads', '/admin/applications', '/admin/settings', '/admin/integrations', '/admin/leads/export.csv']) {
    const r = await c.get(p);
    assert.equal(r.status, 302, p);
    assert.match(r.location, /^\/admin\/login/);
  }
  const login = await c.get('/admin/login');
  assert.equal(login.status, 200);
  assert.match(login.headers.get('x-robots-tag') || login.text, /noindex/);
});

test('wrong passwords fail, repeated failures lock the account', async () => {
  const auth = require('../src/services/auth');
  auth.createUser({ email: 'lock@example.com', name: 'Lock', password: 'Correct-Horse-2026!', role: 'viewer' });
  const c = client(srv.base);
  for (let i = 0; i < 5; i++) {
    resetRateLimits();
    const token = await c.csrf('/admin/login');
    const r = await c.post('/admin/login', { form: { _csrf: token, email: 'lock@example.com', password: 'wrong-password-1' } });
    assert.equal(r.status, 401);
  }
  resetRateLimits();
  const token = await c.csrf('/admin/login');
  const r = await c.post('/admin/login', { form: { _csrf: token, email: 'lock@example.com', password: 'Correct-Horse-2026!' } });
  assert.equal(r.status, 401, 'locked even with the right password');
  assert.match(r.text, /temporarily locked/);
});

test('weak passwords are rejected', () => {
  const auth = require('../src/services/auth');
  assert.throws(() => auth.createUser({ email: 'weak@example.com', name: 'W', password: 'short', role: 'viewer' }));
});

test('owner can use every module; sessions are httpOnly and SameSite=strict', async () => {
  const auth = require('../src/services/auth');
  auth.createUser({ email: 'cookie@example.com', name: 'C', password: 'Correct-Horse-2026!', role: 'viewer' });
  const raw = client(srv.base);
  const token = await raw.csrf('/admin/login');
  const res = await fetch(`${srv.base}/admin/login`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: [...raw.jar].map(([k, v]) => `${k}=${v}`).join('; ') }, body: new URLSearchParams({ _csrf: token, email: 'cookie@example.com', password: 'Correct-Horse-2026!' }).toString() });
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith('sk_admin='));
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Strict/i);

  const c = await adminLogin(srv.base);
  for (const p of ['/admin', '/admin/analytics', '/admin/leads', '/admin/applications', '/admin/bookings', '/admin/emails', '/admin/emails/queue', '/admin/funnel', '/admin/funnel/content/landing', '/admin/funnel/media', '/admin/funnel/testimonials', '/admin/funnel/case-studies', '/admin/integrations', '/admin/settings', '/admin/users', '/admin/audit', '/admin/account']) {
    const r = await c.get(p);
    assert.equal(r.status, 200, p);
  }
});

test('viewer role is read-only (RBAC enforced server-side)', async () => {
  const c = await adminLogin(srv.base, { email: 'viewer@example.com', role: 'viewer' });
  assert.equal((await c.get('/admin/leads')).status, 200);
  assert.equal((await c.get('/admin/settings')).status, 403);
  assert.equal((await c.get('/admin/integrations')).status, 403);
  assert.equal((await c.get('/admin/users')).status, 403);
  assert.equal((await c.get('/admin/leads/export.csv')).status, 403);
  const token = await c.csrf('/admin/funnel/content/landing');
  const r = await c.post('/admin/funnel/content/landing', { form: { _csrf: token, landing__hero__headline_1: 'Hacked' } });
  assert.equal(r.status, 403);
  assert.notEqual(require('../src/services/content').get('landing.hero.headline_1'), 'Hacked');
});

test('admin POSTs without a CSRF token are rejected', async () => {
  const c = await adminLogin(srv.base);
  const r = await c.post('/admin/settings/display', { form: { display__show_placeholders: 'false' } });
  assert.equal(r.status, 403);
});

test('content edits go live, are audited, and can be reset', async () => {
  const c = await adminLogin(srv.base);
  const token = await c.csrf('/admin/funnel/content/landing');
  const content = require('../src/services/content');
  const form = { _csrf: token };
  // Submit the whole group as the browser would, changing one field.
  const page = await c.get('/admin/funnel/content/landing');
  for (const m of page.text.matchAll(/<input id="([^"]+)" name="\1" value="([^"]*)"/g)) form[m[1]] = m[2].replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
  form.landing__hero__headline_1 = 'Edited headline for test.';
  const r = await c.post('/admin/funnel/content/landing', { form });
  assert.equal(r.status, 303);
  assert.equal(content.get('landing.hero.headline_1'), 'Edited headline for test.');
  const home = await client(srv.base).get('/');
  assert.match(home.text, /Edited headline for test\./);
  assert.ok(srv.db.prepare(`SELECT 1 FROM audit_logs WHERE action = 'content.updated'`).get());
  const reset = await c.post('/admin/funnel/content/landing/reset', { form: { _csrf: token, key: 'landing.hero.headline_1' } });
  assert.equal(reset.status, 303);
  assert.equal(content.get('landing.hero.headline_1'), 'Your next level doesn’t need more content.');
});

test('testimonials cannot be published unless verified', async () => {
  const c = await adminLogin(srv.base);
  const token = await c.csrf('/admin/funnel/testimonials/new');
  const r = await c.post('/admin/funnel/testimonials/new', { form: { _csrf: token, name: 'Client', quote: 'Great.', is_published: '1' } });
  assert.equal(r.status, 422);
  assert.equal(srv.db.prepare('SELECT COUNT(*) n FROM testimonials').get().n, 0);
});

test('qualification criteria are configurable and applied to new applications', async () => {
  const c = await adminLogin(srv.base);
  const token = await c.csrf('/admin/settings');
  // Only revenue matters; €20K – €50K is no longer enough.
  const r = await c.post('/admin/settings/qualification', { form: [['_csrf', token], ['auto_qualify', 'true'], ['monthly_revenue__enabled', 'true'], ['monthly_revenue__qualifying', '€50K – €100K'], ['monthly_revenue__qualifying', '€100K+']] });
  assert.equal(r.status, 303);
  const pub = client(srv.base);
  const t2 = await pub.csrf('/apply/application');
  await pub.post('/apply/application', { form: { _csrf: t2, ...VALID_APPLICATION } });
  const app = srv.db.prepare('SELECT * FROM applications WHERE email = ?').get(VALID_APPLICATION.email);
  assert.equal(app.qualification_status, 'pending', 'below the new threshold → manual review, not rejection');

  // Manual decision + pipeline stage changes are recorded.
  const t3 = await c.csrf(`/admin/applications/${app.id}`);
  await c.post(`/admin/applications/${app.id}/qualification`, { form: { _csrf: t3, status: 'qualified' } });
  await c.post(`/admin/applications/${app.id}/stage`, { form: { _csrf: t3, stage: 'won', deal_value: '15000' } });
  const updated = srv.db.prepare('SELECT * FROM applications WHERE id = ?').get(app.id);
  assert.equal(updated.qualification_status, 'qualified');
  assert.equal(updated.qualification_source, 'manual');
  assert.equal(updated.pipeline_stage, 'won');
  assert.equal(updated.deal_value, 15000);
  assert.ok(srv.db.prepare(`SELECT 1 FROM tracking_events WHERE event_name = 'sale' AND application_id = ?`).get(app.id));
});

test('integration secrets are encrypted at rest and never rendered back in full', async () => {
  const c = await adminLogin(srv.base);
  const token = await c.csrf('/admin/integrations');
  const secret = 'pm-secret-token-abcdef123456';
  const r = await c.post('/admin/integrations/email', { form: { _csrf: token, email__provider: 'log', secret_postmark_token: secret } });
  assert.equal(r.status, 303);
  const row = srv.db.prepare(`SELECT value FROM settings WHERE key = 'secret.postmark_token'`).get();
  assert.ok(row && !row.value.includes(secret), 'stored encrypted');
  const page = await c.get('/admin/integrations');
  assert.doesNotMatch(page.text, new RegExp(secret));
  assert.match(page.text, /3456/, 'only a masked hint is shown');
});

test('CSV export neutralises spreadsheet formulas and is audited', async () => {
  const pub = client(srv.base);
  const t = await pub.csrf('/');
  await pub.post('/lead', { form: { _csrf: t, first_name: '=HYPERLINK("http://x")', email: 'formula@example.com', privacy_consent: 'yes' } });
  const c = await adminLogin(srv.base);
  const csv = await c.get('/admin/leads/export.csv');
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.doesNotMatch(csv.text, /,=HYPERLINK/);
  assert.ok(srv.db.prepare(`SELECT 1 FROM audit_logs WHERE action = 'leads.exported'`).get());
});

test('GDPR erasure removes personal data', async () => {
  const c = await adminLogin(srv.base);
  const lead = srv.db.prepare('SELECT * FROM leads WHERE email = ?').get('formula@example.com');
  const token = await c.csrf(`/admin/leads/${lead.id}`);
  const r = await c.post(`/admin/leads/${lead.id}/erase`, { form: { _csrf: token, confirm: 'ERASE' } });
  assert.equal(r.status, 303);
  assert.equal(srv.db.prepare('SELECT COUNT(*) n FROM leads WHERE email = ?').get('formula@example.com').n, 0);
});

test('logout ends the session', async () => {
  const c = await adminLogin(srv.base);
  const token = await c.csrf('/admin');
  await c.post('/admin/logout', { form: { _csrf: token } });
  const r = await c.get('/admin');
  assert.equal(r.status, 302);
});
