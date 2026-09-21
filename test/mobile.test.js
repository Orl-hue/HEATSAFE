const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');

test('mobile manifest has standalone same-origin entry points and build includes public files', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'public/manifest.json')));
  assert.equal(manifest.display, 'standalone');
  for (const key of ['id', 'start_url', 'scope']) assert.equal(manifest[key], '/');
  assert.ok(manifest.icons.some(icon => icon.sizes === '192x192'));
  assert.ok(manifest.icons.some(icon => icon.sizes === '512x512'));
  assert.match(fs.readFileSync(path.join(root, 'Dockerfile'), 'utf8'), /COPY public \.\/public/);
  assert.match(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /viewport-fit=cover/);
});

function worker(fetch) {
  const handlers = {}, added = [], deleted = [];
  const scope = {
    URL, Response, fetch,
    self: { location: { origin: 'https://heatsafe.test' }, clients: { claim: async () => {} }, addEventListener: (name, fn) => { handlers[name] = fn; } },
    caches: {
      open: async () => ({ addAll: async files => added.push(...files), match: async key => new Response(`offline fixture: ${key}`) }),
      keys: async () => ['heatsafe-offline-v0', 'heatsafe-offline-v1', 'other-app-cache'],
      delete: async key => { deleted.push(key); },
    },
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8'), scope);
  return { handlers, added, deleted };
}

test('offline worker only caches generic notice files and only cleans its own old caches', async () => {
  const { handlers, added, deleted } = worker(async () => new Response('online'));
  let pending;
  handlers.install({ waitUntil: promise => { pending = promise; } }); await pending;
  assert.deepEqual(added, ['/offline.html', '/offline.css']);
  handlers.activate({ waitUntil: promise => { pending = promise; } }); await pending;
  assert.deepEqual(deleted, ['heatsafe-offline-v0']);
});

test('service worker bypasses API, writes, external requests and dashboard assets', () => {
  const { handlers } = worker(() => { throw new Error('Unexpected fetch'); });
  for (const [url, method, mode] of [
    ['https://heatsafe.test/api/state', 'GET', 'navigate'],
    ['https://heatsafe.test/api/login', 'POST', 'cors'],
    ['https://heatsafe.test/', 'POST', 'navigate'],
    ['https://other.test/', 'GET', 'navigate'],
    ['https://heatsafe.test/assets/app.js', 'GET', 'cors'],
  ]) handlers.fetch({ request: { url, method, mode }, respondWith: () => assert.fail('Request must bypass the worker') });
});

test('navigation is network-first; only network failure returns generic offline notice', async () => {
  for (const offline of [false, true]) {
    const { handlers } = worker(async () => { if (offline) throw new Error('Network down'); return new Response('server response', { status: 503 }); });
    let response;
    handlers.fetch({ request: { url: 'https://heatsafe.test/', method: 'GET', mode: 'navigate' }, respondWith: p => { response = p; } });
    const result = await response;
    assert.equal(await result.text(), offline ? 'offline fixture: /offline.html' : 'server response');
    assert.equal(result.status, offline ? 200 : 503, 'server maintenance response must not be hidden');
  }
});
