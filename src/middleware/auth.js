'use strict';
const config = require('../config');
const auth = require('../services/auth');

const COOKIE = 'sk_admin';

function cookieOptions(expires) {
  return { httpOnly: true, sameSite: 'strict', secure: config.isProd, path: '/admin', expires };
}

/** Loads the admin user from the session cookie (if any) into req.admin. */
function loadAdmin(req, res, next) {
  const session = auth.getSession(req.cookies[COOKIE]);
  if (session) {
    req.admin = { id: session.id, email: session.email, name: session.name, role: session.role };
    res.locals.admin = req.admin;
    res.locals.can = (perm) => auth.can(req.admin, perm);
  } else {
    res.locals.can = () => false;
  }
  next();
}

function requireAdmin(req, res, next) {
  if (req.admin) return next();
  if (req.method === 'GET') return res.redirect(`/admin/login?next=${encodeURIComponent(req.originalUrl)}`);
  return res.status(401).send('Authentication required');
}

function requirePermission(permission) {
  return (req, res, next) => {
    if (auth.can(req.admin, permission)) return next();
    const err = new Error('You do not have permission to perform this action.');
    err.status = 403;
    return next(err);
  };
}

module.exports = { COOKIE, cookieOptions, loadAdmin, requireAdmin, requirePermission };
