const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const crypto = require('node:crypto');
const path = require('node:path');
const { PostgresStore } = require('../lib/postgresStore');
const storage = require('../lib/appStorage');
const auth = require('../lib/auth');
const { newInstallation } = require('../lib/postgresBootstrap');
const { schemaPlan, connectionOptions } = require('../lib/postgresSetup');
const { createSessionActivity } = require('../lib/sessionActivity');
const { readJsonBody } = require('../routes/apiRouter');
const { bufferedResponse } = require('../lib/bufferedResponse');

async function withEnv(values, task) {
  const previous = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  Object.assign(process.env, values);
  try { return await task(); }
  finally { for (const [key, value] of Object.entries(previous)) value === undefined ? delete process.env[key] : process.env[key] = value; }
}

// Transaction test double: two independent stores share committed documents,
// but each connection sees its own writes until commit and holds the DB lock.
function database() {
  const snapshot = newInstallation({ ADMIN_USERNAME: 'cloud-admin', ADMIN_PASSWORD: 'isolated-cloud-test-password' });
  const data = { documents: snapshot.documents, records: [], calls: [], failCommit: false, releases: [] };
  let tail = Promise.resolve();
  const publicQuery = async text => {
    data.calls.push(text);
    if (text.includes('schema_version')) return { rows: [1, 2].map(version => ({ version, checksum: schemaPlan(version).checksum })) };
    if (text.includes("WHERE key='state'")) return { rows: [{ nodes: structuredClone(data.documents.state.nodes), sampling_interval: data.documents.state.settings.samplingInterval }] };
    throw new Error('Unexpected pool query: ' + text);
  };
  const pool = { query: publicQuery, end: async () => {}, async connect() {
    let documents, records, unlock;
    return { release(failed) { data.releases.push(failed); }, async query(text, values) {
      data.calls.push(text);
      if (text === 'BEGIN' || text.startsWith('SET LOCAL')) return {};
      if (text.includes('pg_advisory_xact_lock')) {
        const before = tail;
        tail = new Promise(resolve => { unlock = resolve; });
        await before;
        documents = structuredClone(data.documents); records = [...data.records];
        return { rows: [] };
      }
      if (text.startsWith('SELECT key')) return { rows: Object.entries(documents).map(([key, value]) => ({ key, value })) };
      if (text.includes('SUM(octet_length')) return { rows: [{ bytes: String(Buffer.byteLength(records.join(''))) }] };
      if (text.startsWith('SELECT record')) return { rows: records.map(record => ({ record })) };
      if (text.startsWith('UPDATE heatsafe.app_documents')) { documents[values[0]] = JSON.parse(values[1]); return { rowCount: 1 }; }
      if (text.startsWith('INSERT INTO heatsafe.operation_events')) { records.push(values[1]); return { rowCount: 1 }; }
      if (text === 'COMMIT') {
        if (data.failCommit) throw new Error('Private database connection detail');
        data.documents = documents; data.records = records; unlock(); return {};
      }
      if (text === 'ROLLBACK') { unlock?.(); return {}; }
      throw new Error('Unexpected transaction query: ' + text);
    } };
  } };
  return { data, pool };
}

test('cloud sessions survive new instances, enforce idle/absolute expiry, and revoke on account changes', async () => {
  await withEnv({ APP_STORAGE: 'postgres' }, async () => {
    const { pool } = database();
    const first = new PostgresStore(pool), second = new PostgresStore(pool);
    await first.initialize();
    const login = await first.run(() => auth.login('cloud-admin', 'isolated-cloud-test-password'));
    assert.equal(login.ok, true);
    assert.equal((await second.run(() => auth.getSession(login.token))).role, 'administrator');
    const sid = JSON.parse(Buffer.from(login.token.split('.')[0], 'base64url')).sid;
    const activityOnNewInstance = createSessionActivity();
    assert.ok(await second.run(() => activityOnNewInstance.read(sid)));
    const serialized = await second.run(() => JSON.stringify(storage.readDocument('users').sessions));
    assert.equal(serialized.includes(sid), false, 'store hashes of session IDs');
    await second.run(() => auth.revokeSessions('cloud-admin'));
    assert.equal(await first.run(() => auth.getSession(login.token)), null);

    const a = createSessionActivity({ idleMs: 100 }), b = createSessionActivity({ idleMs: 100 });
    const id = await first.run(() => a.create(1300, 1000));
    assert.equal(await second.run(() => b.read(id, false, 1050)), 1100);
    assert.equal(await second.run(() => b.read(id, true, 1090)), 1190);
    assert.equal(await first.run(() => a.read(id, false, 1190)), null);
    const absolute = await first.run(() => a.create(2050, 2000));
    assert.equal(await second.run(() => b.read(absolute, true, 2040)), 2050);
    assert.equal(await second.run(() => b.read(absolute, true, 2050)), null);
  });
});

test('two cloud instances serialize updates; failed commits preserve data and suppress login cookies', async () => {
  await withEnv({ APP_STORAGE: 'postgres' }, async () => {
    const { pool, data } = database();
    const first = new PostgresStore(pool), second = new PostgresStore(pool);
    const increment = store => store.run(async () => {
      const state = storage.readDocument('state');
      await new Promise(resolve => setTimeout(resolve, 5));
      state.counter = (state.counter || 0) + 1;
      storage.writeDocument('state', state);
    });
    await Promise.all([increment(first), increment(second)]);
    assert.equal(data.documents.state.counter, 2);
    const output = [];
    const pending = bufferedResponse({ setHeader: (...args) => output.push(args), writeHead: code => output.push(code), end: body => output.push(body) });
    data.failCommit = true;
    await assert.rejects(first.run(() => {
      const login = auth.login('cloud-admin', 'isolated-cloud-test-password');
      auth.setSessionCookie(pending, login.token);
      pending.end(JSON.stringify({ ok: true }));
    }), error => error.statusCode === 503 && !error.message.includes('Private'));
    assert.deepEqual(output, []);
    assert.equal(data.documents.users.sessions, undefined);
    assert.equal(data.releases.at(-1), true);
    data.failCommit = false;
    const view = await second.publicState();
    assert.deepEqual(view.nodes, []);
    assert.equal(view.settings.samplingInterval, 30);
    assert.match(data.calls.at(-1), /SELECT value->'nodes'/);
    assert.equal('history' in view, false);
    assert.equal('users' in view, false);
  });
});

test('cloud rate limits are shared across instances and preserve only hashed identities', async () => {
  await withEnv({ APP_STORAGE: 'postgres' }, async () => {
    const { pool, data } = database();
    const a = new PostgresStore(pool), b = new PostgresStore(pool);
    const { createRateLimiter } = require('../lib/security');
    const first = createRateLimiter({ max: 1, windowMs: 60000 });
    const second = createRateLimiter({ max: 1, windowMs: 60000 });
    assert.equal((await a.run(() => first('private-client-ip'))).allowed, true);
    assert.equal((await b.run(() => second('private-client-ip'))).allowed, false);
    assert.equal(JSON.stringify(data.documents).includes('private-client-ip'), false);
  });
});

test('Vercel parsed request bodies retain JSON validation and size limits', async () => {
  for (const body of [{ username: 'admin' }, '{"username":"admin"}', Buffer.from('{"username":"admin"}')]) {
    assert.deepEqual(await readJsonBody({ body }), { username: 'admin' });
  }
  await assert.rejects(readJsonBody({ body: 'invalid JSON' }));
  await assert.rejects(readJsonBody({ body: { text: 'x'.repeat(65536) } }), { statusCode: 413 });
});

test('cloud configuration rejects disk persistence and handles private CA certificates with a one-connection pool', async () => {
  const { validateRuntimeConfig } = require('../lib/runtimeConfig');
  await withEnv({ VERCEL: '1', NODE_ENV: 'production', APP_STORAGE: 'file', CRON_SECRET: '', BACKUP_DIR: '/tmp/backup' }, async () => {
    assert.throws(validateRuntimeConfig, /Vercel requires APP_STORAGE=postgres/);
    assert.throws(validateRuntimeConfig, /BACKUP_DIR is not supported/);
  });
  const options = connectionOptions({ VERCEL: '1', POSTGRES_HOST: 'pooler.example.test', POSTGRES_PORT: '6543', POSTGRES_DATABASE: 'postgres', POSTGRES_USER: 'runtime', POSTGRES_PASSWORD: 'test-only', POSTGRES_SSL_CA_PEM: '-----BEGIN CERTIFICATE-----\\nfixture\\n-----END CERTIFICATE-----' });
  assert.equal(options.max, 1);
  assert.equal(options.ssl.rejectUnauthorized, true);
  assert.match(options.ssl.ca, /\nfixture\n/);
  assert.equal(options.port, 6543);
});

test('bootstrap creates only an administrator and empty monitoring records', () => {
  assert.throws(() => newInstallation({}), /Configure ADMIN_USERNAME/);
  const { documents } = newInstallation({ ADMIN_USERNAME: 'new-admin', ADMIN_PASSWORD: 'unique-bootstrap-test-password' });
  assert.equal(documents.users.users[0].role, 'administrator');
  assert.ok(auth.verifyPassword('unique-bootstrap-test-password', documents.users.users[0].salt, documents.users.users[0].hash));
  assert.deepEqual(documents.state.nodes, []);
  assert.deepEqual(documents['auth-limits'], []);
});

test('Vercel API preserves query filters, awaits initialization, and redacts failures', async () => {
  const serverPath = require.resolve('../server');
  const saved = require.cache[serverPath];
  const calls = [];
  require.cache[serverPath] = { id: serverPath, filename: serverPath, loaded: true, exports: {
    async initialize() { calls.push('initialized'); },
    async handleRequest(req, res) { calls.push(req.url); res.end('ok'); },
  } };
  const handler = require('../api/index');
  const output = [];
  const res = { headersSent: false, writeHead: (...args) => output.push(args), end: body => output.push(body) };
  const logged = [];
  const originalError = console.error;
  console.error = (...args) => logged.push(args);
  try {
    await handler({ url: '/api/index?route=history&limit=25', query: { route: 'history' } }, res);
    assert.deepEqual(calls, ['initialized', '/api/history?limit=25']);
    await handler({ url: '/api/index', query: { route: ['state', 'users'] } }, res);
    assert.equal(output.at(-2)[0], 400);
    require.cache[serverPath].exports.initialize = async () => { throw new Error('secret connection password'); };
    await handler({ url: '/api/me' }, res);
    assert.equal(output.at(-2)[0], 503);
    assert.equal(output.at(-1).includes('secret connection'), false);
    assert.equal(JSON.stringify(logged).includes('secret connection'), false);
    assert.deepEqual(logged.at(-1)[1], { stage: 'initializing', code: 'STARTUP_OR_REQUEST_ERROR' });
    require.cache[serverPath].exports.initialize = async () => { throw new Error('Invalid runtime configuration:\n- CRON_SECRET must contain at least 32 random characters on Vercel'); };
    await handler({ url: '/api/me' }, res);
    assert.deepEqual(logged.at(-1)[1], { stage: 'initializing', code: 'INVALID_RUNTIME_CONFIG', settings: ['CRON_SECRET'] });
    assert.equal(output.at(-1).includes('CRON_SECRET'), false);
  } finally {
    console.error = originalError;
    if (saved) require.cache[serverPath] = saved; else delete require.cache[serverPath];
  }
});

test('cloud config routes APIs before admin fallback and schedules only daily maintenance', () => {
  const config = JSON.parse(fs.readFileSync(path.join(__dirname, '../vercel.json'), 'utf8'));
  assert.equal(config.framework, 'vite');
  assert.equal(config.rewrites[0].source, '/api/:path*');
  assert.equal(config.functions['api/index.js'].maxDuration, 60);
  assert.equal(config.crons[0].schedule, '0 0 * * *');
  const ignore = fs.readFileSync(path.join(__dirname, '../.vercelignore'), 'utf8');
  for (const entry of ['.env', '.env.*', 'data/*', '*.backup.json']) assert.ok(ignore.split(/\r?\n/).includes(entry));
});

test('serverless HTTP connects admin, public and sensor routes to transactional storage across cold instances', async t => {
  const { pool, data } = database();
  const storeModule = require('../lib/postgresStore');
  const archiveModule = require('../lib/postgresArchive');
  t.mock.method(storeModule, 'createPostgresStore', () => new PostgresStore(pool));
  let archiveFailed = false;
  t.mock.method(archiveModule, 'createHistoryArchive', () => ({
    initialize: async () => {}, health: async () => true, close: async () => {},
    async append() {
      assert.ok(storage.transactionClient(), 'archive writes must share the operational transaction');
      if (archiveFailed) throw Object.assign(new Error('Archive unavailable'), { statusCode: 503 });
    },
  }));
  const serverPath = require.resolve('../server'), functionsPath = require.resolve('@vercel/functions');
  const oldServer = require.cache[serverPath], oldFunctions = require.cache[functionsPath];
  const background = [];
  require.cache[functionsPath] = { id: functionsPath, filename: functionsPath, loaded: true, exports: { waitUntil: promise => background.push(promise) } };
  const sensorKey = 'isolated-cloud-sensor-key-with-32-characters';
  const registry = JSON.stringify({ 'CLOUD-01': crypto.createHash('sha256').update(sensorKey).digest('hex') });
  const servers = [];
  try {
    await withEnv({ VERCEL: '1', NODE_ENV: 'production', APP_STORAGE: 'postgres', HISTORY_STORAGE: 'postgres',
      POSTGRES_HOST: '127.0.0.1', POSTGRES_DATABASE: 'test', POSTGRES_USER: 'test', POSTGRES_PASSWORD: 'isolated-only',
      POSTGRES_SSL_CA: '', POSTGRES_SSL_CA_PEM: '', BACKUP_DIR: '',
      SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '', SMTP_PORT: '', ADMIN_USERNAME: 'cloud-admin', ADMIN_PASSWORD: 'isolated-cloud-test-password',
      SESSION_SECRET: 'isolated-cloud-session-secret-of-at-least-32-characters', CRON_SECRET: 'isolated-cron-secret-of-at-least-32-characters',
      SENSOR_KEY_HASHES: registry, SENSOR_API_KEY: '', TRUST_PROXY: '0',
    }, async () => {
      async function instance() {
        delete require.cache[serverPath];
        const app = require('../server');
        await app.initialize();
        assert.equal(app.server.listening, false, 'function initialization never opens a server port');
        const listener = http.createServer(app.handleRequest);
        await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
        servers.push(listener);
        return `http://127.0.0.1:${listener.address().port}`;
      }
      const first = await instance(), second = await instance();
      const post = (origin, route, body, headers = {}) => fetch(origin + route, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
      assert.equal((await fetch(first + '/api/ready')).status, 200);
      assert.equal((await fetch(first + '/api/state')).status, 401);
      assert.equal((await fetch(first + '/api/maintenance')).status, 401);
      const login = await post(first, '/api/login', { username: 'cloud-admin', password: 'isolated-cloud-test-password' });
      assert.equal(login.status, 200);
      const cookie = login.headers.get('set-cookie');
      assert.match(cookie, /HttpOnly/);
      assert.match(cookie, /Secure/);
      assert.equal((await fetch(second + '/api/me', { headers: { cookie } }).then(r => r.json())).authenticated, true);
      assert.equal((await post(second, '/api/state', { settings: { samplingInterval: 120 } }, { cookie })).status, 200);
      assert.equal((await fetch(first + '/api/state', { headers: { cookie } }).then(r => r.json())).settings.samplingInterval, 120);
      const sample = { nodeId: 'CLOUD-01', name: 'Cloud test location', temperature: 31, humidity: 60 };
      assert.equal((await post(first, '/api/sensors', sample)).status, 401);
      assert.equal((await post(first, '/api/sensors', sample, { 'x-api-key': sensorKey })).status, 200);
      await Promise.all(background);
      const view = await fetch(second + '/api/public/dashboard').then(r => r.json());
      assert.equal(view.locations[0].temperature, 31);
      assert.deepEqual(Object.keys(view), ['samplingIntervalSeconds', 'locations']);
      assert.equal(view.samplingIntervalSeconds, 120);
      assert.equal((await post(first, '/api/public/dashboard', {})).status, 405);
      archiveFailed = true;
      assert.equal((await post(second, '/api/sensors', { ...sample, temperature: 40 }, { 'x-api-key': sensorKey })).status, 503);
      assert.equal(data.documents.state.nodes[0].temp, 31, 'failed archive insert must not update current state');
      assert.equal((await fetch(first + '/api/maintenance', { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } })).status, 200);
      assert.equal((await post(second, '/api/logout', {}, { cookie })).status, 200);
      assert.equal((await fetch(first + '/api/me', { headers: { cookie } }).then(r => r.json())).authenticated, false);
      await Promise.all(background);
    });
  } finally {
    await Promise.all(servers.map(server => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); })));
    if (oldServer) require.cache[serverPath] = oldServer; else delete require.cache[serverPath];
    if (oldFunctions) require.cache[functionsPath] = oldFunctions; else delete require.cache[functionsPath];
  }
});
