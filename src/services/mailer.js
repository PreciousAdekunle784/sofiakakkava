'use strict';
/**
 * Email transport adapters. Provider is chosen by EMAIL_PROVIDER (env) or the
 * admin setting. Supported: log (development — no delivery), smtp, postmark, resend.
 * Credentials are read server-side only via settings.secret().
 */
const nodemailer = require('nodemailer');
const crypto = require('crypto');
const config = require('../config');
const settings = require('./settings');

const outbox = []; // in-memory record of "log" provider messages (dev/test only)
let smtpTransport = null;
let smtpKey = '';

function provider() {
  return config.integrations.emailProvider || settings.get('email.provider') || 'log';
}

function fromAddress() {
  const name = settings.get('sender.from_name') || settings.get('brand.name');
  const email = settings.get('sender.from_email');
  return { name, email, formatted: email ? `"${name.replace(/"/g, '')}" <${email}>` : '' };
}

function getSmtp() {
  const opts = {
    host: settings.secret('smtp_host'),
    port: parseInt(settings.secret('smtp_port') || '587', 10),
    secure: config.integrations.smtp.secure || settings.secret('smtp_port') === '465',
    auth: settings.secret('smtp_user') ? { user: settings.secret('smtp_user'), pass: settings.secret('smtp_pass') } : undefined,
  };
  const key = JSON.stringify([opts.host, opts.port, opts.secure, opts.auth && opts.auth.user, opts.auth && crypto.createHash('sha256').update(opts.auth.pass || '').digest('hex')]);
  if (!smtpTransport || key !== smtpKey) {
    if (!opts.host) throw new Error('SMTP host is not configured.');
    smtpTransport = nodemailer.createTransport(opts);
    smtpKey = key;
  }
  return smtpTransport;
}

async function postJson(url, headers, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text.slice(0, 300) };
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(data && (data.Message || data.message || data.error || data.raw)) || 'request failed'}`.slice(0, 400));
  return data;
}

/**
 * @param {{to:string, subject:string, html:string, text:string, headers?:object, replyTo?:string, stream?:'broadcast'|'outbound'}} msg
 * @returns {Promise<{provider:string, messageId:string}>}
 */
async function send(msg) {
  const p = provider();
  const from = fromAddress();
  const replyTo = msg.replyTo || settings.get('sender.reply_to') || undefined;
  const headers = msg.headers || {};

  if (p === 'log') {
    const messageId = `log-${crypto.randomBytes(6).toString('hex')}`;
    outbox.push({ ...msg, from: from.formatted || 'unconfigured-sender', messageId, at: new Date().toISOString() });
    if (outbox.length > 200) outbox.shift();
    if (!config.isTest) {
      // eslint-disable-next-line no-console
      console.log(`[mailer:log] → ${msg.to} | ${msg.subject}`);
    }
    return { provider: 'log', messageId };
  }

  if (!from.email) throw new Error('Sender email is not configured (Settings → Email sender).');

  if (p === 'smtp') {
    const info = await getSmtp().sendMail({ from: from.formatted, to: msg.to, subject: msg.subject, html: msg.html, text: msg.text, replyTo, headers });
    return { provider: 'smtp', messageId: info.messageId || '' };
  }

  if (p === 'postmark') {
    const token = settings.secret('postmark_token');
    if (!token) throw new Error('Postmark server token is not configured.');
    const stream = config.integrations.postmarkStream || (msg.stream === 'broadcast' ? 'broadcast' : 'outbound');
    const data = await postJson('https://api.postmarkapp.com/email', { 'X-Postmark-Server-Token': token }, {
      From: from.formatted, To: msg.to, Subject: msg.subject, HtmlBody: msg.html, TextBody: msg.text, ReplyTo: replyTo,
      Headers: Object.entries(headers).map(([Name, Value]) => ({ Name, Value })), MessageStream: stream, TrackOpens: false, TrackLinks: 'None',
    });
    return { provider: 'postmark', messageId: data.MessageID || '' };
  }

  if (p === 'resend') {
    const key = settings.secret('resend_api_key');
    if (!key) throw new Error('Resend API key is not configured.');
    const data = await postJson('https://api.resend.com/emails', { Authorization: `Bearer ${key}` }, {
      from: from.formatted, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text, reply_to: replyTo, headers,
    });
    return { provider: 'resend', messageId: data.id || '' };
  }

  throw new Error(`Unknown email provider "${p}".`);
}

async function verify() {
  const p = provider();
  if (p === 'smtp') {
    await getSmtp().verify();
    return 'SMTP connection verified.';
  }
  return `Provider "${p}" has no connection check — send a test email instead.`;
}

module.exports = { send, verify, provider, fromAddress, outbox };
