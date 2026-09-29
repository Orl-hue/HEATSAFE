const crypto = require('crypto');
const { sensorIdentity } = require('./sensorCredentials');

function clientIp(req) {
  if (process.env.TRUST_PROXY === '1') {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
      return forwarded.split(',')[0].trim();
    }
  }
  return req.socket?.remoteAddress || 'unknown';
}

function createRateLimiter({ max, windowMs }) {
  const entries = new Map();
  return function consume(key) {
    if (require('./appStorage').storageMode() === 'postgres') {
      return require('./authLimits').consumeAuthLimit(`request:${max}:${windowMs}`, key, { max, windowMs });
    }
    const now = Date.now();
    if (entries.size >= 5000) {
      for (const [entryKey, value] of entries) {
        if (value.resetAt <= now) entries.delete(entryKey);
      }
      // Do not evict active limits: reject new identities until space is available.
      if (entries.size >= 5000 && !entries.has(key)) return { allowed: false, retryAfter: Math.ceil(windowMs / 1000) };
    }
    const current = entries.get(key);
    if (!current || current.resetAt <= now) {
      entries.set(key, { count: 1, resetAt: now + windowMs });
      return { allowed: true, retryAfter: 0 };
    }
    current.count += 1;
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
  return Boolean(sensorIdentity(extractApiKey(req)));
}

function sensorMayWriteNode(req, nodeId) {
  const identity = sensorIdentity(extractApiKey(req));
  return identity === '*' || (identity !== null && identity === nodeId);
}

module.exports = { clientIp, createRateLimiter, hasValidSensorKey, safeEqualText, sensorMayWriteNode };
