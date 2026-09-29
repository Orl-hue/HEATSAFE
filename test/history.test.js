const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { parseHistoryQuery, sqlTimestamp, utcTimestamp } = require('../lib/historyQuery');
const { serialTasks } = require('../lib/serialTasks');

const params = overrides => new URLSearchParams({ from: '2026-09-09T00:00:00.000Z', to: '2026-09-10T00:00:00.000Z', ...overrides });

test('historical queries enforce real UTC dates, bounded ranges, identifiers and limits', () => {
  assert.equal(parseHistoryQuery(params({ nodeId: 'TEST.01' })).nodeId, 'TEST.01');
  assert.equal(sqlTimestamp('2026-09-09T00:00:00Z'), '2026-09-09 00:00:00.000');
  for (const value of ['2026-02-30T00:00:00Z', '2026-09-09', '2026-09-09T00:00:00+08:00', null]) assert.throws(() => utcTimestamp(value));
  for (const overrides of [{ limit: '501' }, { limit: '0' }, { limit: '1 OR 1' }, { nodeId: "';DROP TABLE users;" }, { kind: 'users' }, { from: '2026-08-01T00:00:00Z' }, { from: '2026-09-11T00:00:00Z' }]) {
    assert.throws(() => parseHistoryQuery(params(overrides)), error => error.statusCode === 400);
  }
  const repeated = params(); repeated.append('from', repeated.get('from'));
  assert.throws(() => parseHistoryQuery(repeated), /duplicate/);
  const unknown = params({ sort: 'password_hash' });
  assert.throws(() => parseHistoryQuery(unknown), /Unknown/);
});

test('telemetry task queue preserves order, bounds work and recovers after failed writes', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const order = [];
  const task = serialTasks(async n => { order.push(`start${n}`); if (n === 1) { await gate; throw new Error('write failed'); } order.push(`end${n}`); }, 2);
  const first = task(1); const failed = assert.rejects(first, /write failed/);
  const second = task(2);
  await assert.rejects(task(3), { statusCode: 503 });
  release(); await failed; await second;
  assert.deepEqual(order, ['start1', 'start2', 'end2']);
  const one = serialTasks(async value => value, 1);
  assert.equal(await one(1), 1);
  assert.equal(await one(2), 2, 'a completed task immediately releases its queue slot');
});

test('history date filters use Philippine days regardless of host time zone; exports label partial data and escape formulas', async () => {
  const { historyFilters, historicalCsv, historyReportTable } = await import('../src/lib/historyReports.mjs');
  const filters = historyFilters({ kind: 'readings', nodeId: 'TEST.01', fromDate: '2026-09-09', toDate: '2026-09-09' });
  assert.equal(filters.from, '2026-09-08T16:00:00.000Z');
  assert.equal(filters.to, '2026-09-09T16:00:00.000Z');
  assert.throws(() => historyFilters({ kind: 'readings', nodeId: '', fromDate: '2026-02-30', toDate: '2026-03-01' }));
  const result = { ...filters, generatedAt: '2026-09-10T00:00:00Z', nextCursor: 'more', rows: [{ id: '1', nodeId: '=1+1', heatIndex: 35, riskCategory: 'extreme-caution', provenance: 'Test only' }] };
  assert.match(historicalCsv(result), /Partial: loaded records only/);
  assert.match(historicalCsv(result), /'=1\+1/);
  assert.match(historicalCsv(result), /Extreme caution/);
  const table = historyReportTable(result);
  assert.equal(table.rows[0].length, table.columns.length);
});

test('history API requires an administrator, validates input and hides archive failure details', async t => {
  const auth = require('../lib/auth');
  const operations = require('../lib/operations');
  const { createApiRouter } = require('../routes/apiRouter');
  t.mock.method(auth, 'getRequestSession', req => req.headers['x-test-role'] ? { username: 'test-staff', role: req.headers['x-test-role'] } : null);
  const events = [];
  t.mock.method(operations, 'audit', (...args) => events.push(args));
  let fail = false;
  const handler = createApiRouter({ stateGetter: () => ({ nodes: [] }), historyArchive: { async history(query) { if (fail) throw new Error('secret SQL'); return { rows: [], kind: query.kind, nextCursor: null }; } } });
  const server = http.createServer((req, res) => handler(req, res, new URL(req.url, 'http://localhost')));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/api/history?${params()}`;
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(url, { headers: { 'x-test-role': 'administrator' } })).status, 200);
  for (const role of ['operator', 'viewer']) assert.equal((await fetch(url, { headers: { 'x-test-role': role } })).status, 403);
  assert.equal(events.filter(event => event[1] === 'history.page.read').length, 1);
  assert.equal((await fetch(`${url}&limit=999`, { headers: { 'x-test-role': 'administrator' } })).status, 400);
  fail = true;
  const response = await fetch(url, { headers: { 'x-test-role': 'administrator' } });
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /secret SQL/);
  const exportUrl = url.split('/api/history')[0] + '/api/exports';
  const headers = { 'x-test-role': 'administrator', 'content-type': 'application/json' };
  assert.equal((await fetch(exportUrl, { method: 'POST', headers, body: JSON.stringify({ format: 'csv', history: Object.fromEntries(params()), rowCount: 1, partial: true }) })).status, 200);
  assert.equal(events.at(-1)[1], 'history.export.requested');
  assert.equal(events.at(-1)[2].partial, true);
  assert.equal((await fetch(exportUrl, { method: 'POST', headers, body: JSON.stringify({ format: 'csv', history: { kind: 'users' }, rowCount: 9000, partial: false }) })).status, 400);
});
