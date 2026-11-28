const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateSensorsPayload } = require('../validation/validation');
const { normalizeTelemetryPayload } = require('../lib/telemetry');

test('Tagum longitude is accepted and explicit geographic locations require complete coordinates', () => {
  const payload = { nodeId: 'TAGUM-01', temperature: 31, humidity: 65, coordinateSystem: 'WGS84', lat: 7.4475, lng: 125.806 };
  assert.equal(validateSensorsPayload(payload).ok, true);
  assert.equal(normalizeTelemetryPayload(payload, {}).node.coordinateSystem, 'WGS84');
  assert.equal(validateSensorsPayload({ ...payload, lng: undefined }).ok, false);
  assert.equal(validateSensorsPayload({ ...payload, lat: 91 }).ok, false);
  assert.equal(validateSensorsPayload({ ...payload, lng: 181 }).ok, false);
  assert.equal(validateSensorsPayload({ ...payload, coordinateSystem: 'grid' }).ok, false);
});

test('the map rejects demo grid locations and preserves declared coordinates without moving them', async () => {
  const { toMapCoordinates } = await import('../src/lib/helpers.js');
  assert.equal(toMapCoordinates({ lat: 22, lng: 28 }), null);
  assert.equal(toMapCoordinates({ coordinateSystem: 'WGS84', lat: null, lng: 125 }), null);
  assert.deepEqual(toMapCoordinates({ coordinateSystem: 'WGS84', lat: 7.4475, lng: 125.806 }), [7.4475, 125.806]);
});

test('default displayed categories distinguish PAGASA bands and missing readings', async () => {
  const { heatCategory, getNodeSeverity } = await import('../src/lib/helpers.js');
  for (const [value, label] of [[26, 'Below caution range'], [27, 'Caution'], [32.9, 'Caution'], [33, 'Extreme caution'], [41.9, 'Extreme caution'], [42, 'Danger'], [51.9, 'Danger'], [52, 'Extreme danger'], [null, 'Unavailable']]) {
    assert.equal(heatCategory(value).label, label);
  }
  assert.equal(getNodeSeverity({ status: 'online', hi: 33 }).label, 'Extreme caution');
  assert.equal(getNodeSeverity({ status: 'offline', hi: 52 }).label, 'Offline');
});

test('heat backgrounds follow current heat bands and stay neutral for stale or missing readings', async () => {
  const { heatSceneBand } = await import('../shared/heatRisk.mjs');
  assert.equal(heatSceneBand(26, true), 'below-caution');
  assert.equal(heatSceneBand(27, true), 'caution');
  assert.equal(heatSceneBand(33, true), 'extreme-caution');
  assert.equal(heatSceneBand(42, true), 'danger');
  assert.equal(heatSceneBand(52, true), 'extreme-danger');
  assert.equal(heatSceneBand(45, false), 'unavailable');
  assert.equal(heatSceneBand(null, true), 'unavailable');
});

test('exported reports retain observation time, stale status, provenance, and resist CSV formula injection', async () => {
  const { buildReportRows, reportCsv, escapeCsvCell } = await import('../src/lib/reporting.mjs');
  const nodes = [{ id: 'TAGUM-01', name: '=1+1', status: 'offline', lastSeen: '2026-09-01T01:00:00Z', temp: 31, hum: 65, hi: 37, batt: 80, cat: 'offline' }];
  const rows = buildReportRows(nodes, '2026-09-06T01:00:00Z');
  assert.equal(rows[0][3], nodes[0].lastSeen);
  assert.equal(rows[0][4], 'offline');
  const csv = reportCsv(nodes, '2026-09-06T01:00:00Z');
  assert.match(csv, /'=1\+1/);
  assert.match(csv, /not a PAGASA bulletin/);
  assert.equal(escapeCsvCell(-5), '-5');
  assert.equal(escapeCsvCell('a\rb'), '"a\rb"');
  assert.equal(escapeCsvCell(' @SUM(1)'), "' @SUM(1)");
});
