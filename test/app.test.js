const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'heatsafe-test-'));
const port = 32139;
const sensorKey = 'test-sensor-api-key-that-is-long-enough';
Object.assign(process.env, {
  NODE_ENV: 'test',
  PORT: String(port),
  DATA_DIR: dataDir,
  ADMIN_USERNAME: 'integration-admin',
  ADMIN_PASSWORD: 'integration-admin-password',
  SESSION_SECRET: 'integration-session-secret-at-least-32-characters',
  SENSOR_API_KEY: sensorKey,
  SMTP_HOST: '',
  SMTP_USER: '',
  SMTP_PASS: '',
  HISTORY_STORAGE: 'disabled',
  APP_STORAGE: 'file',
  BACKUP_DIR: '',
  BACKUP_KEY: '',
  ALERT_ACK_MINUTES: '5',
});

const auth = require('../lib/auth');
const {
  validateAccountPayload,
  validateSensorsPayload,
  validateSettingsPayload,
  validateStatePayload,
} = require('../validation/validation');
const { server, start } = require('../server');
const { parsePort, validateRuntimeConfig } = require('../lib/runtimeConfig');
const { computeHeatIndexC, buildSafetyForecast, normalizeTelemetryPayload } = require('../lib/telemetry');
const { buildPublicState } = require('../lib/stateView');

test('relative frontend imports match on-disk filename casing', () => {
  const sourceRoot = path.join(__dirname, '..', 'src');
  const files = [];
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(fullPath);
      else if (/\.(?:js|jsx)$/.test(entry.name)) files.push(fullPath);
    }
  };
  visit(sourceRoot);

  for (const file of files) {
    const contents = fs.readFileSync(file, 'utf8');
    const imports = contents.matchAll(/from\s+['"](\.[^'"]+)['"]/g);
    for (const match of imports) {
      const segments = match[1].split('/');
      let current = path.dirname(file);
      for (const segment of segments) {
        if (segment === '.') continue;
        if (segment === '..') {
          current = path.dirname(current);
          continue;
        }
        assert.ok(fs.readdirSync(current).includes(segment), `${file} imports ${match[1]} with incorrect casing`);
        current = path.join(current, segment);
      }
    }
  }
});

test('production configuration fails closed when required secrets are absent', () => {
  assert.throws(() => parsePort('not-a-port'), /PORT/);
  const previous = {
    NODE_ENV: process.env.NODE_ENV,
    SESSION_SECRET: process.env.SESSION_SECRET,
    SENSOR_API_KEY: process.env.SENSOR_API_KEY,
  };
  try {
    process.env.NODE_ENV = 'production';
    process.env.SESSION_SECRET = '';
    process.env.SENSOR_API_KEY = '';
    assert.throws(() => validateRuntimeConfig(), /SESSION_SECRET/);
  } finally {
    Object.assign(process.env, previous);
  }
});

test('development binds locally and an absent sensor secret never accepts the old fallback', () => {
  const { hasValidSensorKey, createRateLimiter } = require('../lib/security');
  assert.equal(validateRuntimeConfig().host, '127.0.0.1');
  const previous = process.env.SENSOR_API_KEY;
  try {
    delete process.env.SENSOR_API_KEY;
    assert.equal(hasValidSensorKey({ headers: { 'x-api-key': 'dev-sensor-key-change-me' } }), false);
    assert.equal(hasValidSensorKey({ headers: {} }), false);
  } finally { process.env.SENSOR_API_KEY = previous; }
  const consume = createRateLimiter({ max: 1, windowMs: 60000 });
  for (let i = 0; i < 5000; i++) assert.equal(consume(`ip-${i}`).allowed, true);
  assert.equal(consume('new-identity').allowed, false);
  assert.equal(consume('ip-0').allowed, false);
});

test('telemetry validates and normalizes identical fields without coercion or cross-node defaults', () => {
  const reading = { nodeId: 'STRICT-01', temperature: 32, humidity: 60 };
  for (const field of ['temperature', 'humidity', 'battery', 'signal', 'pressure', 'lat', 'lng']) {
    for (const value of [true, false, [], [32], '32', '', {}]) {
      const payload = { ...reading, [field]: value };
      assert.equal(validateSensorsPayload(payload).ok, false, `${field}: ${JSON.stringify(value)}`);
      assert.throws(() => normalizeTelemetryPayload(payload, {}));
    }
  }
  for (const payload of [
    { ...reading, temp: 33 }, { ...reading, telemetry: { temperature: 33 } },
    { ...reading, telemetry: [], sensor: {} }, { ...reading, telemetry: {} , sensor: {} },
    { ...reading, id: 'OTHER' }, { ...reading, device: null },
  ]) assert.equal(validateSensorsPayload(payload).ok, false);
  const normalized = normalizeTelemetryPayload({ sensor: { id: 'STRICT-01', temp: 32, hum: 60 } }, {
    live: { pressure: 1000, battery: 99, signal: 100, solar: true },
  });
  assert.equal(normalized.node.temp, 32);
  for (const field of ['pres', 'batt', 'signal', 'solar', 'lat', 'lng', 'coordinateSystem']) assert.equal(normalized.node[field], null);
  assert.equal(normalized.node.status, 'online');
});

test('validation rejects unsafe telemetry and settings', () => {
  assert.equal(validateSensorsPayload({ nodeId: 'HS-01', temperature: 34.2, humidity: 70 }).ok, true);
  assert.equal(validateSensorsPayload({ nodeId: '../bad', temperature: 34.2, humidity: 70 }).ok, false);
  assert.equal(validateSensorsPayload({ nodeId: 'HS-01', temperature: 'invalid', humidity: 70 }).ok, false);
  assert.equal(validateSensorsPayload({ nodeId: 'HS-01', temperature: 34.2, humidity: 101 }).ok, false);
  assert.equal(validateStatePayload({ settings: { dangerThreshold: 42, extremeThreshold: 52 } }).ok, true);
  assert.equal(validateStatePayload({ settings: { dangerThreshold: 60, extremeThreshold: 52 } }).ok, false);
  assert.equal(validateSettingsPayload({ recipients: { extra: [{ email: 'ops@example.com', enabled: true }] } }).ok, true);
  assert.equal(validateSettingsPayload({ recipients: { extra: [{ email: 'invalid' }] } }).ok, false);
  assert.equal(validateSettingsPayload({ unsupportedProvider: true }).ok, false);
  assert.equal(validateAccountPayload({ currentPassword: 'old', newPassword: 'short' }).ok, false);
});

test('operational forecast uses elapsed time and the NWS heat-index calculation', () => {
  assert.equal(computeHeatIndexC(35.8, 71), 54);
  assert.equal(computeHeatIndexC('invalid', 71), null);

  const startedAt = Date.parse('2026-09-04T00:00:00.000Z');
  const history = { sampledAt: [], temperature: [], humidity: [], heatIndex: [] };
  for (let minute = 0; minute < 10; minute++) {
    const temperature = 30 + minute * 0.05;
    history.sampledAt.push(new Date(startedAt + minute * 60000).toISOString());
    history.temperature.push(temperature);
    history.humidity.push(70);
    history.heatIndex.push(computeHeatIndexC(temperature, 70));
  }

  const current = { temperature: 30.5, humidity: 70, heatIndex: computeHeatIndexC(30.5, 70) };
  const forecast = buildSafetyForecast({
    nodeId: 'HS-01',
    nodeName: 'Rooftop North',
    history,
    current,
    settings: { predictionInterval: 30 },
    timestamp: new Date(startedAt + 10 * 60000).toISOString(),
  });

  assert.equal(forecast.available, true);
  assert.equal(forecast.temperature, 32);
  assert.equal(forecast.heatIndex, computeHeatIndexC(forecast.temperature, forecast.humidity));
  assert.equal(forecast.nodeId, 'HS-01');
  assert.equal(forecast.observedMinutes, 10);
  assert.equal(forecast.validAt, '2026-09-04T00:40:00.000Z');
  assert.match(forecast.method, /NWS heat-index equation/);
});

test('prediction waits for one node history and stale forecasts are suppressed', () => {
  const now = Date.parse('2026-09-04T01:00:00.000Z');
  const normalized = normalizeTelemetryPayload(
    { nodeId: 'HS-NEW', temperature: 31, humidity: 70 },
    { settings: { predictionInterval: 30 }, nodeHistory: {} }
  );
  assert.equal(normalized.prediction.available, false);
  assert.equal(normalized.prediction.nodeId, 'HS-NEW');
  assert.match(normalized.prediction.reason, /Collecting/);

  const staleState = {
    settings: { samplingInterval: 60 },
    nodes: [{ id: 'HS-01', status: 'online', cat: 'danger', lastSeen: new Date(now - 4 * 60000).toISOString() }],
    connection: { status: 'online', lastTelemetryAt: new Date(now - 4 * 60000).toISOString() },
    prediction: {
      available: true,
      nodeId: 'HS-01',
      generatedAt: new Date(now - 4 * 60000).toISOString(),
      temperature: 35,
      humidity: 70,
      heatIndex: 52,
    },
  };
  const view = buildPublicState(staleState, now);
  assert.equal(view.connection.status, 'offline');
  assert.equal(view.nodes[0].status, 'offline');
  assert.equal(view.prediction.available, false);
  assert.equal(view.prediction.status, 'stale');
  assert.equal(view.prediction.heatIndex, null);
});

test('signed sessions reject tampering and are revoked after password changes', () => {
  const result = auth.login('integration-admin', 'integration-admin-password');
  assert.equal(result.ok, true);
  assert.equal(auth.getSession(result.token).username, 'integration-admin');
  assert.equal(auth.getSession(`${result.token}x`), null);
  auth.updateUserPassword('integration-admin', 'a-new-secure-password');
  assert.equal(auth.getSession(result.token), null);
  assert.equal(auth.authenticate('integration-admin', 'a-new-secure-password').ok, true);
});

test('named accounts enforce valid roles, last-administrator protection and immediate revocation', () => {
  assert.throws(() => auth.manageUser({ username: 'integration-admin', role: 'viewer', active: true }), /last active administrator/);
  assert.throws(() => auth.manageUser({ username: '../bad', role: 'viewer', active: true, password: 'long-enough-password' }), /valid username/);
  assert.throws(() => auth.manageUser({ username: 'staff-user', role: 'owner', active: true, password: 'long-enough-password' }), /role/);
  assert.throws(() => auth.manageUser({ username: 'staff-user', role: 'operator', active: true, password: 'long-enough-password' }), /Only administrator/);
  auth.manageUser({ username: 'staff-user', role: 'administrator', active: true, password: 'long-enough-password' });
  const token = auth.login('staff-user', 'long-enough-password').token;
  assert.equal(auth.getSession(token).role, 'administrator');
  auth.manageUser({ username: 'staff-user', role: 'viewer', active: false });
  assert.equal(auth.getSession(token), null);
  assert.equal(auth.login('staff-user', 'long-enough-password').ok, false);
  assert.equal(auth.listUsers().some(user => 'hash' in user || 'salt' in user), false);
});

test('incidents deduplicate, raise severity, track deadlines and preserve acknowledgement/resolution', () => {
  const ops = require('../lib/operations');
  const now = Date.now();
  const time = new Date(now).toISOString();
  const node = { id: 'INCIDENT-TEST', name: 'Test site', hi: 45, cat: 'danger', status: 'online' };
  assert.equal(ops.observeNode(node, time), true);
  assert.equal(ops.observeNode(node, time), false);
  let entry = ops.incidents(now + 6 * 60000)[0];
  assert.equal(entry.overdue, true);
  assert.throws(() => ops.actOnIncident('staff-user', { id: entry.id, action: 'resolved', note: 'premature' }), /Acknowledge/);
  ops.actOnIncident('staff-user', { id: entry.id, action: 'acknowledged', note: 'Duty officer reviewing' });
  assert.equal(ops.incidents(now + 6 * 60000)[0].overdue, false);
  assert.equal(ops.observeNode({ ...node, hi: 55, cat: 'extreme' }, time), true);
  assert.equal(ops.incidents()[0].acknowledgedAt, null);
  ops.actOnIncident('staff-user', { id: entry.id, action: 'acknowledged', note: 'Reviewed increased severity' });
  ops.actOnIncident('staff-user', { id: entry.id, action: 'escalated', note: 'Backup officer contacted in TEST only' });
  ops.observeNode({ ...node, hi: 30, cat: 'offline', status: 'offline' }, time);
  assert.equal(ops.incidents()[0].clearedAt, undefined);
  ops.observeNode({ ...node, hi: 30, cat: 'caution' }, time);
  ops.actOnIncident('staff-user', { id: entry.id, action: 'resolved', note: 'Below-danger observation checked' });
  assert.equal(ops.incidents()[0].status, 'resolved');
  assert.equal(ops.incidents()[0].resolvedBy, 'staff-user');
  assert.equal(ops.observeNode(node, time), true, 'recurring danger must create another incident');
  assert.notEqual(ops.incidents()[0].id, entry.id);
});

test('journal rejects edits and incomplete writes instead of silently resetting history', () => {
  const ops = require('../lib/operations');
  const raw = fs.readFileSync(path.join(dataDir, 'operations.jsonl'), 'utf8');
  assert.ok(ops.verifyJournal(raw).length > 0);
  assert.throws(() => ops.verifyJournal(raw.replace('incident.opened', 'incident.erased')), /integrity/);
  assert.throws(() => ops.verifyJournal(raw.slice(0, -1)), /Incomplete/);
});

test('journal caching avoids full reads after appends but revalidates external changes', () => {
  const ops = require('../lib/operations');
  const file = path.join(dataDir, 'operations.jsonl');
  ops.readJournal();
  const originalRead = fs.readFileSync;
  let reads = 0;
  fs.readFileSync = function (target, ...args) {
    if (target === file) reads++;
    return originalRead.call(this, target, ...args);
  };
  try {
    for (let index = 0; index < 30; index++) {
      ops.audit('test', 'test.cache', { index });
      ops.incidents();
      require('../lib/outbox').jobs();
    }
    assert.equal(reads, 0, 'own appends and projections must not re-read the journal');
    const entries = ops.readJournal();
    assert.equal(Object.isFrozen(entries.at(-1).details), true);
    entries.pop();
    assert.equal(ops.readJournal().length, entries.length + 1);
    const raw = originalRead(file, 'utf8');
    try {
      fs.appendFileSync(file, '{"incomplete":');
      assert.throws(() => ops.readJournal(), /Incomplete/);
      assert.throws(() => ops.audit('test', 'must.not.append'), /Incomplete/);
    } finally { fs.writeFileSync(file, raw); }
    assert.equal(ops.readJournal().length, entries.length + 1);
    assert.ok(reads >= 3);
  } finally { fs.readFileSync = originalRead; }
});

test('encrypted backups restore all stores and reject wrong keys, tampering and existing targets', () => {
  const backup = require('../lib/backup');
  const key = Buffer.alloc(32, 7);
  assert.throws(() => backup.backupKey('short'), /BACKUP_KEY/);
  const state = { nodes: [{ id: 'BACKUP-TEST' }], nodeHistory: {} };
  const envelope = backup.createBackup(state, { notifications: {} }, key);
  assert.equal(JSON.stringify(envelope).includes('BACKUP-TEST'), false);
  assert.equal(backup.openBackup(envelope, key).files.length, 4);
  assert.throws(() => backup.openBackup(envelope, Buffer.alloc(32, 8)));
  const tampered = { ...envelope, tag: Buffer.alloc(16, 0).toString('base64') };
  assert.throws(() => backup.openBackup(tampered, key));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'heatsafe-restore-test-'));
  const target = path.join(root, 'restored');
  try {
    assert.throws(() => backup.restoreBackup(tampered, target, key));
    assert.equal(fs.existsSync(target), false);
    assert.equal(backup.restoreBackup(envelope, target, key).files, 4);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(target, 'state.json'), 'utf8')), state);
    assert.deepEqual(fs.readFileSync(path.join(target, 'users.json')), fs.readFileSync(path.join(dataDir, 'users.json')));
    assert.throws(() => backup.restoreBackup(envelope, target, key), /must not exist/);
    assert.throws(() => backup.restoreBackup(envelope, 'relative-folder', key), /absolute/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('email outbox persists bounded retries, skips accepted recipients and expires delayed warnings', async () => {
  const { queueEmail, processOutbox, jobs } = require('../lib/outbox');
  const cfg = { notifications: { dangerAlerts: true }, recipients: { extra: ['one@example.invalid', 'two@example.invalid'] } };
  const now = Date.now();
  const id = queueEmail({ title: 'TEST ONLY', level: 'danger' }, cfg.recipients.extra, 'dangerAlerts', now);
  const calls = [];
  const send = async (alert, recipients) => {
    calls.push(recipients);
    return calls.length === 1 ? { sent: false, accepted: [recipients[0]], reason: 'test refusal' } : { sent: true, accepted: recipients };
  };
  await processOutbox(cfg, () => {}, send, now);
  assert.equal(jobs().find(job => job.id === id).attempts, 1);
  await processOutbox(cfg, () => {}, send, now + 30000);
  assert.equal(calls.length, 1);
  await processOutbox(cfg, () => {}, send, now + 60000);
  assert.deepEqual(calls[1], ['two@example.invalid']);
  assert.equal(jobs().find(job => job.id === id).done, true);
  const expired = queueEmail({ title: 'EXPIRED TEST' }, cfg.recipients.extra, 'dangerAlerts', now - 11 * 60000);
  await processOutbox(cfg, () => {}, send, now);
  assert.equal(calls.length, 2);
  assert.equal(jobs().find(job => job.id === expired).done, true);
  const failed = queueEmail({ title: 'FAILED TEST' }, cfg.recipients.extra, 'dangerAlerts', now);
  for (const delay of [0, 60000, 180000, 600000]) await processOutbox(cfg, () => {}, async () => ({ sent: false }), now + delay);
  assert.equal(jobs().find(job => job.id === failed).attempts, 3);
  assert.equal(jobs().find(job => job.id === failed).done, true);
});

test('device maintenance warnings are opt-in, durable, deduplicated and cancelled after recovery', async () => {
  let health = require('../lib/deviceHealth');
  const { jobs, processOutbox } = require('../lib/outbox');
  const now = Date.now();
  const node = { id: 'HEALTH-TEST', name: 'Isolated fixture', status: 'online', cat: 'caution', hi: 30,
    batt: 80, lastSeen: new Date(now).toISOString() };
  const state = { nodes: [node], settings: { samplingInterval: 60 } };
  const config = { notifications: { lowBatteryAlerts: true }, recipients: { extra: ['test@example.invalid'] } };
  const healthJobs = () => jobs().filter(job => job.condition?.nodeId === node.id);
  health.monitorDeviceHealth(state, config, now);
  node.batt = 20;
  health.monitorDeviceHealth(state, config, now);
  assert.equal(healthJobs().length, 0, 'legacy flag must not silently activate the new feature');
  config.notifications.deviceLowBatteryAlerts = true;
  health.monitorDeviceHealth(state, config, now);
  assert.equal(healthJobs().length, 1);
  delete require.cache[require.resolve('../lib/deviceHealth')];
  health = require('../lib/deviceHealth');
  health.monitorDeviceHealth(state, config, now + 1000);
  assert.equal(healthJobs().length, 1, 'reloading monitor must not duplicate the episode');
  node.batt = 24;
  health.monitorDeviceHealth(state, config, now + 2000);
  assert.equal(healthJobs().length, 1, 'hysteresis must not flap at 20%');
  node.batt = 26;
  health.monitorDeviceHealth(state, config, now + 3000);
  let sent = 0;
  const send = async () => { sent++; return { sent: true }; };
  await processOutbox(config, () => {}, send, now + 3000, job => health.isHealthJobCurrent(job, state, now + 3000));
  assert.equal(sent, 0, 'queued battery notice must not send after recovery');
  config.notifications.deviceOfflineAlerts = true;
  health.monitorDeviceHealth(state, config, now + 181000);
  health.monitorDeviceHealth(state, config, now + 200000);
  assert.equal(healthJobs().filter(job => job.condition.kind === 'offline').length, 1);
  node.lastSeen = new Date(now + 200000).toISOString();
  // Even before the next monitor tick, dispatch must see fresh contact.
  await processOutbox(config, () => {}, send, now + 200000, job => health.isHealthJobCurrent(job, state, now + 200000));
  assert.equal(sent, 0);
  health.monitorDeviceHealth(state, config, now + 200000);
  node.batt = 19;
  health.monitorDeviceHealth(state, config, now + 201000);
  assert.equal(healthJobs().filter(job => job.condition.kind === 'battery').length, 2);
  node.batt = null;
  health.monitorDeviceHealth(state, config, now + 202000);
  assert.equal(health.healthEpisodes().find(entry => entry.id === `${node.id}:battery`).active, true, 'missing data is not recovery');
  assert.equal(health.isHealthJobCurrent(healthJobs().at(-1), state, now + 202000), false);
  node.batt = 19;
  await processOutbox(config, () => {}, send, now + 203000, job => health.isHealthJobCurrent(job, state, now + 203000));
  assert.equal(sent, 1);
});

test('outbox rechecks preferences changed during a prior send', async () => {
  const { queueEmail, processOutbox, jobs } = require('../lib/outbox');
  const cfg = { notifications: { deviceOfflineAlerts: true }, recipients: { extra: ['test@example.invalid'] } };
  const first = queueEmail({ title: 'FIRST TEST' }, cfg.recipients.extra, 'deviceOfflineAlerts');
  const second = queueEmail({ title: 'SECOND TEST' }, cfg.recipients.extra, 'deviceOfflineAlerts');
  let sent = 0;
  await processOutbox(() => cfg, () => {}, async () => {
    sent++; cfg.notifications.deviceOfflineAlerts = false; return { sent: true };
  });
  assert.equal(sent, 1);
  assert.equal(jobs().find(job => job.id === first).acceptedByTransport, true);
  assert.equal(jobs().find(job => job.id === second).acceptedByTransport, false);
});

test('sampling configuration is bounded and freshness respects unacknowledged interval changes', () => {
  const { deviceConfig } = require('../lib/deviceConfig');
  const now = Date.now();
  const state = { settings: { samplingInterval: 60 }, nodes: [{ id: 'SLOW-TEST', status: 'online',
    appliedSamplingIntervalSeconds: 300, lastSeen: new Date(now - 240000).toISOString() }] };
  assert.deepEqual(deviceConfig(state), { protocolVersion: 1, samplingIntervalSeconds: 60 });
  assert.equal(buildPublicState(state, now).nodes[0].status, 'online', 'pending shorter interval must not prematurely mark device offline');
  state.nodes[0].appliedSamplingIntervalSeconds = 60;
  assert.equal(buildPublicState(state, now).nodes[0].status, 'offline');
  for (const value of [0, 4, 3601, 5.5, '60', null]) {
    assert.equal(validateStatePayload({ settings: { samplingInterval: value } }).ok, false);
    assert.equal(validateSensorsPayload({ nodeId: 'SAMPLE', temperature: 30, humidity: 60, samplingIntervalSeconds: value }).ok, false);
  }
  const node = normalizeTelemetryPayload({ nodeId: 'SAMPLE', temperature: 30, humidity: 60, samplingIntervalSeconds: 300 }, {}).node;
  assert.equal(node.appliedSamplingIntervalSeconds, 300);
});

test('HTTP flow protects data and accepts authenticated telemetry', async (t) => {
  process.env.BACKUP_DIR = path.join(dataDir, 'scheduled-backup-test');
  process.env.BACKUP_KEY = '19'.repeat(32);
  await start();
  const scheduled = fs.readdirSync(process.env.BACKUP_DIR).filter(file => file.endsWith('.backup.json'));
  assert.equal(scheduled.length, 1, 'enabled scheduler must produce a startup recovery point');
  const scheduledEnvelope = JSON.parse(fs.readFileSync(path.join(process.env.BACKUP_DIR, scheduled[0]), 'utf8'));
  assert.equal(require('../lib/backup').openBackup(scheduledEnvelope).files.length, 4);
  process.env.BACKUP_KEY = '';
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  const baseUrl = `http://127.0.0.1:${port}`;

  const root = await fetch(`${baseUrl}/`);
  assert.equal(root.status, 200);
  assert.equal((await fetch(`${baseUrl}/admin`)).status, 200);
  const publicEmpty = await fetch(`${baseUrl}/api/public/dashboard`);
  assert.equal(publicEmpty.status, 200);
  assert.equal(publicEmpty.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await publicEmpty.json(), { samplingIntervalSeconds: 30, locations: [] });
  const emptyPublicHistory = await fetch(`${baseUrl}/api/public/history?location=0`);
  assert.equal(emptyPublicHistory.status, 200);
  assert.equal(emptyPublicHistory.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await emptyPublicHistory.json(), { readings: [], source: 'rolling-history', limit: 720 });
  for (const value of ['-1', '1.5', 'private-id', '100000', '__proto__']) {
    assert.equal((await fetch(`${baseUrl}/api/public/history?location=${value}`)).status, 400);
  }
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.equal((await fetch(`${baseUrl}/api/public/dashboard`, { method })).status, 405);
    assert.equal((await fetch(`${baseUrl}/api/public/history`, { method })).status, 405);
  }
  for (const route of ['state', 'settings', 'users', 'incidents', 'exports', 'backup', 'test-email', 'account/password']) {
    assert.equal((await fetch(`${baseUrl}/api/${route}`, { method: 'POST' })).status, 401);
  }
  assert.match(root.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal((await fetch(`${baseUrl}/api/ready`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/api/state`)).status, 401);
  assert.equal((await fetch(`${baseUrl}/api/sensors`)).status, 401);
  assert.equal((await fetch(`${baseUrl}/api/history`)).status, 401);

  const payload = { nodeId: 'TEST-01', temperature: 31, humidity: 60, pressure: 1008 };
  assert.equal((await fetch(`${baseUrl}/api/sensors`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })).status, 401);

  const invalid = await fetch(`${baseUrl}/api/sensors`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': sensorKey },
    body: JSON.stringify({ ...payload, humidity: 200 }),
  });
  assert.equal(invalid.status, 400);

  const ingest = await fetch(`${baseUrl}/api/sensors`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': sensorKey },
    body: JSON.stringify(payload),
  });
  assert.equal(ingest.status, 200);
  const ingestBody = await ingest.json();
  assert.deepEqual(Object.keys(ingestBody).sort(), ['deviceConfig', 'node', 'ok']);
  assert.deepEqual(ingestBody.deviceConfig, { protocolVersion: 1, samplingIntervalSeconds: 30 });
  assert.equal(ingestBody.node.id, 'TEST-01');
  const publicReadings = await fetch(`${baseUrl}/api/public/dashboard`).then(response => response.json());
  assert.deepEqual(Object.keys(publicReadings), ['samplingIntervalSeconds', 'locations']);
  assert.equal(publicReadings.samplingIntervalSeconds, 30);
  assert.equal(publicReadings.locations.length, 1);
  assert.equal(publicReadings.locations[0].temperature, 31);
  assert.equal(publicReadings.locations[0].status, 'current');
  assert.deepEqual(Object.keys(publicReadings.locations[0]).sort(), ['name', 'status', 'observedAt', 'validUntil', 'temperature', 'humidity', 'heatIndex'].sort());
  const publicPast = await fetch(`${baseUrl}/api/public/history?location=0`).then(response => response.json());
  assert.equal(publicPast.readings.length, 1);
  assert.equal(publicPast.readings[0].temperature, 31);
  assert.deepEqual(Object.keys(publicPast.readings[0]).sort(), ['observedAt', 'temperature', 'humidity', 'heatIndex'].sort());

  const login = await fetch(`${baseUrl}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'integration-admin', password: 'a-new-secure-password' }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie');
  assert.ok(cookie);
  assert.equal((await fetch(`${baseUrl}/api/history?from=2026-09-09T00:00:00Z&to=2026-09-10T00:00:00Z`, { headers: { cookie } })).status, 503, 'disabled archive must not substitute rolling history');
  const stateResponse = await fetch(`${baseUrl}/api/state`, { headers: { cookie } });
  assert.equal(stateResponse.status, 200);
  const stateBody = await stateResponse.json();
  assert.equal(stateBody.prediction.available, false);
  assert.equal(stateBody.prediction.nodeId, 'TEST-01');
  assert.equal(stateBody.nodeHistory['TEST-01'].sampledAt.length, 1);
  const other = await fetch(`${baseUrl}/api/sensors`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': sensorKey },
    body: JSON.stringify({ nodeId: 'TEST-02', temperature: 30, humidity: 60 }),
  });
  assert.equal(other.status, 200);
  const settingsSave = await fetch(`${baseUrl}/api/state`, {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ settings: { predictionInterval: 60, samplingInterval: 300 }, prediction: { available: true, heatIndex: 99 }, nodeHistory: {} }),
  });
  assert.equal(settingsSave.status, 200);
  const saved = await settingsSave.json();
  assert.equal(saved.settings.predictionInterval, 60);
  assert.equal(saved.prediction.available, false);
  assert.equal(saved.nodeHistory['TEST-01'].sampledAt.length, 1);
  assert.equal(saved.nodeHistory['TEST-02'].sampledAt.length, 1);
  for (const samplingIntervalSeconds of [60, 300]) {
    const sync = await fetch(`${baseUrl}/api/sensors`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': sensorKey },
      body: JSON.stringify({ nodeId: 'TEST-02', temperature: 30, humidity: 60, samplingIntervalSeconds }),
    });
    assert.equal(sync.status, 200);
    assert.equal((await sync.json()).deviceConfig.samplingIntervalSeconds, 300);
    const current = await fetch(`${baseUrl}/api/state`, { headers: { cookie } }).then(r => r.json());
    assert.equal(current.nodes.find(node => node.id === 'TEST-02').appliedSamplingIntervalSeconds, samplingIntervalSeconds);
  }
  // Exercise the same save -> next device report -> dashboard flow as Settings.
  for (const [dangerThreshold, extremeThreshold, led, buzzer] of [[20, 80, true, false], [20, 21, true, true], [70, 80, false, false]]) {
    const changed = await fetch(`${baseUrl}/api/state`, {
      method: 'POST', headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ settings: { dangerThreshold, extremeThreshold } }),
    });
    assert.equal(changed.status, 200);
    const persisted = JSON.parse(fs.readFileSync(path.join(dataDir, 'state.json'), 'utf8'));
    assert.equal(persisted.settings.dangerThreshold, dangerThreshold);
    assert.equal(persisted.settings.extremeThreshold, extremeThreshold);
    assert.equal(persisted.settings.samplingInterval, 300, 'partial alarm edits preserve sampling');
    const report = await fetch(`${baseUrl}/api/sensors`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': sensorKey },
      body: JSON.stringify({ nodeId: 'TEST-02', temperature: 31.9, humidity: 63, samplingIntervalSeconds: 300 }),
    }).then(response => response.json());
    assert.equal(report.node.led, led);
    assert.equal(report.node.buzzer, buzzer);
    const current = await fetch(`${baseUrl}/api/state`, { headers: { cookie } }).then(response => response.json());
    assert.equal(current.nodes.find(node => node.id === 'TEST-02').riskCategory, 'extreme-caution', 'local alarms do not redefine risk categories');
    assert.equal(current.settings.dangerThreshold, dangerThreshold);
    assert.equal(current.nodes.find(node => node.id === 'TEST-02').led, led);
  }
  const samplingSave = await fetch(`${baseUrl}/api/state`, {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ settings: { samplingInterval: 30 } }),
  });
  assert.equal(samplingSave.status, 200);
  assert.equal((await samplingSave.json()).settings.samplingInterval, 30);
  const samplingSync = await fetch(`${baseUrl}/api/sensors`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': sensorKey },
    body: JSON.stringify({ nodeId: 'TEST-02', temperature: 31.9, humidity: 63, samplingIntervalSeconds: 300 }),
  });
  assert.equal(samplingSync.status, 200);
  assert.equal((await samplingSync.json()).deviceConfig.samplingIntervalSeconds, 30);
  const samplingConfirmation = await fetch(`${baseUrl}/api/sensors`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': sensorKey },
    body: JSON.stringify({ nodeId: 'TEST-02', temperature: 31.9, humidity: 63, samplingIntervalSeconds: 30 }),
  });
  assert.equal(samplingConfirmation.status, 200);
  assert.equal((await samplingConfirmation.json()).deviceConfig.samplingIntervalSeconds, 30);
  assert.equal((await fetch(`${baseUrl}/api/public/dashboard`).then(response => response.json())).samplingIntervalSeconds, 30);
  const invalidThresholds = await fetch(`${baseUrl}/api/state`, {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ settings: { extremeThreshold: 60 } }),
  });
  assert.equal(invalidThresholds.status, 400);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, 'state.json'), 'utf8')).settings.extremeThreshold, 80);
  await fetch(`${baseUrl}/api/state`, {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ settings: { dangerThreshold: 42, extremeThreshold: 52 } }),
  });
  const preferences = await fetch(`${baseUrl}/api/settings`, {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ notifications: { predictionAlerts: true, deviceOfflineAlerts: true, deviceLowBatteryAlerts: true } }),
  });
  assert.equal(preferences.status, 200);
  const preferencesBody = await preferences.json();
  assert.equal(preferencesBody.config.notifications.predictionAlerts, false);
  assert.equal(preferencesBody.config.notifications.deviceOfflineAlerts, true);
  assert.equal(preferencesBody.config.notifications.deviceLowBatteryAlerts, true);
  const request = (route, body, credentials = cookie) => fetch(`${baseUrl}/api/${route}`, {
    method: body === undefined ? 'GET' : 'POST', headers: { cookie: credentials, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  for (const role of ['viewer', 'operator']) {
    assert.equal((await request('users', { username: `http-${role}`, role, active: true, password: 'long-test-staff-password' })).status, 400);
    assert.equal((await request('users', { username: `http-${role}`, role: 'administrator', active: true, password: 'long-test-staff-password' })).status, 200);
    const token = auth.login(`http-${role}`, 'long-test-staff-password').token;
    // Simulate a persisted legacy account/session from before this policy.
    const usersFile = path.join(dataDir, 'users.json');
    const store = JSON.parse(fs.readFileSync(usersFile, 'utf8'));
    store.users.find(user => user.username === `http-${role}`).role = role;
    fs.writeFileSync(usersFile, JSON.stringify(store));
    const staffCookie = `${auth.SESSION_COOKIE}=${token}`;
    const deniedLogin = await request('login', { username: `http-${role}`, password: 'long-test-staff-password' }, '');
    assert.equal(deniedLogin.status, 401);
    assert.equal(deniedLogin.headers.get('set-cookie'), null);
    assert.deepEqual(await request('me', undefined, staffCookie).then(response => response.json()), { authenticated: false });
    for (const route of ['state', 'users', 'audit', 'settings', 'sensors', 'history', 'incidents']) assert.equal((await request(route, undefined, staffCookie)).status, 401);
    for (const route of ['state', 'settings', 'users', 'test-email', 'backup', 'incidents', 'exports', 'account/password', 'session/activity']) assert.equal((await request(route, {}, staffCookie)).status, 401);
    assert.equal((await request('users', { username: `http-${role}`, role, active: false })).status, 200);
    assert.equal((await request('state', undefined, staffCookie)).status, 401);
  }
  const incidents = await request('incidents').then(response => response.json());
  const pending = incidents.incidents.find(entry => entry.status === 'open');
  assert.ok(pending);
  assert.equal((await request('incidents', { id: pending.id, action: 'acknowledged', note: 'TEST acknowledgement' })).status, 200);
  assert.equal((await request('exports', { format: 'csv' })).status, 200);
  assert.equal((await request('backup', {})).status, 503, 'missing backup key must not create plaintext downloads');
  assert.equal((await fetch(`${baseUrl}/api/users`, {
    method: 'POST', headers: { cookie, origin: 'https://untrusted.example', 'content-type': 'application/json' }, body: '{}',
  })).status, 403);
  process.env.BACKUP_KEY = '17'.repeat(32);
  const encrypted = await request('backup', {});
  assert.equal(encrypted.status, 200);
  assert.equal(require('../lib/backup').openBackup(await encrypted.json()).files.length, 4);
  process.env.BACKUP_KEY = '';
  const audit = await request('audit').then(response => response.json());
  assert.ok(audit.events.some(entry => entry.action === 'user.changed'));
  assert.ok(audit.events.some(entry => entry.action === 'report.export.requested'));
  assert.equal(JSON.stringify(audit).includes('long-test-staff-password'), false);
  const logout = await fetch(`${baseUrl}/api/logout`, { method: 'POST', headers: { cookie } });
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
  const clearedCookie = logout.headers.get('set-cookie').split(';')[0];
  const me = await fetch(`${baseUrl}/api/me`, { headers: { cookie: clearedCookie } });
  assert.equal((await me.json()).authenticated, false);
  assert.equal((await fetch(`${baseUrl}/api/state`, { headers: { cookie: clearedCookie } })).status, 401);
  assert.equal((await fetch(`${baseUrl}/api/state`, { headers: { cookie } })).status, 401, 'copied pre-logout cookie must be revoked');
});
