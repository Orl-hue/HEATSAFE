const crypto = require('node:crypto');
const IDLE_MS = 30 * 60000;

// Deliberately process-local: restart invalidates sessions rather than reviving an
// expired cookie. Polling reads do not extend activity. Single-instance deployment.
function createSessionActivity({ idleMs = IDLE_MS, maximum = 5000 } = {}) {
  const entries = new Map();
  const expired = (e, now) => e.expiresAt <= now || e.lastActive + idleMs <= now;
  return {
    create(expiresAt, now = Date.now()) {
      for (const [id, entry] of entries) if (expired(entry, now)) entries.delete(id);
      if (entries.size >= maximum) throw new Error('Session capacity reached. Try again later.');
      const id = crypto.randomBytes(32).toString('base64url');
      entries.set(id, { expiresAt, lastActive: now });
      return id;
    },
    read(id, touch = false, now = Date.now()) {
      const entry = entries.get(id);
      if (!entry) return null;
      if (expired(entry, now)) { entries.delete(id); return null; }
      if (touch) entry.lastActive = now;
      return Math.min(entry.expiresAt, entry.lastActive + idleMs);
    },
  };
}
module.exports = { createSessionActivity, IDLE_MS };
