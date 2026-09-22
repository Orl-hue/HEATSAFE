// Opt-in only; never falls back to the application's POSTGRES_* credentials.
require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const { connectionOptions, initializeEmptySchema, safeError } = require('../lib/postgresSetup');
const { createPostgresArchive } = require('../lib/postgresArchive');
const { normalizeTelemetryPayload } = require('../lib/telemetry');
const { parseHistoryQuery } = require('../lib/historyQuery');

async function main() {
  if (process.argv.length !== 3 || process.argv[2] !== '--run') {
    console.log('Not run. Use a dedicated test database/project with no heatsafe schema. Set TEST_POSTGRES_HOST/PORT/DATABASE/USER/PASSWORD and optional TEST_POSTGRES_SSL_CA, plus TEST_POSTGRES_CONFIRM=isolated-test-project. Then run npm run test:postgres -- --run. Synthetic fixtures are retained; no live email, hardware commands or application stores are used.');
    return;
  }
  if (process.env.TEST_POSTGRES_CONFIRM !== 'isolated-test-project') throw safeError('Explicit TEST_POSTGRES_CONFIRM=isolated-test-project is required');
  const env = Object.fromEntries(['HOST', 'PORT', 'DATABASE', 'USER', 'PASSWORD', 'SSL_CA'].map(key => [`POSTGRES_${key}`, process.env[`TEST_POSTGRES_${key}`] || '']));
  const options = connectionOptions(env);
  // Supabase uses database name postgres; a distinct test project is mandatory.
  if (env.POSTGRES_HOST === process.env.POSTGRES_HOST && env.POSTGRES_DATABASE === process.env.POSTGRES_DATABASE && env.POSTGRES_USER === process.env.POSTGRES_USER) {
    throw safeError('Test target matches application credentials; use a separate test database/project');
  }
  const db = new (require('pg').Client)(options);
  try { await db.connect(); await initializeEmptySchema(db); } finally { await db.end(); }
  let archive = createPostgresArchive(env);
  try {
    await archive.initialize();
    assert.equal(await archive.health(), true);
    const sample = normalizeTelemetryPayload({ nodeId: 'ISOLATED-TEST', name: 'Synthetic archive integration test', temperature: 30, humidity: 70 }, {});
    sample.prediction = { available: true, generatedAt: sample.sampledAt, validAt: new Date(Date.parse(sample.sampledAt) + 1800000).toISOString(), horizonMinutes: 30, heatIndex: 36, modelVersion: 'integration-test-only', method: 'Synthetic integration fixture; not operational' };
    await archive.append(sample);
    // Force the forecast to fail AFTER the reading insert; both must roll back.
    await assert.rejects(archive.append({ ...sample, prediction: { ...sample.prediction, horizonMinutes: 0 } }), { statusCode: 503 });
    await assert.rejects(archive.append({ ...sample, node: { ...sample.node, hum: 101 } }), { statusCode: 503 });
    const filters = { from: new Date(Date.parse(sample.sampledAt) - 1000).toISOString(), to: new Date(Date.parse(sample.sampledAt) + 1000).toISOString() };
    const readings = await archive.history(parseHistoryQuery(new URLSearchParams(filters)));
    assert.equal(readings.rows.length, 1);
    assert.equal(readings.rows[0].heatIndex, 35);
    assert.equal(readings.rows[0].measuredAt, null);
    assert.equal(readings.rows[0].solarCharging, null);
    const forecasts = await archive.history(parseHistoryQuery(new URLSearchParams({ ...filters, kind: 'forecasts' })));
    assert.equal(forecasts.rows.length, 1);
    assert.equal(forecasts.rows[0].sourceReadingId, readings.rows[0].id);
    assert.equal(forecasts.rows[0].validationStatus, 'unvalidated');
    await archive.close(); archive = createPostgresArchive(env); await archive.initialize();
    assert.equal((await archive.history(parseHistoryQuery(new URLSearchParams(filters)))).rows.length, 1);
    console.log('PostgreSQL archive integration passed: initialization, transaction rollback, reading/forecast linkage, query and reconnect persistence. Synthetic fixtures retained in the test database.');
  } finally { await archive.close(); }
}

main().catch(error => {
  console.error(error.safeToDisplay ? error.message : 'PostgreSQL integration failed. Inspect the isolated test database privately.');
  process.exitCode = 1;
});
