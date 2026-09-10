// Explicit isolated integration check. Never falls back to MYSQL_* production values.
require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const { connectionOptions, initializeEmptyDatabase } = require('../lib/mysqlSetup');
const { MysqlArchive } = require('../lib/mysqlArchive');
const { normalizeTelemetryPayload } = require('../lib/telemetry');
const { parseHistoryQuery } = require('../lib/historyQuery');

async function main() {
  if (process.argv.length !== 3 || process.argv[2] !== '--run') {
    console.log('Not run. Provision an EMPTY database named heatsafe_test_*, set TEST_MYSQL_HOST/PORT/DATABASE/USER/PASSWORD (and SSL_CA remotely), then run npm run test:mysql -- --run. Test tables and synthetic readings are retained; nothing is deleted.');
    return;
  }
  const env = Object.fromEntries(['HOST', 'PORT', 'DATABASE', 'USER', 'PASSWORD', 'SSL_CA'].map(key => [`MYSQL_${key}`, process.env[`TEST_MYSQL_${key}`] || '']));
  if (!/^heatsafe_test_[A-Za-z0-9_]+$/.test(env.MYSQL_DATABASE)) throw new Error('An explicitly named heatsafe_test_* database is required');
  const mysql = require('mysql2/promise');
  const options = connectionOptions(env);
  const connection = await mysql.createConnection(options);
  try { await initializeEmptyDatabase(connection); } finally { await connection.end(); }
  const create = () => new MysqlArchive(mysql.createPool({ ...options, connectionLimit: 2, waitForConnections: false }));
  let archive = create();
  try {
    await archive.initialize();
    const sample = normalizeTelemetryPayload({ nodeId: 'ISOLATED-TEST', name: 'Synthetic archive integration test', temperature: 30, humidity: 70 }, {});
    sample.prediction = { available: true, generatedAt: sample.sampledAt, validAt: new Date(Date.parse(sample.sampledAt) + 1800000).toISOString(), horizonMinutes: 30, heatIndex: 36, modelVersion: 'integration-test-only', method: 'Synthetic integration fixture; not operational' };
    await archive.append(sample);
    await assert.rejects(archive.append({ ...sample, node: { ...sample.node, hum: 101 } }), { statusCode: 503 });
    const filters = { from: new Date(Date.parse(sample.sampledAt) - 1000).toISOString(), to: new Date(Date.parse(sample.sampledAt) + 1000).toISOString() };
    const readings = await archive.history(parseHistoryQuery(new URLSearchParams(filters)));
    assert.equal(readings.rows.length, 1, 'failed transaction must not add a reading');
    assert.equal(readings.rows[0].heatIndex, 35);
    assert.equal(readings.rows[0].measuredAt, null);
    const forecasts = await archive.history(parseHistoryQuery(new URLSearchParams({ ...filters, kind: 'forecasts' })));
    assert.equal(forecasts.rows.length, 1);
    assert.equal(forecasts.rows[0].sourceReadingId, readings.rows[0].id);
    assert.equal(forecasts.rows[0].validationStatus, 'unvalidated');
    await archive.close(); archive = create(); await archive.initialize();
    assert.equal((await archive.history(parseHistoryQuery(new URLSearchParams(filters)))).rows.length, 1, 'data must survive reconnect');
    console.log('MySQL archive integration passed: initialization, transactional reading/forecast persistence, constraint rollback, query and reconnect. Synthetic fixtures retained in the isolated test database. No email, device commands or production data were used.');
  } finally { await archive.close(); }
}

main().catch(error => {
  console.error(error.code ? 'MySQL integration failed; inspect the isolated test database and connection privately.' : error.message);
  process.exitCode = 1;
});
