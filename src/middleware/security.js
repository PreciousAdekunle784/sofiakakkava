'use strict';
const crypto = require('crypto');
const helmet = require('helmet');
const config = require('../config');
const settings = require('../services/settings');
const { hmac, safeEqual, randomToken } = require('../lib/crypto');

/** Per-request CSP nonce + a Content-Security-Policy that only allows integrations that are switched on. */
function contentSecurityPolicy() {
  return (req, res, next) => {
    res.locals.nonce = crypto.randomBytes(16).toString('base64');
    const t = settings.publicConfig().tracking;
    const isAdmin = req.path.startsWith('/admin');
    const script = ["'self'", `'nonce-${res.locals.nonce}'`];
    const connect = ["'self'"];
    const img = ["'self'", 'data:'];
    const frame = isAdmin ? ["'self'"] : []; // admin: sandboxed email previews
    if (!isAdmin) {
      if (t.gtmId || t.ga4Id) {
        script.push('https://www.googletagmanager.com');
        connect.push('https://*.google-analytics.com', 'https://*.analytics.google.com', 'https://www.googletagmanager.com');
        img.push('https://*.google-analytics.com', 'https://www.googletagmanager.com');
      }
      if (t.metaPixelId) {
        script.push('https://connect.facebook.net');
        connect.push('https://www.facebook.com', 'https://connect.facebook.net');
        img.push('https://www.facebook.com');
      }
      if (settings.get('booking.provider') === 'calendly') {
        script.push('https://assets.calendly.com');
        frame.push('https://calendly.com', 'https://*.calendly.com');
      }
      if (settings.get('spam.turnstile_site_key')) {
        script.push('https://challenges.cloudflare.com');
        frame.push('https://challenges.cloudflare.com');
      }
    }
    const directives = {
      defaultSrc: ["'self'"],
      scriptSrc: script,
      styleSrc: ["'self'", "'unsafe-inline'", ...(isAdmin ? [] : ['https://assets.calendly.com'])],
      imgSrc: img,
      fontSrc: ["'self'"],
      connectSrc: connect,
      frameSrc: frame.length ? frame : ["'none'"],
      frameAncestors: ["'self'"],
      formAction: ["'self'"],
      baseUri: ["'self'"],
      objectSrc: ["'none'"],
      upgradeInsecureRequests: config.isProd ? [] : null,
    };
    if (!config.isProd) delete directives.upgradeInsecureRequests;
    helmet.contentSecurityPolicy({ directives })(req, res, next);
  };
}

function baseHelmet() {
  return helmet({
    contentSecurityPolicy: false, // set per request above
    crossOriginEmbedderPolicy: false,
    hsts: config.isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  });
}

/**
 * CSRF protection (signed double-submit). A random per-browser value lives in an httpOnly cookie;
 * forms carry HMAC(cookie). Every state-changing request must present the matching token.
 */
const CSRF_COOKIE = 'sk_csrf';
function csrf() {
  return (req, res, next) => {
    let secret = req.cookies[CSRF_COOKIE];
    if (!secret || !/^[\w-]{20,64}$/.test(secret)) {
      secret = randomToken(24);
      res.cookie(CSRF_COOKIE, secret, { httpOnly: true, sameSite: 'lax', secure: config.isProd, path: '/' });
    }
    const token = hmac(`csrf:${secret}`);
    res.locals.csrfToken = token;
    req.csrfToken = token;
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    // Multipart bodies are parsed later by multer; those routes must call verifyCsrfAfterUpload.
    if (req.is('multipart/form-data')) {
      req.csrfDeferred = true;
      return next();
    }
    return checkToken(req, next);
  };
}

function checkToken(req, next) {
  const sent = (req.body && req.body._csrf) || req.get('x-csrf-token') || '';
  if (sent && safeEqual(sent, req.csrfToken)) return next();
  const err = new Error('Your session expired. Please refresh the page and try again.');
  err.status = 403;
  err.code = 'CSRF';
  return next(err);
}

/** Use directly after multer on multipart routes. */
function verifyCsrfAfterUpload(req, res, next) {
  return checkToken(req, next);
}

/** Rejects cross-site POSTs by Origin header as a second layer (browsers always send Origin on POST). */
function sameOrigin() {
  const allowed = new URL(config.baseUrl).host;
  return (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('origin');
    if (!origin) return next();
    try {
      const host = new URL(origin).host;
      if (host === allowed || host === req.get('host')) return next();
    } catch {
      /* fallthrough */
    }
    const err = new Error('Cross-origin request blocked.');
    err.status = 403;
    return next(err);
  };
}

module.exports = { contentSecurityPolicy, baseHelmet, csrf, sameOrigin, verifyCsrfAfterUpload };
