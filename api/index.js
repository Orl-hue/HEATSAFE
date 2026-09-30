// One Node function serves the existing API; Vite's dist is served by the CDN.
// Delay loading server.js so configuration failures return a redacted response.
module.exports = async function handler(req, res) {
  let stage = 'routing';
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
    stage = 'loading';
    const app = require('../server');
    stage = 'initializing';
    await app.initialize();
    stage = 'request';
    return await app.handleRequest(req, res);
  } catch (error) {
    // Never log arbitrary error messages: drivers can include credentials.
    const codes = ['MODULE_NOT_FOUND', 'ERR_MODULE_NOT_FOUND', 'ERR_REQUIRE_ESM', 'ENOENT', 'EACCES', 'EROFS'];
    const diagnostic = { stage, code: codes.includes(error?.code) ? error.code : 'STARTUP_OR_REQUEST_ERROR' };
    if (error?.message?.startsWith('Invalid runtime configuration:')) {
      diagnostic.code = 'INVALID_RUNTIME_CONFIG';
      diagnostic.settings = [...new Set(error.message.match(/\b(?:ADMIN_USERNAME|ADMIN_PASSWORD|SESSION_SECRET|CRON_SECRET|SENSOR_KEY_HASHES|SENSOR_API_KEY|APP_STORAGE|HISTORY_STORAGE|NODE_ENV|POSTGRES_[A-Z_]+|SMTP_[A-Z_]+|BACKUP_DIR)\b/g) || [])];
    }
    if (['MODULE_NOT_FOUND', 'ERR_MODULE_NOT_FOUND'].includes(diagnostic.code)) {
      const moduleName = error.message?.match(/Cannot find (?:module|package) '([@a-zA-Z0-9_./-]{1,160})'/)?.[1];
      if (moduleName) diagnostic.module = moduleName;
    }
    console.error('HEATSAFE function initialization/request failed', diagnostic);
    if (!res.headersSent) {
      res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: 'HEATSAFE is unavailable. Check server configuration and database readiness.' }));
    }
  }
};
