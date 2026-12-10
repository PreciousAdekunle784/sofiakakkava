'use strict';
/**
 * Admin router: authentication, shared helpers, and core modules.
 * Every route below `requireAdmin` needs a valid session; mutating routes check permissions.
 */
const express = require('express');
const db = require('../../db');
const auth = require('../../services/auth');
const audit = require('../../services/audit');
const analytics = require('../../services/analytics');
const settings = require('../../services/settings');
const fmt = require('../../lib/format');
const { limiter } = require('../../lib/ratelimit');
const { clean, isEmail } = require('../../lib/validate');
const { COOKIE, cookieOptions, requireAdmin, requirePermission } = require('../../middleware/auth');
const appsSvc = require('../../services/applications');

const router = express.Router();

// ── Shared admin locals & flash messages ──
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  res.set('X-Robots-Tag', 'noindex, nofollow');
  let flash = null;
  if (req.cookies.sk_flash) {
    try {
      flash = JSON.parse(req.cookies.sk_flash);
    } catch {
      /* ignore */
    }
    res.clearCookie('sk_flash', { path: '/admin' });
  }
  res.locals.flash = flash;
  res.locals.fmt = fmt;
  res.locals.esc = fmt.esc;
  res.locals.stageLabels = appsSvc.STAGE_LABELS;
  res.locals.roleLabels = auth.ROLE_LABELS;
  res.locals.current = req.path;
  res.locals.query = req.query;
  res.flash = (type, message) => res.cookie('sk_flash', JSON.stringify({ type, message: String(message).slice(0, 300) }), { httpOnly: true, sameSite: 'strict', path: '/admin', maxAge: 60_000 });
  next();
});

// ── Authentication ──
router.get('/login', (req, res) => {
  if (req.admin) return res.redirect('/admin');
  res.render('admin/login', { error: null, email: '', next: safeNext(req.query.next), needsSetup: auth.userCount() === 0 });
});

function safeNext(n) {
  const s = String(n || '');
  return /^\/admin(\/[\w\-/?=&.%]*)?$/.test(s) ? s : '/admin';
}

const loginLimiter = limiter('login', 10, 15 * 60_000, {
  onLimit: (req, res) => res.status(429).render('admin/login', { error: 'Too many sign-in attempts. Please wait 15 minutes.', email: '', next: '/admin', needsSetup: false }),
});

router.post('/login', loginLimiter, (req, res) => {
  const email = clean(req.body.email, { max: 254 }).toLowerCase();
  const result = auth.authenticate(email, String(req.body.password || ''));
  if (!result.ok) {
    if (result.user) audit.log({ ip: req.ip, admin: { id: result.user.id, email: result.user.email } }, result.reason === 'locked' ? 'auth.locked' : 'auth.failed');
    const error = result.reason === 'locked' ? 'This account is temporarily locked after repeated failed attempts. Try again in 15 minutes.' : 'Incorrect email or password.';
    return res.status(401).render('admin/login', { error, email, next: safeNext(req.body.next), needsSetup: false });
  }
  // Fresh session on every login (prevents fixation); old cookie is replaced.
  auth.destroySession(req.cookies[COOKIE]);
  const { token, expires } = auth.createSession(result.user.id, req);
  res.cookie(COOKIE, token, cookieOptions(new Date(expires)));
  req.admin = { id: result.user.id, email: result.user.email };
  audit.log(req, 'auth.login');
  return res.redirect(303, safeNext(req.body.next));
});

router.post('/logout', (req, res) => {
  if (req.admin) audit.log(req, 'auth.logout');
  auth.destroySession(req.cookies[COOKIE]);
  res.clearCookie(COOKIE, { path: '/admin' });
  res.redirect(303, '/admin/login');
});

router.use(requireAdmin);

// ── Overview ──
router.get('/', (req, res) => {
  const r = analytics.range(req.query);
  const o = analytics.overview(r);
  const f = analytics.funnel(r);
  const d = db.get();
  const sampleFilter = r.includeSample ? '' : ' AND is_sample = 0';
  res.render('admin/overview', {
    title: 'Overview', r, o, funnel: f, rates: analytics.keyRates(o, f), daily: analytics.daily(r),
    recentApps: d.prepare(`SELECT id, full_name, business_name, monthly_revenue, qualification_status, pipeline_stage, created_at, is_sample FROM applications WHERE 1=1${sampleFilter} ORDER BY created_at DESC LIMIT 6`).all(),
    upcoming: d.prepare(`SELECT b.*, a.full_name, a.id AS app_id FROM bookings b LEFT JOIN applications a ON a.id = b.application_id WHERE b.status = 'scheduled' AND (b.start_time IS NULL OR b.start_time >= ?)${sampleFilter.replace('is_sample', 'b.is_sample')} ORDER BY b.start_time LIMIT 5`).all(new Date().toISOString()),
    hasSample: !!d.prepare('SELECT 1 FROM leads WHERE is_sample = 1 UNION SELECT 1 FROM applications WHERE is_sample = 1 LIMIT 1').get(),
    setup: setupChecklist(),
  });
});

function setupChecklist() {
  const items = [
    { label: 'Email sender address configured', done: !!settings.get('sender.from_email'), href: '/admin/settings#sender' },
    { label: 'Email provider connected (not “log”)', done: (process.env.EMAIL_PROVIDER || settings.get('email.provider')) !== 'log', href: '/admin/integrations#email' },
    { label: 'Real lead magnet PDF uploaded', done: !!settings.get('leadmagnet.media_id'), href: '/admin/funnel/media' },
    { label: 'Booking provider connected', done: appsSvc.bookingAvailable(), href: '/admin/integrations#booking' },
    { label: 'Hero photograph uploaded', done: !!require('../../services/content').image('landing.hero.image'), href: '/admin/funnel/content/landing' },
    { label: 'Privacy policy controller details completed', done: !!settings.get('privacy.controller_name') && !!settings.get('privacy.contact_email'), href: '/admin/settings#privacy' },
    { label: 'Business postal address for email footer', done: !!settings.get('brand.business_address'), href: '/admin/settings#brand' },
    { label: 'Placeholders hidden for launch', done: !settings.bool('display.show_placeholders'), href: '/admin/settings#display' },
  ];
  return { items, done: items.filter((i) => i.done).length };
}

// ── Analytics ──
router.get('/analytics', (req, res) => {
  const r = analytics.range(req.query);
  const o = analytics.overview(r);
  const f = analytics.funnel(r);
  res.render('admin/analytics', {
    title: 'Funnel analytics', r, o, funnel: f, rates: analytics.keyRates(o, f), daily: analytics.daily(r), sources: analytics.sources(r), campaigns: analytics.campaigns(r),
    deliveries: analytics.serverDeliveries(),
    recentEvents: db.get().prepare(`SELECT event_name, page, label, utm_source, created_at FROM tracking_events WHERE 1=1${r.includeSample ? '' : ' AND is_sample = 0'} ORDER BY id DESC LIMIT 40`).all(),
  });
});

// ── Audit log ──
router.get('/audit', requirePermission('settings'), (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const rows = db.get().prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100 OFFSET ?').all((page - 1) * 100);
  res.render('admin/audit', { title: 'Audit log', rows, page });
});

// ── Account ──
router.get('/account', (req, res) => {
  const sessions = db.get().prepare('SELECT id, created_at, last_seen_at, user_agent, expires_at FROM admin_sessions WHERE user_id = ? ORDER BY last_seen_at DESC').all(req.admin.id);
  res.render('admin/account', { title: 'My account', sessions, user: db.get().prepare('SELECT * FROM admin_users WHERE id = ?').get(req.admin.id) });
});

router.post('/account/profile', (req, res) => {
  const name = clean(req.body.name, { max: 80 });
  if (!name) {
    res.flash('error', 'Name is required.');
    return res.redirect(303, '/admin/account');
  }
  db.get().prepare('UPDATE admin_users SET name = ?, updated_at = ? WHERE id = ?').run(name, db.now(), req.admin.id);
  audit.log(req, 'account.profile');
  res.flash('success', 'Profile updated.');
  res.redirect(303, '/admin/account');
});

router.post('/account/password', limiter('pw', 10, 15 * 60_000), (req, res) => {
  const user = db.get().prepare('SELECT * FROM admin_users WHERE id = ?').get(req.admin.id);
  const check = auth.authenticate(user.email, String(req.body.current_password || ''));
  if (!check.ok) {
    res.flash('error', 'Your current password is incorrect.');
    return res.redirect(303, '/admin/account');
  }
  if (req.body.new_password !== req.body.confirm_password) {
    res.flash('error', 'The new passwords do not match.');
    return res.redirect(303, '/admin/account');
  }
  try {
    auth.setPassword(user.id, String(req.body.new_password || ''));
  } catch (e) {
    res.flash('error', e.message);
    return res.redirect(303, '/admin/account');
  }
  audit.log(req, 'account.password_changed');
  // setPassword revoked all sessions; issue a new one for this browser.
  const { token, expires } = auth.createSession(user.id, req);
  res.cookie(COOKIE, token, cookieOptions(new Date(expires)));
  res.flash('success', 'Password changed. All other sessions were signed out.');
  res.redirect(303, '/admin/account');
});

router.post('/account/sessions/revoke', (req, res) => {
  const current = require('../../lib/crypto').sha256(req.cookies[COOKIE]);
  db.get().prepare('DELETE FROM admin_sessions WHERE user_id = ? AND id != ?').run(req.admin.id, current);
  audit.log(req, 'account.sessions_revoked');
  res.flash('success', 'All other sessions have been signed out.');
  res.redirect(303, '/admin/account');
});

// ── Users & permissions (owner only) ──
router.get('/users', requirePermission('users'), (req, res) => {
  const users = db.get().prepare('SELECT id, email, name, role, is_active, last_login_at, created_at, locked_until FROM admin_users ORDER BY created_at').all();
  res.render('admin/users', { title: 'Users & permissions', users, roles: auth.ROLES, permissions: auth.PERMISSIONS });
});

router.post('/users', requirePermission('users'), (req, res) => {
  const email = clean(req.body.email, { max: 254 }).toLowerCase();
  const name = clean(req.body.name, { max: 80 });
  const role = auth.ROLES.includes(req.body.role) ? req.body.role : 'viewer';
  if (!isEmail(email) || !name) {
    res.flash('error', 'Please provide a name and a valid email.');
    return res.redirect(303, '/admin/users');
  }
  try {
    const id = auth.createUser({ email, name, password: String(req.body.password || ''), role });
    audit.log(req, 'user.created', 'admin_user', id, { email, role });
    res.flash('success', `User ${email} created. Share the temporary password securely and ask them to change it.`);
  } catch (e) {
    res.flash('error', /UNIQUE/.test(e.message) ? 'A user with that email already exists.' : e.message);
  }
  res.redirect(303, '/admin/users');
});

router.post('/users/:id', requirePermission('users'), (req, res) => {
  const id = Number(req.params.id);
  const d = db.get();
  const user = d.prepare('SELECT * FROM admin_users WHERE id = ?').get(id);
  if (!user) return res.redirect(303, '/admin/users');
  const role = auth.ROLES.includes(req.body.role) ? req.body.role : user.role;
  const active = req.body.is_active === '1' ? 1 : 0;
  const owners = d.prepare(`SELECT COUNT(*) n FROM admin_users WHERE role = 'owner' AND is_active = 1 AND id != ?`).get(id).n;
  if (user.role === 'owner' && (role !== 'owner' || !active) && owners === 0) {
    res.flash('error', 'There must always be at least one active owner.');
    return res.redirect(303, '/admin/users');
  }
  d.prepare('UPDATE admin_users SET role = ?, is_active = ?, updated_at = ? WHERE id = ?').run(role, active, db.now(), id);
  if (!active) d.prepare('DELETE FROM admin_sessions WHERE user_id = ?').run(id);
  if (req.body.new_password) {
    try {
      auth.setPassword(id, String(req.body.new_password));
      audit.log(req, 'user.password_reset', 'admin_user', id);
    } catch (e) {
      res.flash('error', e.message);
      return res.redirect(303, '/admin/users');
    }
  }
  audit.log(req, 'user.updated', 'admin_user', id, { role, active });
  res.flash('success', 'User updated.');
  res.redirect(303, '/admin/users');
});

// ── Sample data ──
router.post('/sample-data/delete', requirePermission('erase'), (req, res) => {
  const d = db.get();
  d.transaction(() => {
    d.prepare('DELETE FROM tracking_events WHERE is_sample = 1').run();
    d.prepare('DELETE FROM email_sends WHERE is_sample = 1').run();
    d.prepare('DELETE FROM bookings WHERE is_sample = 1').run();
    d.prepare(`DELETE FROM notes WHERE (entity_type = 'application' AND entity_id IN (SELECT id FROM applications WHERE is_sample = 1)) OR (entity_type = 'lead' AND entity_id IN (SELECT id FROM leads WHERE is_sample = 1))`).run();
    d.prepare('DELETE FROM applications WHERE is_sample = 1').run();
    d.prepare('DELETE FROM leads WHERE is_sample = 1').run();
  })();
  audit.log(req, 'sample_data.deleted');
  res.flash('success', 'All sample data has been deleted.');
  res.redirect(303, '/admin');
});

router.use(require('./records'));
router.use('/emails', require('./emails'));
router.use('/funnel', require('./funnel'));
router.use(require('./config'));

module.exports = router;
