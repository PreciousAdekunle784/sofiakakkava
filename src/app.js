'use strict';
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const config = require('./config');
const { baseHelmet, contentSecurityPolicy, csrf, sameOrigin } = require('./middleware/security');
const { loadAdmin } = require('./middleware/auth');
const { locals } = require('./middleware/locals');

const ASSET_VERSION = Date.now().toString(36);
// Endpoints that legitimately receive POSTs without a CSRF token:
// the analytics beacon (navigator.sendBeacon) and RFC 8058 one-click unsubscribe from mail clients.
const CSRF_EXEMPT = [/^\/t$/, /^\/unsubscribe\/[^/]+$/];

function createApp() {
  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));
  app.disable('x-powered-by');

  app.use(baseHelmet());
  app.use('/fonts', express.static(path.join(config.root, 'public', 'fonts'), { maxAge: '365d', immutable: true }));
  app.use(express.static(path.join(config.root, 'public'), { index: false, maxAge: config.isProd ? '7d' : 0 }));
  app.use(cookieParser());

  // Raw-body webhooks and cron run before body parsing / CSRF.
  app.use(require('./routes/webhooks'));

  app.use(express.urlencoded({ extended: true, limit: '300kb', parameterLimit: 3000 }));
  app.use(express.json({ limit: '50kb' }));
  app.use(express.text({ type: 'text/plain', limit: '10kb' }));

  app.use(contentSecurityPolicy());
  app.use(sameOrigin());
  const csrfMw = csrf();
  app.use((req, res, next) => (CSRF_EXEMPT.some((re) => re.test(req.path)) && req.method === 'POST' && !req.body._csrf ? next() : csrfMw(req, res, next)));
  app.use((req, res, next) => {
    res.locals.v = ASSET_VERSION;
    next();
  });
  app.use(locals);

  app.use(require('./routes/public'));
  app.use('/admin', loadAdmin, require('./routes/admin'));

  app.use((req, res) => {
    res.status(404);
    if (req.path.startsWith('/admin') && req.admin) return res.render('admin/not-found', { title: 'Not found' });
    return res.render('pages/message', { meta: { title: 'Page not found | Sofia Kakkava', noindex: true }, eyebrow: '404', headline: 'This page doesn’t exist.', body: 'The link may be outdated. Start from the framework, or explore how Sofia works with established businesses.', cta: { href: '/', label: 'Go to the homepage' } });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500 && !config.isTest) console.error('[error]', req.method, req.originalUrl, err); // eslint-disable-line no-console
    if (res.headersSent) return undefined;
    res.status(status);
    const message = status >= 500 ? 'Something went wrong on our side. Please try again in a moment.' : err.expose === false ? 'Request could not be processed.' : err.message;
    if ((req.get('accept') || '').includes('application/json')) return res.json({ ok: false, message });
    if (req.path.startsWith('/admin') && req.admin) return res.render('admin/error', { title: 'Error', message, status });
    return res.render('pages/message', { meta: { title: 'Error | Sofia Kakkava', noindex: true }, eyebrow: `Error ${status}`, headline: status === 403 ? 'This request could not be verified.' : 'Something went wrong.', body: message, cta: { href: req.path.startsWith('/admin') ? '/admin' : '/', label: 'Return' } });
  });

  return app;
}

module.exports = { createApp };
