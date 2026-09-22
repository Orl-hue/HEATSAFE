const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { connectionOptions, schemaPlan, inspectDatabase, initializeEmptySchema } = require('../lib/postgresSetup');
const { PostgresArchive, createPostgresArchive } = require('../lib/postgresArchive');
const { createHistoryArchive, archiveMode } = require('../lib/mysqlArchive');
const { normalizeTelemetryPayload } = require('../lib/telemetry');
const { parseHistoryQuery } = require('../lib/historyQuery');

const env = { POSTGRES_HOST: '127.0.0.1', POSTGRES_DATABASE: 'isolated_test', POSTGRES_USER: 'test', POSTGRES_PASSWORD: 'test-only' };
const filters = overrides => new URLSearchParams({ from: '2026-09-22T00:00:00.000Z', to: '2026-09-23T00:00:00.000Z', ...overrides });

test('PostgreSQL credentials are explicit, remote TLS is verified, and pool/time limits are bounded', t => {
  for (const field of ['POSTGRES_HOST', 'POSTGRES_DATABASE', 'POSTGRES_USER', 'POSTGRES_PASSWORD']) {
    assert.throws(() => connectionOptions({ ...env, [field]: '' }), error => error.safeToDisplay && error.message.includes(field));
  }
  for (const port of ['0', '65536', 'not-a-port', '1.5']) assert.throws(() => connectionOptions({ ...env, POSTGRES_PORT: port }), /POSTGRES_PORT/);
  const local = connectionOptions(env);
  assert.equal(local.ssl, false);
  assert.equal(local.port, 5432);
  assert.equal(local.max, 4);
  assert.equal(local.statement_timeout, 10000);
  assert.equal(local.query_timeout, 15000);
  const remote = connectionOptions({ ...env, POSTGRES_HOST: 'database.example.test', PGSSLMODE: 'disable' });
  assert.equal(remote.ssl.rejectUnauthorized, true);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heatsafe-pg-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ca = path.join(dir, 'fixture.crt');
  fs.writeFileSync(ca, 'test-ca-only');
  assert.equal(connectionOptions({ ...env, POSTGRES_SSL_CA: ca }).ssl.ca.toString(), 'test-ca-only');
  assert.throws(() => connectionOptions({ ...env, POSTGRES_SSL_CA: path.join(dir, 'missing') }), error => error.safeToDisplay && !error.message.includes(dir));
});

test('PostgreSQL is opt-in and does not connect or fall back to another provider', async () => {
  assert.equal(archiveMode({}), 'disabled');
  assert.equal(archiveMode({ HISTORY_STORAGE: 'postgres' }), 'postgres');
  assert.equal(createHistoryArchive({}), null);
  assert.throws(() => createHistoryArchive({ HISTORY_STORAGE: 'postgres' }), /POSTGRES_HOST/);
  assert.throws(() => createHistoryArchive({ HISTORY_STORAGE: 'supabase' }), /HISTORY_STORAGE/);
  const archive = createPostgresArchive(env);
  assert.equal(archive.pool.totalCount, 0, 'creating the adapter does not connect');
  assert.equal(archive.pool.listenerCount('error'), 1);
  await archive.close();
});

test('PostgreSQL migration is private, schema-qualified, constrained and contains no sample accounts/readings', () => {
  const plan = schemaPlan();
  const sql = plan.statements.join(';');
  assert.equal(plan.checksum.length, 64);
  assert.match(sql, /^CREATE SCHEMA heatsafe/);
  assert.match(sql, /REVOKE ALL ON SCHEMA heatsafe FROM PUBLIC/);
  assert.match(sql, /REVOKE ALL ON ALL TABLES IN SCHEMA heatsafe FROM PUBLIC/);
  assert.doesNotMatch(sql, /\b(?:DROP|DELETE|TRUNCATE|pressure|public\.|auth\.)\b/i);
  assert.equal(plan.statements.filter(statement => /^INSERT/i.test(statement)).length, 1);
  for (const table of ['schema_version', 'sensor_nodes', 'sensor_readings', 'predicted_heat_index', 'risk_classifications']) {
    assert.match(sql, new RegExp(`CREATE TABLE heatsafe\\.${table} \\(`));
  }
  assert.match(sql, /timestamptz\(3\)/);
  assert.match(sql, /humidity_pct BETWEEN 0 AND 100/);
  assert.match(sql, /target_at > issued_at/);
  assert.match(sql, /source_reading_id bigint NOT NULL REFERENCES heatsafe.sensor_readings/);
});

function setupDb({ exists = false, lock = true, fail = '', version = 170000, checksum = schemaPlan().checksum, roles = [] } = {}) {
  const calls = [];
  return { calls, async query(text, values = []) {
    calls.push({ text, values: [...values] });
    if (fail && text.includes(fail)) throw new Error('private SQL driver detail');
    if (text.includes('pg_try_advisory')) return { rows: [{ acquired: lock }] };
    if (text.includes('server_version_num')) return { rows: [{ version }] };
    if (text.includes('pg_namespace')) return { rows: exists ? [{ nspname: 'heatsafe' }] : [] };
    if (text.includes('pg_roles')) return { rows: roles.map(rolname => ({ rolname })) };
    if (text.startsWith('SELECT version, checksum')) return { rows: [{ version: 1, checksum }] };
    return { rows: [] };
  } };
}

test('PostgreSQL inspection is read-only, scoped to heatsafe and rejects unsupported engines', async () => {
  const db = setupDb();
  assert.deepEqual(await inspectDatabase(db), { supportedEngine: true, schemaExists: false });
  assert.ok(db.calls.every(call => call.text.startsWith('SELECT')));
  assert.deepEqual(db.calls[1].values, ['heatsafe']);
  await assert.rejects(inspectDatabase(setupDb({ version: 130000 })), /14 or newer/);
});

test('schema initialization refuses existing data or a competing initializer without DDL', async () => {
  for (const options of [{ exists: true }, { lock: false }]) {
    const db = setupDb(options);
    await assert.rejects(initializeEmptySchema(db), options.exists ? /already exists/ : /Another HEATSAFE/);
    assert.ok(!db.calls.some(call => /^(CREATE|INSERT)/.test(call.text)));
    assert.equal(db.calls.at(-1).text, 'ROLLBACK');
  }
});

test('schema initialization commits checksum last, revokes browser grants and rolls back failed DDL', async () => {
  const failed = setupDb({ fail: 'CREATE TABLE heatsafe.sensor_readings' });
  await assert.rejects(initializeEmptySchema(failed), /private SQL/);
  assert.equal(failed.calls.at(-1).text, 'ROLLBACK');
  assert.ok(!failed.calls.some(call => call.text.startsWith('INSERT INTO heatsafe.schema_version')));
  const db = setupDb({ roles: ['anon', 'authenticated'] });
  assert.deepEqual(await initializeEmptySchema(db), { schemaVersion: 1, runtimeSwitched: false, existingDataImported: false });
  assert.equal(db.calls.at(-1).text, 'COMMIT');
  assert.deepEqual(db.calls.at(-2).values, [1, schemaPlan().checksum]);
  for (const role of ['anon', 'authenticated']) assert.ok(db.calls.some(call => call.text === `REVOKE ALL ON SCHEMA heatsafe FROM ${role}`));
});

test('archive startup verifies schema and columns and redacts driver failures', async () => {
  const db = setupDb({ exists: true });
  await new PostgresArchive(db).initialize();
  assert.equal(db.calls.filter(call => call.text.endsWith('LIMIT 0')).length, 3);
  await assert.rejects(new PostgresArchive(setupDb()).initialize(), /Initialize/);
  await assert.rejects(new PostgresArchive(setupDb({ exists: true, checksum: 'incorrect' })).initialize(), /differs/);
  await assert.rejects(new PostgresArchive(setupDb({ fail: 'server_version_num' })).initialize(), error => error.statusCode === 503 && !error.message.includes('private SQL'));
});

function sample() {
  const normalized = normalizeTelemetryPayload({ nodeId: 'PG-TEST', temperature: 30, humidity: 70 }, {});
  normalized.prediction = { available: true, generatedAt: normalized.sampledAt, validAt: new Date(Date.parse(normalized.sampledAt) + 1800000).toISOString(), horizonMinutes: 30, heatIndex: 36, modelVersion: 'safety-trend-v2', method: 'Synthetic test baseline' };
  return normalized;
}

function writer(fail = '') {
  const calls = [];
  const db = { async query(text, values = []) {
    calls.push({ text, values });
    assert.ok(values.every(value => value !== undefined));
    if (fail && text.includes(fail)) throw new Error('private SQL or password');
    return { rows: [{ id: '9007199254740993' }] };
  }, release(destroy) { calls.push({ text: 'release', destroy }); } };
  return { calls, async connect() { return db; } };
}

test('PostgreSQL writes paired readings/forecasts atomically with bigint-safe source IDs', async () => {
  const db = writer();
  const result = await new PostgresArchive(db).append(sample());
  assert.equal(result.readingId, '9007199254740993');
  assert.equal(db.calls[0].text, 'BEGIN');
  const prediction = db.calls.find(call => call.text.includes('INSERT INTO heatsafe.predicted_heat_index'));
  assert.equal(prediction.values[1], '9007199254740993');
  assert.match(prediction.text, /'unvalidated'/);
  assert.deepEqual(db.calls.slice(-2).map(call => call.text), ['COMMIT', 'release']);
  assert.equal(db.calls.at(-1).destroy, false);
  assert.ok(db.calls.every(call => !call.text.includes('PG-TEST')), 'values must not be interpolated');
});

test('unavailable forecasts do not create fabricated PostgreSQL forecast records', async () => {
  const db = writer();
  await new PostgresArchive(db).append({ ...sample(), prediction: { available: false } });
  assert.ok(!db.calls.some(call => call.text.includes('predicted_heat_index')));
});

test('failed PostgreSQL writes/commits roll back and discard the connection without leaking details', async () => {
  for (const failure of ['sensor_nodes', 'sensor_readings', 'predicted_heat_index', 'COMMIT', 'BEGIN']) {
    const db = writer(failure);
    await assert.rejects(new PostgresArchive(db).append(sample()), error => error.statusCode === 503 && !/private|password/.test(error.message));
    assert.deepEqual(db.calls.slice(-2).map(call => call.text), ['ROLLBACK', 'release']);
    assert.equal(db.calls.at(-1).destroy, true);
  }
  const db = { async connect() { throw new Error('private password'); } };
  await assert.rejects(new PostgresArchive(db).append(sample()), { statusCode: 503 });
});

const reading = (id, solar = null) => ({ id, node_id: 'PG-TEST', received_at: new Date('2026-09-22T01:00:00.000Z'), measured_at: null,
  temperature_c: '30.00', humidity_pct: '70.00', heat_index_c: '35.00', risk_category: 'extreme-caution', battery_pct: null, signal_pct: '90', solar_charging: solar, provenance: 'Synthetic test only' });

test('PostgreSQL history preserves UTC, null/boolean values and bigint-safe pagination', async () => {
  const calls = [];
  const db = { async query(text, values) {
    calls.push({ text, values: [...values] });
    return { rows: text.includes('MAX(id)') ? [{ ceiling: '9007199254740995' }] : [reading('9007199254740993', false), reading('9007199254740994', true)] };
  } };
  const archive = new PostgresArchive(db);
  const first = await archive.history(parseHistoryQuery(filters({ nodeId: 'PG-TEST', limit: '1' })));
  assert.equal(first.storage, 'postgres');
  assert.equal(first.rows[0].id, '9007199254740993');
  assert.equal(first.rows[0].receivedAt, '2026-09-22T01:00:00.000Z');
  assert.equal(first.rows[0].measuredAt, null);
  assert.equal(first.rows[0].battery, null);
  assert.equal(first.rows[0].signal, 90);
  assert.equal(first.rows[0].solarCharging, false);
  assert.ok(first.nextCursor);
  await archive.history(parseHistoryQuery(filters({ nodeId: 'PG-TEST', limit: '1', cursor: first.nextCursor })));
  assert.equal(calls.filter(call => call.text.includes('MAX(id)')).length, 1);
  assert.match(calls.at(-1).text, /id::numeric <= \$4::numeric.*id::numeric > \$6::numeric/);
  assert.ok(calls.at(-1).values.includes('9007199254740995'));
  assert.ok(calls.every(call => !call.text.includes('PG-TEST')));
  const all = await archive.history(parseHistoryQuery(filters()));
  assert.equal(all.rows[1].solarCharging, true);
  assert.equal(all.nextCursor, null);
});

test('PostgreSQL forecast history maps validation metadata and protects query failures', async () => {
  const db = { async query(text) { return { rows: text.includes('MAX(id)') ? [{ ceiling: '3' }] : [{ id: '3', node_id: 'PG-TEST', issued_at: new Date('2026-09-22T01:00:00Z'), target_at: new Date('2026-09-22T01:30:00Z'), horizon_minutes: 30, heat_index_c: '36', risk_category: 'extreme-caution', model_version: 'test', method: 'Synthetic', validation_status: 'unvalidated', source_reading_id: '9007199254740993' }] }; } };
  const result = await new PostgresArchive(db).history(parseHistoryQuery(filters({ kind: 'forecasts' })));
  assert.equal(result.rows[0].sourceReadingId, '9007199254740993');
  assert.equal(result.rows[0].validationStatus, 'unvalidated');
  assert.equal(result.rows[0].targetAt, '2026-09-22T01:30:00.000Z');
  const failed = new PostgresArchive({ async query() { throw new Error('private SQL'); } });
  await assert.rejects(failed.history(parseHistoryQuery(filters())), error => error.statusCode === 503 && !error.message.includes('private'));
  assert.equal(await failed.health(), false);
});

test('Docker includes PostgreSQL setup and migration assets', () => {
  const docker = fs.readFileSync(path.join(__dirname, '../Dockerfile'), 'utf8');
  for (const file of ['database/postgres', 'scripts/postgres-setup.js', 'scripts/postgres-archive-integration.js']) assert.ok(docker.includes(`COPY ${file} ./`));
});
