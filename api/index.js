// One Node function serves the existing API; Vite's dist is served by the CDN.
// Delay loading server.js so configuration failures return a redacted response.
module.exports = async function handler(req, res) {
  try {
    const url = new URL(req.url, 'http://localhost');
    const route = req.query?.route ?? url.searchParams.get('route');
    if (route !== undefined && route !== null) {
      if (typeof route !== 'string' || !/^[a-zA-Z0-9/-]+$/.test(route) || route.includes('..')) {
        res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        return res.end(JSON.stringify({ error: 'Invalid API route' }));
      }
      url.pathname = `/api/${route}`;
      url.searchParams.delete('route');
      req.url = url.pathname + url.search;
    }
    const app = require('../server');
    await app.initialize();
    return await app.handleRequest(req, res);
  } catch {
    console.error('HEATSAFE function initialization/request failed');
    if (!res.headersSent) {
      res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: 'HEATSAFE is unavailable. Check server configuration and database readiness.' }));
    }
  }
};
