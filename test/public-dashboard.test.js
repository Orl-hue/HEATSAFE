const test = require('node:test');
const assert = require('node:assert/strict');
const { publicDashboard } = require('../lib/publicDashboard');

test('public chart history is bounded, chronological, nullable and excludes private fields', () => {
  const { publicHistory } = require('../lib/publicDashboard');
  const now = Date.parse('2026-09-30T00:00:00Z');
  const history = {
    sampledAt: [new Date(now - 8 * 86400000).toISOString(), 'invalid', new Date(now + 1000).toISOString(), new Date(now - 1000).toISOString(), new Date(now - 2000).toISOString()],
    temperature: [30, 31, 32, null, 34], humidity: [60, 61, 62, 63, '64'], heatIndex: [35, 36, 37, 38, 39],
    battery: [100], private: 'secret',
  };
  const state = { nodes: [{ id: 'secret-id', name: 'Public station', apiKey: 'secret-key' }], nodeHistory: { 'secret-id': history } };
  const original = JSON.stringify(state);
  const result = publicHistory(state, 0, now);
  assert.deepEqual(result.readings, [
    { observedAt: new Date(now - 2000).toISOString(), temperature: 34, humidity: null, heatIndex: 39 },
    { observedAt: new Date(now - 1000).toISOString(), temperature: null, humidity: 63, heatIndex: 38 },
  ]);
  assert.equal(JSON.stringify(state), original);
  assert.deepEqual(publicHistory(state, 20, now).readings, []);
  assert.ok(!JSON.stringify(result).includes('secret'));
  history.sampledAt = Array.from({ length: 900 }, (_, i) => new Date(now - i * 1000).toISOString());
  assert.equal(publicHistory(state, 0, now).readings.length, 720);
});

test('public viewer masks expired or disconnected observations and filters real time windows', async () => {
  const { isCurrentReading, windowReadings } = await import('../src/lib/publicMonitoring.mjs');
  const now = Date.parse('2026-09-30T00:00:00Z');
  const at = delta => new Date(now + delta).toISOString();
  const live = { status: 'current', observedAt: at(-1000), validUntil: at(1000) };
  assert.equal(isCurrentReading(live, now), true);
  assert.equal(isCurrentReading(live, now, true), false);
  assert.equal(isCurrentReading(live, now + 1001), false);
  assert.equal(isCurrentReading({ ...live, observedAt: at(1) }, now), false);
  assert.equal(isCurrentReading(null, now), false);
  const rows = [-7200000, -1800000, 1].map(delta => ({ observedAt: at(delta) }));
  assert.deepEqual(windowReadings(rows, '1 Hour', now), [rows[1]]);
  assert.deepEqual(windowReadings(rows, '6 Hours', now), rows.slice(0, 2));
});

test('anonymous projection exposes only current public measurements and never internal fields', () => {
  const now = Date.parse('2026-09-29T00:00:00Z');
  const state = {
    settings: { samplingInterval: 60, recipients: ['private@example.test'] },
    notificationLog: [{ email: 'private@example.test' }],
    alerts: [{ desc: 'Internal incident note' }],
    nodeHistory: { secret: [] }, futurePrivateField: 'private',
    nodes: [{ id: 'PRIVATE-ID', name: 'Public location', status: 'low-battery', lastSeen: new Date(now - 10000).toISOString(), temp: 32, hum: 60, hi: 38, batt: 5, lat: 7, lng: 125, apiKey: 'private', futurePrivateField: 'private' }],
  };
  const before = JSON.stringify(state);
  assert.deepEqual(publicDashboard(state, now), { samplingIntervalSeconds: 60, locations: [{
    name: 'Public location', status: 'current', observedAt: state.nodes[0].lastSeen,
    validUntil: new Date(now + 170000).toISOString(), temperature: 32, humidity: 60, heatIndex: 38,
  }] });
  assert.equal(JSON.stringify(state), before, 'projection must not mutate administrative state');
});

test('anonymous projection masks offline, stale, future and missing readings', () => {
  const now = Date.parse('2026-09-29T00:00:00Z');
  for (const overrides of [
    { lastSeen: new Date(now - 180001).toISOString() },
    { lastSeen: new Date(now + 1).toISOString() },
    { lastSeen: null }, { lastSeen: 'invalid' }, { status: 'offline' }, { status: 'unknown' },
  ]) {
    const node = { name: 'Location', status: 'online', lastSeen: new Date(now).toISOString(), temp: 32, hum: 60, hi: 38, ...overrides };
    const result = publicDashboard({ nodes: [node] }, now).locations[0];
    assert.equal(result.status, 'unavailable');
    for (const field of ['temperature', 'humidity', 'heatIndex', 'validUntil']) assert.equal(result[field], null);
  }
  assert.deepEqual(publicDashboard({}, now), { samplingIntervalSeconds: 30, locations: [] });
  assert.equal(publicDashboard({ settings: { samplingInterval: 30 }, nodes: [] }, now).samplingIntervalSeconds, 30);
  const result = publicDashboard({ nodes: [{ status: 'online', lastSeen: new Date(now - 300000).toISOString(), appliedSamplingIntervalSeconds: 300, temp: 32, hum: null, hi: null }] }, now).locations[0];
  assert.equal(result.status, 'current');
  assert.equal(result.temperature, 32);
  assert.equal(result.humidity, null);
  assert.equal(result.heatIndex, null);
});
