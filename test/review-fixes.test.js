const test = require('node:test');
const assert = require('node:assert/strict');
const { plan, install } = require('../scripts/maintenance-scheduler.cjs');
const { buildPublicState } = require('../lib/stateView');
const { createInitialState } = require('../shared/initialState.cjs');

test('scheduler plan requires a secure credential-free origin; secrets never enter cron command', async () => {
  for (const origin of ['http://example.test', 'https://user:pass@example.test', 'https://example.test/?token=secret']) assert.throws(() => plan(origin));
  assert.equal(plan('https://example.test').schedule, '* * * * *');
  const calls = [];
  const db = { query: async (sql, params) => { calls.push({ sql, params }); return { rows: [] }; } };
  await install(db, 'https://example.test', 'a'.repeat(32));
  const scheduled = calls.find(call => call.sql.includes('cron.schedule'));
  assert.deepEqual(scheduled.params, ['heatsafe-maintenance', '* * * * *', 'SELECT heatsafe.invoke_maintenance()']);
  assert.ok(!calls.some(call => call.sql.includes('a'.repeat(32))));
  assert.equal(calls.at(-1).sql, 'COMMIT');
  const inactive = await install(db, 'https://example.test', 'b'.repeat(32), false);
  assert.equal(inactive.active, false);
  assert.ok(calls.some(call => call.sql.includes('active := false')));
  assert.equal(calls.at(-1).sql, 'COMMIT');
  await assert.rejects(install({ query: async sql => { if (sql.includes('CREATE EXTENSION')) throw new Error('denied'); calls.push({ sql }); } }, 'https://example.test', 'a'.repeat(32)));
  assert.equal(calls.at(-1).sql, 'ROLLBACK');
});

test('maintenance freshness is independent of dashboard polling and unused settings are hidden', () => {
  const state = createInitialState();
  state.maintenanceAt = 1000000;
  state.settings.realtimeSync = true; state.settings.offlineCaching = true;
  let view = buildPublicState(state, 1000000);
  assert.equal(view.maintenance.schedulerRecent, false);
  assert.equal('offlineCaching' in view.settings, false);
  assert.equal('realtimeSync' in view.settings, false);
  state.schedulerAt = 990000;
  assert.equal(buildPublicState(state, 1000000).maintenance.schedulerRecent, true);
  assert.equal(buildPublicState(state, 1200000).maintenance.schedulerRecent, false);
  assert.equal(buildPublicState(state, 980000).maintenance.schedulerRecent, false);
});

test('long history periods disclose partial or absent coverage instead of implying a full archive', async () => {
  const { historyCoverage } = await import('../src/lib/publicMonitoring.mjs');
  const now = Date.now();
  const readings = Array.from({ length: 720 }, (_, i) => ({ observedAt: new Date(now - (719 - i) * 30000).toISOString() }));
  assert.equal(historyCoverage(readings, '7 Days', now).status, 'partial');
  assert.equal(historyCoverage(readings, '24 Hours', now).status, 'partial');
  assert.equal(historyCoverage(readings, '1 Hour', now).status, 'available');
  assert.equal(historyCoverage(readings, 'Live', now + 86400000).status, 'unavailable');
});
