// Only a generic offline notice is cached. Never cache authenticated responses,
// the dashboard HTML, API data, cookies, map tiles or mutations. No background sync.
const CACHE = 'heatsafe-offline-v1';
const OFFLINE_FILES = ['/offline.html', '/offline.css'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(OFFLINE_FILES)));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('heatsafe-offline-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => (await caches.open(CACHE)).match('/offline.html').then(response => response || new Response('HEATSAFE unavailable. Reconnect to the server.', { status: 503, headers: { 'Content-Type': 'text/plain' } }))));
  } else if (OFFLINE_FILES.includes(url.pathname)) {
    event.respondWith(fetch(request).catch(async () => (await caches.open(CACHE)).match(url.pathname)));
  }
});
