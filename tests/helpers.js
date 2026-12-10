'use strict';
/**
 * Test harness: boots the real app against a throwaway SQLite database and gives each
 * test a cookie-aware HTTP client. Every test file runs in its own process (node --test).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sk-test-'));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = path.join(dir, 'test.db');
process.env.UPLOAD_DIR = path.join(dir, 'uploads');
process.env.RUN_SCHEDULER = 'false';
process.env.EMAIL_PROVIDER = 'log';
process.env.SESSION_SECRET = 'test-session-secret-0123456789abcdef0123456789';
process.env.BASE_URL = 'http://127.0.0.1:0';
for (const k of ['CALENDLY_PERSONAL_ACCESS_TOKEN', 'CALENDLY_WEBHOOK_SIGNING_KEY', 'META_CAPI_ACCESS_TOKEN', 'GA4_API_SECRET', 'TURNSTILE_SECRET_KEY', 'ESP_PROVIDER', 'DISABLE_RATE_LIMIT']) delete process.env[k];

const db = require('../src/db');
const config = require('../src/config');

async function start() {
  db.migrate(db.get());
  require('../src/services/seed').seedDefaults();
  const { createApp } = require('../src/app');
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  config.baseUrl = base; // links in emails/pages use the live port
  return {
    base,
    db: db.get(),
    close: () => new Promise((resolve) => server.close(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); resolve(); })),
  };
}

/** Minimal cookie jar client built on fetch. */
function client(base) {
  const jar = new Map();
  let stamp = null; // signed form timestamp from the last page loaded, sent back like a browser would
  async function request(method, url, { form, json, headers = {}, body } = {}) {
    const h = { ...headers };
    if (jar.size) h.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    let payload = body;
    if (form && stamp && !('_ts' in form)) form = { _ts: stamp, ...form };
    if (json && stamp && !('_ts' in json)) json = { _ts: stamp, ...json };
    if (form) {
      h['content-type'] = 'application/x-www-form-urlencoded';
      payload = new URLSearchParams(form).toString();
    } else if (json) {
      h['content-type'] = 'application/json';
      h.accept = 'application/json';
      payload = JSON.stringify(json);
    }
    const res = await fetch(base + url, { method, headers: h, body: payload, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      const name = pair.slice(0, i);
      const value = pair.slice(i + 1);
      if (!value || /expires=Thu, 01 Jan 1970/i.test(c)) jar.delete(name);
      else jar.set(name, value);
    }
    const text = await res.text();
    return { status: res.status, headers: res.headers, text, location: res.headers.get('location'), json: () => JSON.parse(text) };
  }
  return {
    jar,
    get: (url, opts) => request('GET', url, opts),
    post: (url, opts) => request('POST', url, opts),
    /** Loads a page and returns the CSRF token rendered into it. */
    async csrf(url = '/') {
      const r = await request('GET', url);
      const ts = r.text.match(/name="_ts" value="([^"]+)"/);
      if (ts) stamp = ts[1];
      const m = r.text.match(/name="_csrf" value="([^"]+)"/) || r.text.match(/"csrf":"([^"]+)"/);
      if (!m) throw new Error(`No CSRF token on ${url}`);
      return m[1];
    },
  };
}

async function adminLogin(base, { email = 'owner@example.com', password = 'Correct-Horse-2026!', role = 'owner' } = {}) {
  const auth = require('../src/services/auth');
  if (!db.get().prepare('SELECT 1 FROM admin_users WHERE email = ?').get(email)) auth.createUser({ email, name: role, password, role });
  const c = client(base);
  const token = await c.csrf('/admin/login');
  const r = await c.post('/admin/login', { form: { _csrf: token, email, password, next: '/admin' } });
  if (r.status !== 303) throw new Error(`Login failed: ${r.status}`);
  return c;
}

const VALID_APPLICATION = {
  full_name: 'Test Applicant',
  email: 'applicant@example.com',
  business_name: 'Test Advisory',
  website: 'testadvisory.example',
  industry: 'Executive coaching',
  years_operating: 'More than 5 years',
  monthly_revenue: '€20K – €50K',
  primary_offer: 'Six-month 1:1 leadership advisory for senior executives.',
  flagship_price: '€6,000',
  growth_constraint: 'All revenue depends on my personal delivery time.',
  tried_already: 'More content and a group programme.',
  target_outcome: 'A premium flagship offer and predictable client flow.',
  why_now: 'I am at full capacity.',
  investment_readiness: 'Yes — I am ready to invest in the right strategic support',
  additional_info: '',
  application_consent: 'yes',
};

module.exports = { start, client, adminLogin, VALID_APPLICATION, resetRateLimits: () => require('../src/lib/ratelimit').reset() };
