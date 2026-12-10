'use strict';
/**
 * In-memory sliding-window rate limiter. Suitable for a single-instance deployment.
 * For horizontally scaled deployments, swap the store for Redis (see docs/DEPLOYMENT.md).
 */
const buckets = new Map();

function hit(key, limit, windowMs) {
  const nowMs = Date.now();
  const arr = (buckets.get(key) || []).filter((t) => nowMs - t < windowMs);
  arr.push(nowMs);
  buckets.set(key, arr);
  return { allowed: arr.length <= limit, remaining: Math.max(0, limit - arr.length), retryAfter: Math.ceil((windowMs - (nowMs - arr[0])) / 1000) };
}

function reset() {
  buckets.clear();
}

// Periodic cleanup so memory stays bounded.
setInterval(() => {
  const nowMs = Date.now();
  for (const [k, arr] of buckets) {
    if (!arr.length || nowMs - arr[arr.length - 1] > 3600_000) buckets.delete(k);
  }
}, 600_000).unref();

/**
 * Express middleware factory.
 * @param {string} name bucket name
 * @param {number} limit max hits per window
 * @param {number} windowMs window length
 */
function limiter(name, limit, windowMs, { onLimit } = {}) {
  return (req, res, next) => {
    if (process.env.DISABLE_RATE_LIMIT === 'true' && process.env.NODE_ENV !== 'production') return next();
    const r = hit(`${name}:${req.ip}`, limit, windowMs);
    if (r.allowed) return next();
    res.set('Retry-After', String(r.retryAfter));
    if (onLimit) return onLimit(req, res);
    return res.status(429).type('text').send('Too many requests. Please wait a moment and try again.');
  };
}

module.exports = { hit, limiter, reset };
