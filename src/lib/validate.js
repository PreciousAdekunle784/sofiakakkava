'use strict';
/**
 * Small server-side validation & sanitisation toolkit. All user input passes
 * through clean() which trims, normalises unicode and strips control characters.
 * Output is always escaped at render time (EJS <%= %>), so we do not mangle text here.
 */

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const EMAIL = /^[^\s@<>()[\]\\,;:"]{1,64}@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;

function clean(value, { max = 500, multiline = false } = {}) {
  if (value === undefined || value === null) return '';
  let s = String(Array.isArray(value) ? value[0] : value).normalize('NFC').replace(CONTROL, '');
  if (!multiline) s = s.replace(/[\r\n\t]+/g, ' ');
  else s = s.replace(/\r\n?/g, '\n').replace(/\n{4,}/g, '\n\n\n');
  s = s.trim();
  return s.length > max ? s.slice(0, max) : s;
}

function isEmail(v) {
  return typeof v === 'string' && v.length <= 254 && EMAIL.test(v);
}

/** Accepts a URL, a bare domain, or an @handle. Returns a normalised string or '' when invalid. */
function normaliseWebOrHandle(v) {
  const s = clean(v, { max: 200 });
  if (!s) return '';
  if (/^@[A-Za-z0-9._]{1,30}$/.test(s)) return s;
  if (/^(https?:\/\/)?(www\.)?instagram\.com\/[A-Za-z0-9._]{1,30}\/?$/i.test(s)) return s.startsWith('http') ? s : `https://${s}`;
  const candidate = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(candidate);
    if (!['http:', 'https:'].includes(u.protocol)) return '';
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)) return '';
    return u.toString().replace(/\/$/, '');
  } catch {
    return '';
  }
}

/** Only http(s) URLs or site-relative paths are allowed for admin-entered links. */
function safeUrl(v, { allowRelative = true } = {}) {
  const s = clean(v, { max: 2000 });
  if (!s) return '';
  if (allowRelative && /^\/(?!\/)/.test(s)) return s;
  try {
    const u = new URL(s);
    return ['http:', 'https:'].includes(u.protocol) ? u.toString() : '';
  } catch {
    return '';
  }
}

function oneOf(v, options) {
  const s = clean(v, { max: 300 });
  return options.includes(s) ? s : '';
}

/** Collects errors for a schema of { field: { required, max, multiline, type, options, label } }. */
function validateFields(body, schema) {
  const values = {};
  const errors = {};
  for (const [field, rule] of Object.entries(schema)) {
    let v = clean(body[field], { max: rule.max || 500, multiline: !!rule.multiline });
    if (rule.type === 'email') {
      v = v.toLowerCase();
      if (v && !isEmail(v)) errors[field] = 'Please enter a valid email address.';
    } else if (rule.type === 'web') {
      if (v) {
        const n = normaliseWebOrHandle(v);
        if (!n) errors[field] = 'Please enter a valid website or @handle.';
        v = n || v;
      }
    } else if (rule.options) {
      if (v && !rule.options.includes(v)) errors[field] = 'Please choose one of the options.';
    }
    if (rule.min && v && v.length < rule.min) errors[field] = rule.minMessage || `Please add a little more detail (at least ${rule.min} characters).`;
    if (rule.required && !v) errors[field] = rule.message || `${rule.label || 'This field'} is required.`;
    values[field] = v;
  }
  return { values, errors, ok: Object.keys(errors).length === 0 };
}

function toInt(v, def = 0, { min = -Infinity, max = Infinity } = {}) {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
}

module.exports = { clean, isEmail, normaliseWebOrHandle, safeUrl, oneOf, validateFields, toInt };
