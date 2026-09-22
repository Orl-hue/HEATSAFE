// Single-process durable account limits. No passwords, IPs or raw usernames stored.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { dataDirectory } = require('./runtimeConfig');
const storage = require('./appStorage');

function consumeAuthLimit(kind, identity, { max = 5, windowMs = 15 * 60000, now = Date.now(), directory = dataDirectory() } = {}) {
  const file = path.join(directory, 'auth-limits.json');
  const key = crypto.createHash('sha256').update(`${kind}:${identity}`).digest('hex');
  let entries = [];
  const postgres = storage.storageMode() === 'postgres';
  if (postgres) entries = storage.readDocument('auth-limits');
  else if (fs.existsSync(file)) {
    if (fs.statSync(file).size > 1024 * 1024) throw new Error('Authentication limits unavailable');
    entries = JSON.parse(fs.readFileSync(file, 'utf8'));
  }
    if (!Array.isArray(entries) || entries.length > 5000 || entries.some(e =>
      !e || !/^[a-f0-9]{64}$/.test(e.key) || !Number.isSafeInteger(e.count) || e.count < 1 || !Number.isFinite(e.resetAt))) {
      throw new Error('Authentication limits unavailable');
    }
  entries = entries.filter(e => e.resetAt > now);
  let entry = entries.find(e => e.key === key);
  if (!entry && entries.length >= 5000) return { allowed: false, retryAfter: Math.ceil(windowMs / 1000) };
  if (entry && entry.count >= max) return { allowed: false, retryAfter: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  if (!entry) { entry = { key, count: 0, resetAt: now + windowMs }; entries.push(entry); }
  entry.count++;
  if (postgres) {
    storage.writeDocument('auth-limits', entries);
    return { allowed: true, retryAfter: 0 };
  }
  fs.mkdirSync(directory, { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(entries), { mode: 0o600, flush: true });
  fs.renameSync(temporary, file);
  return { allowed: true, retryAfter: 0 };
}
module.exports = { consumeAuthLimit };
