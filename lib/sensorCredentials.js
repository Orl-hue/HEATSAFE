const crypto = require('node:crypto');
const digest = value => crypto.createHash('sha256').update(value).digest('hex');

function sensorRegistry() {
  const raw = process.env.SENSOR_KEY_HASHES;
  if (!raw) return null;
  let registry;
  try { registry = JSON.parse(raw); } catch { throw new Error('SENSOR_KEY_HASHES must be a JSON object of node IDs to SHA-256 key hashes'); }
  if (!registry || typeof registry !== 'object' || Array.isArray(registry)) throw new Error('Invalid SENSOR_KEY_HASHES');
  const entries = Object.entries(registry);
  if (entries.length < 1 || entries.length > 500 || entries.some(([id, hash]) =>
    !/^[A-Za-z0-9_-]{1,64}$/.test(id) || typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash))) {
    throw new Error('SENSOR_KEY_HASHES requires 1–500 valid node IDs and lowercase SHA-256 hashes');
  }
  const hashes = entries.map(([, hash]) => hash);
  if (new Set(hashes).size !== hashes.length) throw new Error('Every node needs a unique sensor key');
  if ([process.env.SESSION_SECRET, process.env.BACKUP_KEY, process.env.SENSOR_API_KEY].filter(Boolean).some(secret => hashes.includes(digest(secret)))) {
    throw new Error('Do not reuse session, backup or legacy sensor secrets for node keys');
  }
  return entries;
}

function sensorIdentity(key) {
  if (typeof key !== 'string' || key.length < 32 || key.length > 256) return null;
  const registry = sensorRegistry();
  if (registry) {
    const supplied = Buffer.from(digest(key), 'hex');
    return registry.find(([, hash]) => crypto.timingSafeEqual(supplied, Buffer.from(hash, 'hex')))?.[0] || null;
  }
  // Legacy shared keys remain a local-development compatibility option only.
  if (process.env.NODE_ENV === 'production') return null;
  const expected = process.env.SENSOR_API_KEY;
  return expected && crypto.timingSafeEqual(Buffer.from(digest(key), 'hex'), Buffer.from(digest(expected), 'hex')) ? '*' : null;
}
module.exports = { sensorRegistry, sensorIdentity };
