const crypto = require('crypto');

function clientIp(req) {
  if (process.env.TRUST_PROXY === '1') {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
      return forwarded.split(',')[0].trim();
    }
  }
  return req.socket.remoteAddress || 'unknown';
}

function createRateLimiter({ max, windowMs }) {
  const entries = new Map();
  return function consume(key) {
    const now = Date.now();
    const current = entries.get(key);
    if (!current || current.resetAt <= now) {
      entries.set(key, { count: 1, resetAt: now + windowMs });
      return { allowed: true, retryAfter: 0 };
    }
    current.count += 1;
    if (entries.size > 5000) {
      for (const [entryKey, value] of entries) {
        if (value.resetAt <= now) entries.delete(entryKey);
      }
    }
    return {
      allowed: current.count <= max,
      retryAfter: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
    };
  };
}

function extractApiKey(req) {
  const explicit = req.headers['x-api-key'];
  if (typeof explicit === 'string') return explicit;
  const authorization = req.headers.authorization;
  if (typeof authorization === 'string' && authorization.startsWith('Bearer ')) {
    return authorization.slice(7);
  }
  return '';
}

function safeEqualText(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function hasValidSensorKey(req) {
  const expected = process.env.SENSOR_API_KEY || 'dev-sensor-key-change-me';
  return safeEqualText(extractApiKey(req), expected);
}

module.exports = { clientIp, createRateLimiter, hasValidSensorKey, safeEqualText };
