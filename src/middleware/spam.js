'use strict';
/**
 * Layered spam protection for public forms:
 *  1. Honeypot field ("company_url") that humans never see.
 *  2. Signed render timestamp — submissions faster than MIN_MS or older than MAX_MS are rejected.
 *  3. Optional Cloudflare Turnstile verification when a secret key is configured.
 * (Rate limiting is applied separately per route.)
 */
const { sign, verify } = require('../lib/crypto');
const settings = require('../services/settings');

const MIN_MS = 2500;
const MAX_MS = 24 * 3600_000;

function formStamp() {
  return sign({ t: Date.now() }, 'form');
}

async function verifyTurnstile(token, ip) {
  const secret = settings.secret('turnstile_secret');
  if (!secret || !settings.get('spam.turnstile_site_key')) return true;
  if (!token) return false;
  try {
    const body = new URLSearchParams({ secret, response: String(token), remoteip: ip || '' });
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body, signal: AbortSignal.timeout(8000) });
    const data = await res.json();
    return !!data.success;
  } catch {
    return false; // fail closed only when Turnstile is configured
  }
}

/** Returns null when the submission looks human, otherwise a reason string. */
async function check(req) {
  if (req.body.company_url) return 'honeypot';
  const stamp = verify(String(req.body._ts || ''), 'form');
  if (!stamp || typeof stamp.t !== 'number') return 'missing-stamp';
  const age = Date.now() - stamp.t;
  if (age < MIN_MS && process.env.NODE_ENV !== 'test') return 'too-fast';
  if (age > MAX_MS) return 'expired';
  if (!(await verifyTurnstile(req.body['cf-turnstile-response'], req.ip))) return 'turnstile';
  return null;
}

module.exports = { formStamp, check, MIN_MS };
