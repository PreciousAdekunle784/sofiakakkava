'use strict';
const crypto = require('crypto');
const config = require('../config');

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function publicId(prefix = '') {
  return prefix + crypto.randomBytes(12).toString('base64url');
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function hmac(value, secret = config.sessionSecret) {
  return crypto.createHmac('sha256', secret).update(String(value)).digest('base64url');
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

/** Signed, tamper-proof token: "<payload>.<sig>". Payload is base64url JSON. */
function sign(payload, purpose) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${hmac(`${purpose}:${body}`)}`;
}
function verify(token, purpose, maxAgeMs) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!safeEqual(hmac(`${purpose}:${body}`), sig)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (maxAgeMs && data.t && Date.now() - data.t > maxAgeMs) return null;
    return data;
  } catch {
    return null;
  }
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, SCRYPT_PARAMS);
  return `scrypt$${SCRYPT_PARAMS.N}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function verifyPassword(password, stored) {
  try {
    const [algo, n, saltB64, hashB64] = String(stored).split('$');
    if (algo !== 'scrypt') return false;
    const expected = Buffer.from(hashB64, 'base64');
    const actual = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length, { ...SCRYPT_PARAMS, N: Number(n) });
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function encKey() {
  const k = config.encryptionKey;
  return /^[0-9a-f]{64}$/i.test(k) ? Buffer.from(k, 'hex') : crypto.createHash('sha256').update(k).digest();
}

/** AES-256-GCM encryption for integration credentials stored at rest. */
function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return `v1:${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${enc.toString('base64')}`;
}
function decrypt(payload) {
  if (!payload || !String(payload).startsWith('v1:')) return '';
  try {
    const [, ivB64, tagB64, dataB64] = String(payload).split(':');
    const decipher = crypto.createDecipheriv('aes-256-gcm', encKey(), Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

function hashIp(ip) {
  if (!ip) return null;
  return sha256(`${config.ipHashSalt}:${ip}`).slice(0, 32);
}

module.exports = { randomToken, publicId, sha256, hmac, safeEqual, sign, verify, hashPassword, verifyPassword, encrypt, decrypt, hashIp };
