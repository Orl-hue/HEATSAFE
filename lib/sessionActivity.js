const crypto = require('node:crypto');
const storage = require('./appStorage');
const IDLE_MS = 30 * 60000;

// PostgreSQL sessions share the same locked transaction as authentication.
// Local file installations retain their process-local, restart-expiring sessions.
function createSessionActivity({ idleMs = IDLE_MS, maximum = 5000 } = {}) {
  const entries = new Map();
  function load() {
    if (storage.storageMode() !== 'postgres') return { entries, save() {} };
    const users = storage.readDocument('users');
    const saved = users.sessions || [];
    if (!Array.isArray(saved) || saved.length > maximum || saved.some(e =>
      !e || !/^[a-f0-9]{64}$/.test(e.id) || !Number.isFinite(e.expiresAt) || !Number.isFinite(e.lastActive))) {
      throw new Error('Session storage is invalid');
    }
    const values = new Map(saved.map(e => [e.id, { expiresAt: e.expiresAt, lastActive: e.lastActive }]));
    return { entries: values, save() {
      users.sessions = [...values].map(([id, entry]) => ({ id, ...entry }));
      storage.writeDocument('users', users);
    } };
  }
  const key = id => crypto.createHash('sha256').update(id).digest('hex');
  const expired = (e, now) => e.expiresAt <= now || e.lastActive + idleMs <= now;
  return {
    create(expiresAt, now = Date.now()) {
      const { entries, save } = load();
      for (const [id, entry] of entries) if (expired(entry, now)) entries.delete(id);
      if (entries.size >= maximum) throw new Error('Session capacity reached. Try again later.');
      const id = crypto.randomBytes(32).toString('base64url');
      entries.set(key(id), { expiresAt, lastActive: now });
      save();
      return id;
    },
    read(id, touch = false, now = Date.now()) {
      if (typeof id !== 'string') return null;
      const { entries, save } = load();
      const entry = entries.get(key(id));
      if (!entry) return null;
      if (expired(entry, now)) { entries.delete(key(id)); save(); return null; }
      if (touch) { entry.lastActive = now; save(); }
      return Math.min(entry.expiresAt, entry.lastActive + idleMs);
    },
  };
}
module.exports = { createSessionActivity, IDLE_MS };
