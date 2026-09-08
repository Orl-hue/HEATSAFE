const test = require('node:test');
const assert = require('node:assert/strict');

test('device sampling UI distinguishes requested, confirmed and historical intervals', async () => {
  const { samplingStatus } = await import('../src/lib/operationsUi.mjs');
  assert.equal(samplingStatus({}, 60), 'Unconfirmed; requested 60s');
  assert.equal(samplingStatus({ status: 'online', appliedSamplingIntervalSeconds: 60 }, 60), 'Confirmed 60s');
  assert.equal(samplingStatus({ status: 'online', appliedSamplingIntervalSeconds: 300 }, 60), 'Reported 300s; pending 60s');
  assert.match(samplingStatus({ status: 'offline', appliedSamplingIntervalSeconds: 60 }, 60), /offline/);
});

test('charts and trends never turn absent optional readings into zero', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const code = fs.readFileSync(path.join(__dirname, '../src/lib/helpers.js'), 'utf8');
  const helpers = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
  const history = { sampledAt: [new Date(Date.now() - 120000).toISOString(), new Date(Date.now() - 60000).toISOString()], pressure: [null, 1000], solar: [null, false] };
  assert.deepEqual(helpers.getRealWindow(history, 'pressure', 24).data, [1000]);
  assert.deepEqual(helpers.getHourlyWindow(history, 'pressure', 24).data, [1000]);
  assert.deepEqual(helpers.aggregateHistoryByRange(history, 'weekly', 42, 'pressure').data, [1000]);
  assert.equal(helpers.computeRealTrend(history, 'pressure', 1000).direction, null);
  assert.deepEqual(helpers.getRealWindow(history, 'solar', 24).data, [0]);
});

test('connection loss marks every cached node offline without losing history, and recovery restores status', async () => {
  const { connectionAwareNodes } = await import('../src/lib/operationsUi.mjs');
  const nodes = [{ id: 'a', status: 'online', cat: 'danger', hi: 44, lastSeen: '2026-09-09T01:00:00Z' },
    { id: 'b', status: 'low-battery', cat: 'extreme', hi: 54 }];
  const disconnected = connectionAwareNodes(nodes, { status: 'offline' });
  assert.ok(disconnected.every(node => node.status === 'offline' && node.cat === 'offline'));
  assert.equal(disconnected[0].lastSeen, nodes[0].lastSeen);
  assert.equal(disconnected[0].hi, 44);
  assert.equal(nodes[0].status, 'online');
  assert.equal(connectionAwareNodes(nodes, { status: 'online' }), nodes);
  const { buildReportRows } = await import('../src/lib/reporting.mjs');
  assert.ok(buildReportRows(disconnected, '2026-09-09T02:00:00Z').every(row => row[4] === 'offline'));
  // All consumers, including report exports, receive this same derived node list.
  assert.ok(connectionAwareNodes(nodes, null).every(node => node.status === 'offline'));
});

test('incident UI counts records by workflow status and prioritizes overdue work', async () => {
  const { summarizeIncidents, filterIncidents } = await import('../src/lib/operationsUi.mjs');
  const entries = [
    { id: 'a', nodeId: 'HS-01', nodeName: 'Site One', status: 'resolved', level: 'extreme', overdue: true },
    { id: 'b', nodeId: 'HS-02', nodeName: 'Site Two', status: 'open', level: 'danger', overdue: true },
    { id: 'c', nodeId: 'HS-03', nodeName: 'Site Three', status: 'acknowledged', level: 'extreme', overdue: false },
  ];
  assert.deepEqual(summarizeIncidents(entries), { open: 1, overdue: 1, acknowledged: 1, resolved: 1 });
  assert.deepEqual(filterIncidents(entries).map(entry => entry.id), ['b', 'c']);
  assert.deepEqual(filterIncidents(entries, 'overdue').map(entry => entry.id), ['b']);
  assert.deepEqual(filterIncidents(entries, 'all', ' SITE ONE ').map(entry => entry.id), ['a']);
});

test('UI timestamps stay in Philippine time and latest source is not the first listed node', async () => {
  const { formatPht, latestObservation } = await import('../src/lib/operationsUi.mjs');
  assert.equal(formatPht(null), 'Not recorded');
  assert.equal(formatPht('invalid'), 'Not recorded');
  assert.match(formatPht('2026-09-07T00:00:00Z'), /8:00.*PHT/);
  assert.equal(latestObservation([]), null);
  assert.equal(latestObservation([{ id: 'old', lastSeen: '2026-09-06T00:00:00Z' }, { id: 'new', lastSeen: '2026-09-07T00:00:00Z' }, { id: 'invalid' }]).id, 'new');
});
