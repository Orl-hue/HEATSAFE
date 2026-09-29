const {
  validateStatePayload,
  validateSensorsPayload,
  validateSettingsPayload,
  validateLoginPayload,
  validateAccountPayload,
} = require("../validation/validation");
const { sendAlertEmail, resolveRecipients } = require("../lib/email");
const auth = require("../lib/auth");
const { extractTelemetry } = require('../lib/telemetryInput');
const { deviceConfig } = require('../lib/deviceConfig');
const { parseHistoryQuery } = require('../lib/historyQuery');
const operations = require('../lib/operations');
const { createBackup, backupKey } = require('../lib/backup');
const { clientIp, createRateLimiter, hasValidSensorKey, sensorMayWriteNode } = require('../lib/security');
const { consumeAuthLimit } = require('../lib/authLimits');
const { publicDashboard } = require('../lib/publicDashboard');

const MAX_BODY_BYTES = 64 * 1024;
const checkLoginRate = createRateLimiter({ max: 5, windowMs: 15 * 60 * 1000 });
const checkSensorRate = createRateLimiter({ max: 120, windowMs: 60 * 1000 });
const checkHistoryRate = createRateLimiter({ max: 60, windowMs: 60 * 1000 });

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.setHeader('Cache-Control', 'no-store');
  res.writeHead(statusCode, { "Content-Type": "application/json" });
  res.end(body);
}

function sendRateLimit(res, retryAfter) {
  res.setHeader('Retry-After', String(retryAfter));
  return sendJson(res, 429, { error: 'Too many requests' });
}

function readJsonBody(req) {
  if (Object.hasOwn(req, 'heatsafeParsedBody')) return Promise.resolve(req.heatsafeParsedBody);
  // Vercel's Node handler may have already consumed and parsed the stream.
  if (req.body !== undefined) {
    try {
      const raw = typeof req.body === 'string' ? req.body : Buffer.isBuffer(req.body) ? req.body.toString('utf8') : JSON.stringify(req.body);
      if (Buffer.byteLength(raw) > MAX_BODY_BYTES) throw Object.assign(new Error('Payload too large'), { statusCode: 413 });
      return Promise.resolve(raw ? JSON.parse(raw) : {});
    } catch (error) { return Promise.reject(error); }
  }
  return new Promise((resolve, reject) => {
    let raw = "";
    let received = 0;
    let settled = false;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      // Stop accumulating/reading further chunks once we've decided to
      // reject, but don't destroy the socket here — that would kill the
      // connection before a response (e.g. a 413) can be written to it.
      req.pause();
      reject(err);
    };

    req.on("data", (chunk) => {
      if (settled) return;
      received += chunk.length;

      if (received > MAX_BODY_BYTES) {
        const err = new Error("Payload too large");
        err.statusCode = 413;
        fail(err);
        return;
      }

      raw += chunk;
    });

    req.on("end", () => {
      if (settled) return;
      settled = true;

      if (!raw) {
        resolve({});
        return;
      }

      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });

    req.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

// Shared handling for a readJsonBody() rejection: a real 413 for oversized
// payloads (closing the connection afterwards so the client doesn't keep
// streaming a body nobody will read), a 400 for anything else (malformed
// JSON).
function sendBodyError(req, res, err) {
  if (err && err.statusCode === 413) {
    res.setHeader("Connection", "close");
    sendJson(res, 413, { error: "Payload too large" });
    res.on("finish", () => req.destroy());
    return;
  }

  sendJson(res, 400, { error: "Invalid JSON" });
}

function createApiRouter({
  hydrateStateFromFirebase,
  applyIncomingTelemetry,
  stateGetter,
  stateViewGetter = stateGetter,
  configGetter,
  syncStateToFirebase,
  saveStateFile,
  saveConfigFile,
  recordNotification,
  historyArchive = null,
}) {
  return async function handleApi(req, res, url) {
    const pathname = url.pathname;
    if (pathname === '/api/public/dashboard') {
      if (req.method !== 'GET') {
        res.setHeader('Allow', 'GET');
        return sendJson(res, 405, { error: 'Read-only endpoint' });
      }
      return sendJson(res, 200, publicDashboard(stateGetter()));
    }
    if (req.method === 'POST' && !['/api/sensors', '/api/firebase'].includes(pathname)) {
      if (req.headers['sec-fetch-site'] === 'cross-site') return sendJson(res, 403, { error: 'Cross-site request denied' });
      if (req.headers.origin) {
        let origin;
        try { origin = new URL(req.headers.origin); } catch { return sendJson(res, 403, { error: 'Invalid request origin' }); }
        if (!['http:', 'https:'].includes(origin.protocol) || origin.host !== req.headers.host) {
          return sendJson(res, 403, { error: 'Cross-origin request denied' });
        }
      }
    }

    // ===========================
    // AUTH
    // ===========================
    // Login/logout are always public (you need them to become
    // authenticated in the first place). Everything below this block that
    // drives the CDRRMO dashboard (state, settings, test-email, account)
    // requires a valid session. Device-facing ingest endpoints
    // (/api/sensors, /api/firebase) stay public — an ESP32 node in the
    // field can't interactively log in, so those are the system's device
    // trust boundary instead of the user auth boundary.

    if (req.method === "POST" && pathname === "/api/login") {
      const rate = checkLoginRate(clientIp(req));
      if (!rate.allowed) return sendRateLimit(res, rate.retryAfter);

      let payload;
      try {
        payload = await readJsonBody(req);
      } catch (err) {
        return sendBodyError(req, res, err);
      }

      const validation = validateLoginPayload(payload);
      if (!validation.ok) {
        return sendJson(res, 400, { error: validation.error });
      }

      let accountRate;
      try { accountRate = consumeAuthLimit('login', payload.username); }
      catch { return sendJson(res, 503, { error: 'Sign-in temporarily unavailable' }); }
      if (!accountRate.allowed) return sendRateLimit(res, accountRate.retryAfter);

      const result = auth.login(payload.username, payload.password);
      if (!result.ok) {
        operations.audit('anonymous', 'login.failed');
        return sendJson(res, 401, { error: result.error });
      }

      operations.audit(result.username, 'login.succeeded');
      auth.setSessionCookie(res, result.token);
      return sendJson(res, 200, { ok: true, username: result.username, role: result.role, idleExpiresAt: result.idleExpiresAt });
    }

    if (req.method === "POST" && pathname === "/api/logout") {
      const session = auth.getRequestSession(req);
      if (session) {
        operations.audit(session.username, 'logout.requested');
        auth.revokeSessions(session.username);
      }
      auth.clearSessionCookie(res);
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "GET" && pathname === "/api/me") {
      // Always 200 here — "am I logged in" has a valid negative
      // answer, it is not an error condition, so this endpoint should
      // never surface as a failed request in the browser console.
      // Actual auth failures happen on the protected routes below
      // (401 there is correct, since those genuinely refuse to serve
      // data without a session).
      const session = auth.getRequestSession(req);
      if (!session) {
        return sendJson(res, 200, { authenticated: false });
      }
      return sendJson(res, 200, { authenticated: true, username: session.username, role: session.role, idleExpiresAt: session.idleExpiresAt });
    }

    if (req.method === 'POST' && pathname === '/api/session/activity') {
      const session = auth.getRequestSession(req, true);
      if (!session) return sendJson(res, 401, { error: 'Session expired' });
      return sendJson(res, 200, { idleExpiresAt: session.idleExpiresAt });
    }

    if (req.method === "POST" && pathname === "/api/account/password") {
      const session = auth.getRequestSession(req);
      if (!session) {
        return sendJson(res, 401, { error: "Not authenticated" });
      }
      let rate;
      try { rate = consumeAuthLimit('password-change', session.username); }
      catch { return sendJson(res, 503, { error: 'Password change temporarily unavailable' }); }
      if (!rate.allowed) return sendRateLimit(res, rate.retryAfter);

      let payload;
      try {
        payload = await readJsonBody(req);
      } catch (err) {
        return sendBodyError(req, res, err);
      }

      const validation = validateAccountPayload(payload);
      if (!validation.ok) {
        return sendJson(res, 400, { error: validation.error });
      }

      const check = auth.authenticate(session.username, payload.currentPassword);
      if (!check.ok) {
        return sendJson(res, 401, { error: "Current password is incorrect" });
      }

      try {
        operations.audit(session.username, 'password.change.requested');
        auth.updateUserPassword(session.username, payload.newPassword);
        operations.audit(session.username, 'password.changed');
        return sendJson(res, 200, { ok: true });
      } catch (err) {
        return sendJson(res, 500, { error: 'Unable to change password' });
      }
    }

    // Everything from here on that faces the dashboard (not devices)
    // requires an authenticated session.
    const DASHBOARD_ROUTES = new Set([
      "/api/state",
      "/api/settings",
      "/api/test-email",
      '/api/users', '/api/audit', '/api/incidents', '/api/exports', '/api/backup',
      '/api/history',
    ]);

    if (DASHBOARD_ROUTES.has(pathname) && !auth.getRequestSession(req)) {
      return sendJson(res, 401, { error: "Not authenticated" });
    }

    const session = auth.getRequestSession(req);
    if (DASHBOARD_ROUTES.has(pathname) && session?.role !== 'administrator') {
      return sendJson(res, 403, { error: 'Administrator access required' });
    }
    if (pathname === '/api/history' && req.method === 'GET') {
      const rate = checkHistoryRate(clientIp(req));
      if (!rate.allowed) return sendRateLimit(res, rate.retryAfter);
      let query;
      try { query = parseHistoryQuery(url.searchParams); }
      catch (error) { return sendJson(res, 400, { error: error.message }); }
      if (!historyArchive) return sendJson(res, 503, { error: 'Historical storage is not enabled. An administrator must configure and verify the archive first.' });
      try {
        const result = await historyArchive.history(query);
        operations.audit(session.username, 'history.page.read', { kind: query.kind, nodeId: query.nodeId, from: query.from, to: query.to, count: result.rows.length });
        return sendJson(res, 200, result);
      } catch { return sendJson(res, 503, { error: 'Historical query failed. No complete result is available; please retry.' }); }
    }
    const adminOnly = ['/api/users', '/api/audit', '/api/backup', '/api/settings', '/api/test-email'].includes(pathname) ||
      (pathname === '/api/state' && req.method !== 'GET');
    if (adminOnly && session?.role !== 'administrator') return sendJson(res, 403, { error: 'Administrator access required' });
    if (pathname === '/api/users' && req.method === 'GET') return sendJson(res, 200, { users: auth.listUsers() });
    if (pathname === '/api/audit' && req.method === 'GET') {
      const before = Number(url.searchParams.get('before')) || Infinity;
      return sendJson(res, 200, { events: operations.readJournal().filter(entry => entry.sequence < before).slice(-100).reverse() });
    }
    if (pathname === '/api/incidents' && req.method === 'GET') return sendJson(res, 200, { incidents: operations.incidents(), acknowledgeWithinMinutes: operations.escalationMinutes() });
    if (pathname === '/api/backup' && req.method === 'POST') {
      let key;
      try { key = backupKey(); } catch (err) { return sendJson(res, 503, { error: err.message }); }
      operations.audit(session.username, 'backup.download.requested');
      return sendJson(res, 200, createBackup(stateGetter(), configGetter(), key));
    }
    if (['/api/users', '/api/incidents', '/api/exports'].includes(pathname) && req.method === 'POST') {
      let payload;
      try { payload = await readJsonBody(req); } catch (err) { return sendBodyError(req, res, err); }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return sendJson(res, 400, { error: 'Object required' });
      if (pathname === '/api/users') {
        // Never journal the password, hashes, or full request body.
        operations.audit(session.username, 'user.change.requested', { target: String(payload.username || '').slice(0, 64) });
        let user;
        try { user = auth.manageUser(payload); } catch (err) { return sendJson(res, 400, { error: err.message }); }
        operations.audit(session.username, 'user.changed', user);
        return sendJson(res, 200, { user });
      }
      if (pathname === '/api/incidents') {
        try { operations.actOnIncident(session.username, payload); } catch (err) { return sendJson(res, 400, { error: err.message }); }
        return sendJson(res, 200, { incidents: operations.incidents() });
      }
      if (!['csv', 'xlsx', 'print'].includes(payload.format)) return sendJson(res, 400, { error: 'Invalid export format' });
      if (payload.history) {
        let query;
        try {
          if (typeof payload.history !== 'object' || Array.isArray(payload.history)) throw new Error();
          query = parseHistoryQuery(new URLSearchParams(payload.history));
          if (!Number.isInteger(payload.rowCount) || payload.rowCount < 0 || payload.rowCount > 5000 || typeof payload.partial !== 'boolean') throw new Error();
        } catch { return sendJson(res, 400, { error: 'Invalid historical export metadata' }); }
        operations.audit(session.username, 'history.export.requested', { format: payload.format, kind: query.kind, nodeId: query.nodeId, from: query.from, to: query.to, rowCount: payload.rowCount, partial: payload.partial });
      } else operations.audit(session.username, 'report.export.requested', { format: payload.format, nodeCount: stateGetter().nodes.length });
      return sendJson(res, 200, { ok: true });
    }

    // ===========================
    // STATE
    // ===========================

    if (req.method === "GET" && pathname === "/api/state") {
      const view = stateViewGetter();
      if (session.role !== 'administrator') view.notificationLog = [];
      return sendJson(res, 200, view);
    }

    if (req.method === "POST" && pathname === "/api/state") {
      let payload;

      try {
        payload = await readJsonBody(req);
      } catch (err) {
        return sendBodyError(req, res, err);
      }

      const validation = validateStatePayload(payload);

      if (!validation.ok) {
        return sendJson(res, 400, {
          error: validation.error,
        });
      }

      const state = stateGetter();

      const nextState = {
        ...state,
        settings: {
          ...state.settings,
          ...(payload.settings || {}),
        },
      };

      const mergedValidation = validateStatePayload({ settings: nextState.settings });
      if (!mergedValidation.ok) {
        return sendJson(res, 400, { error: mergedValidation.error });
      }

      operations.audit(session.username, 'thresholds.change.requested', { before: state.settings, after: nextState.settings });
      saveStateFile(nextState);
      operations.audit(session.username, 'thresholds.changed', { settings: nextState.settings });

      if (typeof syncStateToFirebase === "function") {
        try {
          await syncStateToFirebase(nextState);
        } catch (err) {
          console.warn("Firebase sync failed:", err.message);
        }
      }

      return sendJson(res, 200, stateViewGetter());
    }

    // ===========================
    // SENSORS
    // ===========================

    if (req.method === "GET" && pathname === "/api/sensors") {
      if (!auth.getRequestSession(req)) {
        return sendJson(res, 401, { error: "Not authenticated" });
      }
      const state = stateViewGetter();

      return sendJson(res, 200, {
        live: state.live,
        prediction: state.prediction,
        nodes: state.nodes,
        alerts: state.alerts,
        history: state.history,
        settings: state.settings,
        connection: state.connection,
      });
    }

    if (req.method === "POST" && pathname === "/api/sensors") {
      if (!hasValidSensorKey(req)) {
        return sendJson(res, 401, { error: 'Invalid sensor credentials' });
      }
      const rate = checkSensorRate(clientIp(req));
      if (!rate.allowed) return sendRateLimit(res, rate.retryAfter);

      let payload;

      try {
        payload = await readJsonBody(req);
      } catch (err) {
        return sendBodyError(req, res, err);
      }

      const validation = validateSensorsPayload(payload);

      if (!validation.ok) {
        return sendJson(res, 400, {
          error: validation.error,
        });
      }

      if (!sensorMayWriteNode(req, extractTelemetry(payload).nodeId)) {
        return sendJson(res, 403, { error: 'Sensor credential does not authorize this node' });
      }
      try {
        const updatedState = await applyIncomingTelemetry(payload);
        const { nodeId } = extractTelemetry(payload);
        const node = updatedState.nodes.find((entry) => entry.id === nodeId);
        return sendJson(res, 200, {
          ok: true,
          node: node ? { id: node.id, led: Boolean(node.led), buzzer: Boolean(node.buzzer) } : null,
          deviceConfig: deviceConfig(updatedState),
        });
      } catch (err) {
        console.error('Telemetry ingest failed');

        return sendJson(res, err.statusCode === 503 ? 503 : 500, {
          error: "Telemetry ingest failed",
        });
      }
    }

    // ===========================
    // FIREBASE
    // ===========================

    if (req.method === "POST" && pathname === "/api/firebase") {
      if (!hasValidSensorKey(req)) {
        return sendJson(res, 401, { error: 'Invalid sensor credentials' });
      }
      const rate = checkSensorRate(clientIp(req));
      if (!rate.allowed) return sendRateLimit(res, rate.retryAfter);

      let payload;

      try {
        payload = await readJsonBody(req);
      } catch (err) {
        return sendBodyError(req, res, err);
      }

      const validation = validateSensorsPayload(payload);

      if (!validation.ok) {
        return sendJson(res, 400, {
          error: validation.error,
        });
      }

      if (!sensorMayWriteNode(req, extractTelemetry(payload).nodeId)) {
        return sendJson(res, 403, { error: 'Sensor credential does not authorize this node' });
      }
      try {
        const updatedState = await applyIncomingTelemetry(payload);
        const { nodeId } = extractTelemetry(payload);
        const node = updatedState.nodes.find((entry) => entry.id === nodeId);
        return sendJson(res, 200, {
          ok: true,
          node: node ? { id: node.id, led: Boolean(node.led), buzzer: Boolean(node.buzzer) } : null,
          deviceConfig: deviceConfig(updatedState),
        });
      } catch (err) {
        console.error('Firebase ingest failed');

        return sendJson(res, err.statusCode === 503 ? 503 : 500, {
          error: "Firebase ingest failed",
        });
      }
    }

    // ===========================
    // SETTINGS
    // ===========================

    if (req.method === "GET" && pathname === "/api/settings") {
      return sendJson(res, 200, configGetter());
    }

    if (req.method === "POST" && pathname === "/api/settings") {
      let payload;

      try {
        payload = await readJsonBody(req);
      } catch (err) {
        return sendBodyError(req, res, err);
      }

      const validation = validateSettingsPayload(payload);

      if (!validation.ok) {
        return sendJson(res, 400, {
          error: validation.error,
        });
      }

      const config = {
        ...configGetter(),
      };

      if (payload.notifications) {
        config.notifications = {
          ...(config.notifications || {}),
          ...payload.notifications,
          predictionAlerts: false,
        };
      }

      if (payload.recipients) {
        config.recipients = {
          ...(config.recipients || {}),
          ...payload.recipients,
        };
      }

      operations.audit(session.username, 'notifications.change.requested', { fields: Object.keys(payload) });
      saveConfigFile(config);
      operations.audit(session.username, 'notifications.changed', { fields: Object.keys(payload) });

      return sendJson(res, 200, {
        ok: true,
        config,
      });
    }

    // ===========================
    // TEST EMAIL
    // ===========================

    if (req.method === "POST" && pathname === "/api/test-email") {
      operations.audit(session.username, 'email.test.requested');
      const config = configGetter();
      const recipients = resolveRecipients(config);

      try {
        const result = await sendAlertEmail(
          {
            level: "danger",
            title: "HEATSAFE test alert",
            desc: "This is a test email triggered manually from the Settings page — SMTP is configured and working correctly.",
          },
          recipients
        );

        if (typeof recordNotification === "function") {
          recordNotification({
            title: "Test email",
            recipients,
            sent: Boolean(result.sent),
            reason: result.reason || null,
          });
        }

        if (!result.sent) {
          return sendJson(res, 200, { ok: false, reason: result.reason });
        }

        return sendJson(res, 200, { ok: true, recipients: result.recipients });
      } catch (err) {
        if (typeof recordNotification === "function") {
          recordNotification({
            title: "Test email",
            recipients,
            sent: false,
            reason: err.message,
          });
        }
        return sendJson(res, 500, { ok: false, reason: err.message });
      }
    }

    return null;
  };
}

module.exports = { createApiRouter, readJsonBody, sendBodyError };
