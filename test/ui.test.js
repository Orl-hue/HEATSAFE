const test = require('node:test');
const assert = require('node:assert/strict');

test('current metric freshness requires a valid receipt, supported status and unexpired device interval', async () => {
  const { isFreshNode } = await import('../src/lib/operationsUi.mjs');
  const now = Date.parse('2026-09-11T00:00:00Z');
  const node = { status: 'online', lastSeen: new Date(now - 60000).toISOString() };
  assert.equal(isFreshNode(node, {}, now), true);
  assert.equal(isFreshNode({ ...node, status: 'low-battery' }, {}, now), true);
  for (const lastSeen of [null, '', 'invalid', new Date(now + 1).toISOString(), new Date(now - 180001).toISOString()]) {
    assert.equal(isFreshNode({ ...node, lastSeen }, {}, now), false);
  }
  assert.equal(isFreshNode({ ...node, status: 'offline' }, {}, now), false);
  assert.equal(isFreshNode({ ...node, status: 'unknown' }, {}, now), false);
  assert.equal(isFreshNode(null, {}, now), false);
  const slowNode = { ...node, lastSeen: new Date(now - 600000).toISOString() };
  assert.equal(isFreshNode(slowNode, { samplingInterval: 300 }, now), true);
  assert.equal(isFreshNode({ ...slowNode, appliedSamplingIntervalSeconds: 300 }, {}, now), true);
});

test('shared startup state has no demo observations, sites, alerts or invented device health', async () => {
  const { DEFAULT_SAMPLING_INTERVAL_SECONDS, createInitialState, hasServerSettings } = await import('../shared/initialState.mjs');
  const initial = createInitialState();
  assert.equal(DEFAULT_SAMPLING_INTERVAL_SECONDS, 30);
  assert.equal(initial.settings.samplingInterval, DEFAULT_SAMPLING_INTERVAL_SECONDS);
  assert.deepEqual(initial.nodes, []);
  assert.deepEqual(initial.alerts, []);
  assert.deepEqual(initial.notificationLog, []);
  assert.deepEqual(initial.history.sampledAt, []);
  assert.ok(Object.values(initial.live).every(value => value === null));
  assert.equal(initial.connection.status, 'offline');
  assert.equal(initial.prediction.available, false);
  initial.nodes.push({ id: 'test' });
  assert.deepEqual(createInitialState().nodes, []);
  assert.equal(hasServerSettings({ dangerThreshold: 42 }), false);
  assert.equal(hasServerSettings({ ...initial.settings, samplingInterval: null }), false);
  assert.equal(hasServerSettings(initial.settings), true);
});

test('battery summary excludes offline, stale, future and missing values, respecting device intervals', async () => {
  const { freshBatterySummary } = await import('../src/lib/operationsUi.mjs');
  const now = Date.parse('2026-09-10T00:00:00Z');
  const at = seconds => new Date(now + seconds * 1000).toISOString();
  const nodes = [
    { status: 'online', lastSeen: at(-30), batt: 80 },
    { status: 'low-battery', lastSeen: at(-30), batt: 20 },
    { status: 'offline', lastSeen: at(-30), batt: 100 },
    { status: 'online', lastSeen: at(-181), batt: 0 },
    { status: 'online', lastSeen: at(30), batt: 0 },
    { status: 'online', lastSeen: at(-30), batt: null },
    { status: 'online', lastSeen: at(-30), batt: 101 },
  ];
  assert.deepEqual(freshBatterySummary(nodes, {}, now), { count: 2, average: 50, lowCount: 1 });
  assert.deepEqual(freshBatterySummary([], {}, now), { count: 0, average: null, lowCount: 0 });
  assert.equal(freshBatterySummary([{ status: 'online', lastSeen: at(-300), batt: 80, appliedSamplingIntervalSeconds: 300 }], {}, now).average, 80);
});

test('device sampling UI distinguishes requested, confirmed and historical intervals', async () => {
  const { samplingStatus } = await import('../src/lib/operationsUi.mjs');
  assert.equal(samplingStatus({}, 60), 'Unconfirmed; requested 60s');
  assert.equal(samplingStatus({ status: 'online', appliedSamplingIntervalSeconds: 60 }, 60), 'Confirmed 60s');
  assert.equal(samplingStatus({ status: 'online', appliedSamplingIntervalSeconds: 300 }, 60), 'Reported 300s; pending 60s');
  assert.match(samplingStatus({ status: 'offline', appliedSamplingIntervalSeconds: 60 }, 60), /offline/);
});

test('charts and trends never turn absent optional readings into zero', async () => {
  const helpers = await import('../src/lib/helpers.js');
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
