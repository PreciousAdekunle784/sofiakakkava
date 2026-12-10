'use strict';
/**
 * Admin users, password hashing (scrypt), lockout and server-side sessions.
 * Session tokens are random 256-bit values; only their SHA-256 is stored.
 */
const db = require('../db');
const config = require('../config');
const { randomToken, sha256, hashPassword, verifyPassword, hashIp } = require('../lib/crypto');

const ROLES = ['owner', 'admin', 'editor', 'viewer'];
const ROLE_LABELS = { owner: 'Owner', admin: 'Administrator', editor: 'Editor', viewer: 'Viewer (read-only)' };

/**
 * Permission matrix.
 *  viewer: read dashboards, leads, applications, bookings, emails, content
 *  editor: + edit content, emails, testimonials; add notes; change application/lead status
 *  admin : + export data, erase data, integrations, settings
 *  owner : + manage admin users
 */
const PERMISSIONS = {
  'read': ['owner', 'admin', 'editor', 'viewer'],
  'edit_content': ['owner', 'admin', 'editor'],
  'edit_emails': ['owner', 'admin', 'editor'],
  'manage_records': ['owner', 'admin', 'editor'],
  'contact': ['owner', 'admin', 'editor'],
  'export': ['owner', 'admin'],
  'erase': ['owner', 'admin'],
  'integrations': ['owner', 'admin'],
  'settings': ['owner', 'admin'],
  'users': ['owner'],
};

function can(user, permission) {
  return !!user && (PERMISSIONS[permission] || []).includes(user.role);
}

const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

function validatePassword(pw) {
  if (typeof pw !== 'string' || pw.length < 12) return 'Password must be at least 12 characters.';
  if (pw.length > 200) return 'Password is too long.';
  if (!/[a-z]/i.test(pw) || !/\d|[^a-z0-9]/i.test(pw)) return 'Use a mix of letters and numbers or symbols.';
  return null;
}

function createUser({ email, name, password, role = 'viewer' }) {
  const err = validatePassword(password);
  if (err) throw new Error(err);
  if (!ROLES.includes(role)) throw new Error('Invalid role');
  const now = db.now();
  const r = db
    .get()
    .prepare('INSERT INTO admin_users (email, name, password_hash, role, is_active, password_changed_at, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)')
    .run(String(email).toLowerCase().trim(), name, hashPassword(password), role, now, now, now);
  return r.lastInsertRowid;
}

function setPassword(userId, password) {
  const err = validatePassword(password);
  if (err) throw new Error(err);
  const now = db.now();
  db.get().prepare('UPDATE admin_users SET password_hash = ?, password_changed_at = ?, failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?').run(hashPassword(password), now, now, userId);
  db.get().prepare('DELETE FROM admin_sessions WHERE user_id = ?').run(userId);
}

// Constant-time-ish login: always run a hash comparison, even for unknown emails.
const DUMMY_HASH = hashPassword('dummy-password-for-timing-0');

function authenticate(email, password) {
  const d = db.get();
  const user = d.prepare('SELECT * FROM admin_users WHERE email = ?').get(String(email || '').toLowerCase().trim());
  if (!user) {
    verifyPassword(String(password || ''), DUMMY_HASH);
    return { ok: false, reason: 'invalid' };
  }
  if (!user.is_active) return { ok: false, reason: 'invalid' };
  if (user.locked_until && new Date(user.locked_until) > new Date()) return { ok: false, reason: 'locked' };
  if (!verifyPassword(String(password || ''), user.password_hash)) {
    const attempts = user.failed_attempts + 1;
    const lock = attempts >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null;
    d.prepare('UPDATE admin_users SET failed_attempts = ?, locked_until = ? WHERE id = ?').run(lock ? 0 : attempts, lock, user.id);
    return { ok: false, reason: lock ? 'locked' : 'invalid', user };
  }
  d.prepare('UPDATE admin_users SET failed_attempts = 0, locked_until = NULL, last_login_at = ? WHERE id = ?').run(db.now(), user.id);
  return { ok: true, user };
}

function createSession(userId, req) {
  const token = randomToken(32);
  const nowIso = db.now();
  const expires = new Date(Date.now() + config.sessionTtlHours * 3600_000).toISOString();
  db.get()
    .prepare('INSERT INTO admin_sessions (id, user_id, created_at, expires_at, last_seen_at, ip_hash, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(sha256(token), userId, nowIso, expires, nowIso, hashIp(req.ip), String(req.get('user-agent') || '').slice(0, 200));
  return { token, expires };
}

function getSession(token) {
  if (!token || typeof token !== 'string' || token.length > 100) return null;
  const d = db.get();
  const row = d
    .prepare(`SELECT s.id AS session_id, s.expires_at, s.last_seen_at, u.id, u.email, u.name, u.role, u.is_active
              FROM admin_sessions s JOIN admin_users u ON u.id = s.user_id WHERE s.id = ?`)
    .get(sha256(token));
  if (!row || !row.is_active || new Date(row.expires_at) < new Date()) {
    if (row) d.prepare('DELETE FROM admin_sessions WHERE id = ?').run(row.session_id);
    return null;
  }
  // Touch at most once a minute.
  if (Date.now() - new Date(row.last_seen_at).getTime() > 60_000) d.prepare('UPDATE admin_sessions SET last_seen_at = ? WHERE id = ?').run(db.now(), row.session_id);
  return row;
}

function destroySession(token) {
  if (token) db.get().prepare('DELETE FROM admin_sessions WHERE id = ?').run(sha256(token));
}

function purgeExpiredSessions() {
  db.get().prepare('DELETE FROM admin_sessions WHERE expires_at < ?').run(db.now());
}

function userCount() {
  return db.get().prepare('SELECT COUNT(*) AS n FROM admin_users').get().n;
}

/** Creates the first owner from ADMIN_BOOTSTRAP_* env vars when no admin exists yet. */
function bootstrapOwner() {
  const { email, password, name } = config.bootstrapAdmin;
  if (!email || !password || userCount() > 0) return false;
  createUser({ email, password, name, role: 'owner' });
  // eslint-disable-next-line no-console
  console.log(`[auth] Created owner account for ${email}. Remove ADMIN_BOOTSTRAP_PASSWORD from the environment now.`);
  return true;
}

module.exports = { ROLES, ROLE_LABELS, PERMISSIONS, can, validatePassword, createUser, setPassword, authenticate, createSession, getSession, destroySession, purgeExpiredSessions, userCount, bootstrapOwner };
