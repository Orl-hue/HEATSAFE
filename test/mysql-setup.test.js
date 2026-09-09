const test = require('node:test');
const assert = require('node:assert/strict');
const { connectionOptions, supportedVersion, schemaPlan, initializeEmptyDatabase } = require('../lib/mysqlSetup');
const { classifyHeatIndex } = require('../shared/heatRisk.mjs');

test('MySQL configuration requires explicit credentials and verified TLS for remote databases', () => {
  const env = { MYSQL_HOST: '127.0.0.1', MYSQL_DATABASE: 'isolated_test', MYSQL_USER: 'dedicated', MYSQL_PASSWORD: 'test-only-placeholder' };
  assert.throws(() => connectionOptions({}), /MYSQL_HOST/);
  assert.throws(() => connectionOptions({ ...env, MYSQL_PASSWORD: '' }), /MYSQL_PASSWORD/);
  assert.throws(() => connectionOptions({ ...env, MYSQL_PORT: '3306bad' }), /MYSQL_PORT/);
  assert.throws(() => connectionOptions({ ...env, MYSQL_HOST: 'db.example.test' }), /MYSQL_SSL_CA/);
  const options = connectionOptions(env);
  assert.equal(options.multipleStatements, false);
  assert.equal(options.timezone, 'Z');
  assert.equal(options.dateStrings, true);
  assert.equal(options.bigNumberStrings, true);
  assert.equal(supportedVersion('10.4.32-MariaDB'), false);
  assert.equal(supportedVersion('5.7.44'), false);
  assert.equal(supportedVersion('8.0.15'), false);
  assert.equal(supportedVersion('8.0.16'), true);
  assert.equal(supportedVersion('8.4.6'), true);
});

test('MySQL schema covers thesis records without pressure, destructive SQL, or default credentials', () => {
  const plan = schemaPlan();
  const sql = plan.statements.join(';');
  assert.equal(plan.checksum.length, 64);
  for (const table of ['users', 'sensor_nodes', 'sensor_readings', 'predicted_heat_index', 'risk_classifications', 'alert_history', 'email_logs', 'system_settings', 'audit_events', 'email_outbox']) {
    assert.match(sql, new RegExp(`CREATE TABLE ${table} \\(`));
  }
  assert.doesNotMatch(sql, /\b(?:DROP|DELETE|TRUNCATE|REPLACE|pressure)\b/i);
  assert.equal(plan.statements.filter(s => /^INSERT/i.test(s)).length, 1, 'only classification reference data is seeded');
  for (const value of [27, 33, 42, 52]) {
    assert.match(sql, new RegExp(`'${classifyHeatIndex(value)}', '[^']+', ${value},`));
  }
});

function fakeConnection({ tables = [], failDdl = false, lock = 1 } = {}) {
  const calls = [];
  return {
    calls,
    async execute(sql, values) {
      calls.push({ sql, values });
      if (sql.includes('GET_LOCK')) return [[{ acquired: lock }]];
      return [{}];
    },
    async query(sql) {
      calls.push({ sql });
      if (sql.includes('VERSION()')) return [[{ version: '8.4.6', selectedDatabase: 'isolated_test' }]];
      if (sql === 'SHOW TABLES') return [tables.map(name => ({ table: name }))];
      if (sql.startsWith('CREATE') && failDdl) throw new Error('simulated DDL failure');
      return [[]];
    },
  };
}

test('initial MySQL setup refuses existing or partial data and releases its migration lock', async () => {
  const db = fakeConnection({ tables: ['users'] });
  await assert.rejects(initializeEmptyDatabase(db), /must be empty/);
  assert.ok(!db.calls.some(call => /^CREATE|^INSERT/.test(call.sql)));
  assert.match(db.calls.at(-1).sql, /RELEASE_LOCK/);
  const locked = fakeConnection({ lock: 0 });
  await assert.rejects(initializeEmptyDatabase(locked), /Another schema/);
  assert.equal(locked.calls.length, 1);
});

test('initial MySQL setup records completion only after DDL; failure does not claim success', async () => {
  const failed = fakeConnection({ failDdl: true });
  await assert.rejects(initializeEmptyDatabase(failed), /simulated/);
  assert.ok(!failed.calls.some(call => call.sql.startsWith('INSERT INTO heatsafe_schema_version')));
  assert.match(failed.calls.at(-1).sql, /RELEASE_LOCK/);
  const db = fakeConnection();
  const result = await initializeEmptyDatabase(db);
  assert.equal(result.runtimeSwitched, false);
  assert.equal(result.existingDataImported, false);
  assert.match(db.calls.at(-2).sql, /INSERT INTO heatsafe_schema_version/);
  assert.deepEqual(db.calls.at(-2).values, [1, schemaPlan().checksum]);
});
