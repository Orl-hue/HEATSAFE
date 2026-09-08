const test = require('node:test');
const assert = require('node:assert/strict');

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
