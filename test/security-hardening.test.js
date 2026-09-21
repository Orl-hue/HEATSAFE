const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const { consumeAuthLimit } = require('../lib/authLimits');
const { createSessionActivity } = require('../lib/sessionActivity');
const { sensorRegistry, sensorIdentity } = require('../lib/sensorCredentials');
const { sensorMayWriteNode } = require('../lib/security');

function withEnv(values, fn) {
  const previous = Object.fromEntries(Object.keys(values).map(k => [k, process.env[k]]));
  Object.assign(process.env, values);
  const restore = () => Object.entries(previous).forEach(([k, value]) => value === undefined ? delete process.env[k] : process.env[k] = value);
  try {
    const result = fn();
    if (result?.then) return result.finally(restore);
    restore(); return result;
  } catch (error) { restore(); throw error; }
}
const digest = key => crypto.createHash('sha256').update(key).digest('hex');

test('account throttling survives reload, expires, separates actions and stores no raw identity', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'heatsafe-auth-limits-'));
  const options = { directory, now: 1000, max: 2, windowMs: 60000 };
  assert.equal(consumeAuthLimit('login', 'private-account', options).allowed, true);
  delete require.cache[require.resolve('../lib/authLimits')];
  const reloaded = require('../lib/authLimits').consumeAuthLimit;
  assert.equal(reloaded('login', 'private-account', options).allowed, true);
  assert.deepEqual(reloaded('login', 'private-account', options), { allowed: false, retryAfter: 60 });
  assert.equal(reloaded('password-change', 'private-account', options).allowed, true);
  assert.equal(fs.readFileSync(path.join(directory, 'auth-limits.json'), 'utf8').includes('private-account'), false);
  assert.equal(reloaded('login', 'private-account', { ...options, now: 61000 }).allowed, true);
});

test('corrupt or exhausted authentication limits fail closed rather than resetting', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'heatsafe-auth-corruption-'));
  const file = path.join(directory, 'auth-limits.json');
  fs.writeFileSync(file, '{');
  assert.throws(() => consumeAuthLimit('login', 'x', { directory }));
  const entries = Array.from({ length: 5000 }, (_, i) => ({ key: digest(String(i)), count: 1, resetAt: Date.now() + 60000 }));
  fs.writeFileSync(file, JSON.stringify(entries));
  assert.equal(consumeAuthLimit('login', 'x', { directory }).allowed, false);
});

test('server idle sessions expire despite reads, renew only before expiry and never exceed absolute lifetime', () => {
  const store = createSessionActivity({ idleMs: 100, maximum: 1 });
  const id = store.create(1000, 0);
  assert.equal(store.read(id, false, 99), 100);
  assert.equal(store.read(id, true, 100), null);
  assert.equal(store.read(id, true, 101), null);
  const next = store.create(250, 100);
  assert.throws(() => store.create(1000, 110), /capacity/);
  assert.equal(store.read(next, true, 190), 250);
  assert.equal(store.read(next, true, 250), null);
  assert.equal(createSessionActivity().read(next), null, 'restarted process cannot revive old cookies');
});

test('sensor credentials are individually scoped and revoked, including Bearer authentication', () => {
  const keyA = 'a'.repeat(64), keyB = 'b'.repeat(64);
  return withEnv({ SENSOR_KEY_HASHES: JSON.stringify({ 'NODE-A': digest(keyA), 'NODE-B': digest(keyB) }), SENSOR_API_KEY: '', NODE_ENV: 'production' }, () => {
    assert.equal(sensorIdentity(keyA), 'NODE-A');
    assert.equal(sensorIdentity('c'.repeat(64)), null);
    assert.equal(sensorMayWriteNode({ headers: { 'x-api-key': keyA } }, 'NODE-A'), true);
    assert.equal(sensorMayWriteNode({ headers: { authorization: `Bearer ${keyA}` } }, 'NODE-B'), false);
    process.env.SENSOR_KEY_HASHES = JSON.stringify({ 'NODE-B': digest(keyB) });
    assert.equal(sensorIdentity(keyA), null);
    process.env.SENSOR_KEY_HASHES = '';
    process.env.SENSOR_API_KEY = keyA;
    assert.equal(sensorIdentity(keyA), null, 'shared keys cannot authenticate in production');
  });
});

test('malformed, duplicate and reused node-key registries fail closed', () => {
  return withEnv({ SENSOR_KEY_HASHES: '{', SESSION_SECRET: 's'.repeat(64), SENSOR_API_KEY: '' }, () => {
    assert.throws(sensorRegistry);
    for (const registry of [{}, [], { 'NODE-A': 'short' }, { 'NODE-A': digest('x'), 'NODE-B': digest('x') }, { 'NODE-A': digest(process.env.SESSION_SECRET) }]) {
      process.env.SENSOR_KEY_HASHES = JSON.stringify(registry);
      assert.throws(sensorRegistry);
    }
  });
});

test('empty installations no longer create a documented default password', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'heatsafe-no-default-'));
  return withEnv({ DATA_DIR: directory, ADMIN_PASSWORD: '' }, () => {
    assert.throws(() => require('../lib/auth').ensureSeedUser(), /Password/);
    assert.equal(fs.existsSync(path.join(directory, 'users.json')), false);
  });
});

test('production configuration requires scoped sensor keys and rejects the old shared-key-only setup', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'heatsafe-production-config-'));
  return withEnv({ DATA_DIR: directory, NODE_ENV: 'production', ADMIN_USERNAME: 'config-admin', ADMIN_PASSWORD: 'unique-bootstrap-password', SESSION_SECRET: 's'.repeat(64), SENSOR_API_KEY: 'legacy'.repeat(12), SENSOR_KEY_HASHES: '', SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '', GOOGLE_APPLICATION_CREDENTIALS: '' }, () => {
    const { validateRuntimeConfig } = require('../lib/runtimeConfig');
    assert.throws(validateRuntimeConfig, /SENSOR_KEY_HASHES/);
    process.env.SENSOR_KEY_HASHES = JSON.stringify({ 'NODE-A': digest('device-specific-random-fixture-key') });
    assert.equal(validateRuntimeConfig().host, '0.0.0.0');
  });
});

test('HTTP enforces node binding on both ingestion routes, activity CSRF/auth and password throttling', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'heatsafe-hardening-http-'));
  const key = 'node-specific-secret-'.repeat(3);
  await withEnv({ DATA_DIR: directory, NODE_ENV: 'test', ADMIN_USERNAME: 'hardening-user', ADMIN_PASSWORD: 'hardening-test-password', SENSOR_API_KEY: '', SENSOR_KEY_HASHES: JSON.stringify({ 'NODE-A': digest(key) }) }, async () => {
    const auth = require('../lib/auth');
    auth.ensureSeedUser();
    const token = auth.login('hardening-user', 'hardening-test-password').token;
    const cookie = `${auth.SESSION_COOKIE}=${token}`;
    let ingestions = 0;
    const handler = require('../routes/apiRouter').createApiRouter({
      applyIncomingTelemetry: async () => { ingestions++; return { nodes: [{ id: 'NODE-A' }], settings: { samplingInterval: 60 } }; },
    });
    const server = http.createServer((req, res) => handler(req, res, new URL(req.url, 'http://localhost')).catch(() => { res.writeHead(500); res.end(); }));
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const post = (route, body, headers = {}) => fetch(`${base}/api/${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    try {
      for (const route of ['sensors', 'firebase']) {
        assert.equal((await post(route, { sensor: { id: 'NODE-B', temp: 31, hum: 60 } }, { 'x-api-key': key })).status, 403);
        assert.equal(ingestions, 0);
      }
      assert.equal((await post('sensors', { nodeId: 'NODE-A', temperature: 31, humidity: 60 }, { 'x-api-key': key })).status, 200);
      assert.equal(ingestions, 1);
      assert.equal((await post('session/activity', {})).status, 401);
      assert.equal((await post('session/activity', {}, { cookie, origin: 'https://attacker.invalid' })).status, 403);
      const activity = await post('session/activity', {}, { cookie });
      assert.equal(activity.status, 200);
      assert.ok((await activity.json()).idleExpiresAt > Date.now());
      for (let i = 0; i < 5; i++) assert.equal((await post('account/password', { currentPassword: 'incorrect', newPassword: 'valid-new-password' }, { cookie })).status, 401);
      const blocked = await post('account/password', { currentPassword: 'hardening-test-password', newPassword: 'valid-new-password' }, { cookie });
      assert.equal(blocked.status, 429);
      assert.ok(Number(blocked.headers.get('retry-after')) > 0);
      for (let i = 0; i < 5; i++) consumeAuthLimit('login', 'hardening-user');
      assert.equal((await post('login', { username: 'hardening-user', password: 'hardening-test-password' })).status, 429);
      fs.writeFileSync(path.join(directory, 'auth-limits.json'), '{');
      assert.equal((await post('login', { username: 'another-user', password: 'any-password' })).status, 503);
    } finally { await new Promise(resolve => server.close(resolve)); }
  });
});
