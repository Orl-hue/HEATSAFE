const test = require('node:test');
const assert = require('node:assert/strict');

test('operations time out, cancel cleanly, reject malformed responses and announce expired sessions', async () => {
  const api = await import('../src/lib/api.js');
  const originalFetch = global.fetch;
  const originalWindow = global.window;
  const target = new EventTarget();
  global.window = target;
  let expirations = 0;
  target.addEventListener('heatsafe:session-expired', () => expirations++);
  try {
    global.fetch = (_url, { signal }) => new Promise((_resolve, reject) => {
      const abort = () => reject(new DOMException('Cancelled', 'AbortError'));
      if (signal.aborted) abort();
      else signal.addEventListener('abort', abort, { once: true });
    });
    await assert.rejects(api.operationsRequest('users', undefined, { timeoutMs: 5 }), /Request timed out/);
    await assert.rejects(api.operationsRequest('exports', { format: 'csv' }, { timeoutMs: 5 }), /check whether your changes were saved/);
    const cancel = new AbortController();
    const request = api.operationsRequest('history', undefined, { signal: cancel.signal });
    cancel.abort();
    await assert.rejects(request, { name: 'AbortError' });
    assert.equal(expirations, 0);
    global.fetch = async () => new Response('<html>Unavailable</html>', { status: 503 });
    await assert.rejects(api.operationsRequest('history'), /Operation failed/);
    global.fetch = async () => new Response('[]', { status: 200 });
    await assert.rejects(api.operationsRequest('users'), /incomplete response/);
    global.fetch = async () => new Response('not-json', { status: 401 });
    await assert.rejects(api.operationsRequest('history'), api.AuthError);
    assert.equal(expirations, 1);
    global.fetch = async () => new Response(JSON.stringify({ error: 'Current password is incorrect' }), { status: 401 });
    await assert.rejects(api.changePassword('incorrect', 'new-password'), error => !(error instanceof api.AuthError));
    assert.equal(expirations, 1, 'An incorrect current password does not expire the session');
  } finally {
    global.fetch = originalFetch;
    if (originalWindow === undefined) delete global.window;
    else global.window = originalWindow;
  }
});

test('chart windows and hourly buckets stay in Philippine time across viewer time zones', async () => {
  const helpers = await import('../src/lib/helpers.js');
  const oldNow = Date.now;
  const oldZone = process.env.TZ;
  Date.now = () => Date.parse('2026-10-03T06:00:00Z');
  const history = { sampledAt: ['2026-10-03T04:05:00Z', '2026-10-03T05:15:00Z'], temperature: [30, 32] };
  try {
    for (const zone of ['UTC', 'Asia/Manila', 'America/Los_Angeles', 'Asia/Kathmandu']) {
      process.env.TZ = zone;
      assert.deepEqual(helpers.getRealWindow(history, 'temperature', 12).labels, ['12:05', '13:15']);
      assert.deepEqual(helpers.getHourlyWindow(history, 'temperature', 12).labels, ['12:00', '13:00']);
      assert.deepEqual(helpers.getHourlyWindow(history, 'temperature', 12).data, [30, 32]);
    }
  } finally {
    Date.now = oldNow;
    if (oldZone === undefined) delete process.env.TZ;
    else process.env.TZ = oldZone;
  }
});
