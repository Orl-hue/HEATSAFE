require('dotenv').config();

const http = require('http');
const fs = require('fs');
const path = require('path');

const { normalizeTelemetryPayload, MODEL_VERSION } = require('./lib/telemetry');
const { createInitialState } = require('./shared/initialState.mjs');
const { createInitialConfig } = require('./shared/initialConfig');
const { readStateFromFirebase, syncStateToFirebase } = require('./lib/firebase');
const { resolveRecipients } = require('./lib/email');
const { createApiRouter, readJsonBody, sendBodyError } = require('./routes/apiRouter');
const operations = require('./lib/operations');
const { backupKey, writeScheduledBackup } = require('./lib/backup');
const { queueEmail, processOutbox } = require('./lib/outbox');
const { monitorDeviceHealth, isHealthJobCurrent } = require('./lib/deviceHealth');
const { ensureSeedUser } = require('./lib/auth');
const { isProduction, validateRuntimeConfig } = require('./lib/runtimeConfig');
const { buildPublicState } = require('./lib/stateView');
const { createHistoryArchive } = require('./lib/mysqlArchive');
const { serialTasks } = require('./lib/serialTasks');
const storage = require('./lib/appStorage');
const { createPostgresStore } = require('./lib/postgresStore');
const { bufferedResponse } = require('./lib/bufferedResponse');
const { publicDashboard } = require('./lib/publicDashboard');
const { safeEqualText } = require('./lib/security');
const serverless = process.env.VERCEL === '1';

const root = __dirname;
const runtime = validateRuntimeConfig();
const historyArchive = createHistoryArchive();
const appStore = storage.storageMode() === 'postgres' ? createPostgresStore() : null;

const STATE_FILE = path.join(runtime.dataDir, 'state.json');
const CONFIG_FILE = path.join(runtime.dataDir, 'config.json');

// Vite builds the frontend into the root "dist" folder.
const CLIENT_DIST = path.join(root, 'dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const initialConfig = createInitialConfig();
const initialState = createInitialState(MODEL_VERSION);

function loadConfigFile() {
  try {
    if (!appStore && !fs.existsSync(CONFIG_FILE)) {
      return structuredClone(initialConfig);
    }

    const parsed = appStore ? storage.readDocument('config') : JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
    const { firebase: _legacyFirebase, ...persistedConfig } = parsed;

    return {
      ...initialConfig,
      ...persistedConfig,
      notifications: {
        ...initialConfig.notifications,
        ...(parsed.notifications || {}),
        predictionAlerts: false
      },
      recipients: {
        ...initialConfig.recipients,
        ...(parsed.recipients || {}),
        extra: Array.isArray(parsed.recipients && parsed.recipients.extra)
          ? parsed.recipients.extra
          : initialConfig.recipients.extra
      }
    };
  } catch (err) {
    console.warn("Unable to read persisted config, using defaults:", err.message);
    if (appStore || isProduction()) throw err;
    return structuredClone(initialConfig);
  }
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2), { encoding: 'utf8', mode: 0o600, flush: true });
  fs.renameSync(temporary, file);
}

function saveConfigFile(nextConfig) {
  const value = nextConfig === undefined ? config : nextConfig;
  if (appStore) storage.writeDocument('config', value);
  else writeJsonAtomic(CONFIG_FILE, value);
  config = value;
}

function loadStateFile() {
  try {
    if (!appStore && !fs.existsSync(STATE_FILE)) {
      return structuredClone(initialState);
    }

    const parsed = appStore ? storage.readDocument('state') : JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));

    return {
      ...initialState,
      ...parsed,

      live: {
        ...initialState.live,
        ...(parsed.live || {})
      },

      prediction: {
        ...initialState.prediction,
        ...(parsed.prediction || {})
      },

      history: {
        ...initialState.history,
        ...(parsed.history || {})
      },

      nodeHistory: parsed.nodeHistory && typeof parsed.nodeHistory === 'object' && !Array.isArray(parsed.nodeHistory)
        ? parsed.nodeHistory
        : {},

      nodes: Array.isArray(parsed.nodes)
        ? parsed.nodes
        : initialState.nodes,

      alerts: Array.isArray(parsed.alerts)
        ? parsed.alerts
        : initialState.alerts,

      notificationLog: Array.isArray(parsed.notificationLog)
        ? parsed.notificationLog
        : initialState.notificationLog,

      settings: {
        ...initialState.settings,
        ...(parsed.settings || {})
      },

      connection: {
        ...initialState.connection,
        ...(parsed.connection || {})
      }
    };
  } catch (err) {
    console.warn("Unable to read persisted state, using defaults:", err.message);
    if (appStore || isProduction()) throw err;
    return structuredClone(initialState);
  }
}

// Accepts an optional replacement state (used by the API router after it
// merges an incoming PATCH-style payload); falls back to persisting the
// current in-memory `state` when called with no argument, exactly like the
// telemetry ingest path does.
function saveStateFile(nextState) {
  const value = nextState === undefined ? state : nextState;
  if (appStore) storage.writeDocument('state', value);
  else writeJsonAtomic(STATE_FILE, value);
  state = value;
}

let state = appStore ? structuredClone(initialState) : loadStateFile();
let config = appStore ? structuredClone(initialConfig) : loadConfigFile();

if (!appStore) ensureSeedUser();

function runOperational(task) {
  if (!appStore) return task();
  return appStore.run(async () => {
    const previousState = state, previousConfig = config;
    try { state = loadStateFile(); config = loadConfigFile(); return await task(); }
    finally { state = previousState; config = previousConfig; }
  });
}

// Appends an entry to the notification log (bounded to the most recent 50)
// and persists it. Used both for automatic threshold-triggered alert
// emails and manual test sends from Settings, so the dashboard has one
// real, honest record of every email HEATSAFE has actually tried to send
// — this is what stands in for the proposal's "SMS Notification Logs"
// module now that SMS has been replaced with email.
function recordNotification({ title, recipients, sent, reason }) {
  operations.audit('system', 'email.attempt.result', { title, recipientCount: recipients?.length || 0, acceptedByTransport: Boolean(sent) });
  if (!Array.isArray(state.notificationLog)) {
    state.notificationLog = [];
  }

  state.notificationLog = [
    {
      title,
      recipients: Array.isArray(recipients) ? recipients : [],
      sent: Boolean(sent),
      reason: reason || null,
      time: new Date().toISOString(),
    },
    ...state.notificationLog,
  ].slice(0, 50);

  saveStateFile();
}

async function hydrateStateFromFirebase() {
  try {
    const payload = await readStateFromFirebase();

    if (!payload || typeof payload !== "object") {
      return false;
    }

    state = {
      ...state,
      ...payload,
      live: {
        ...state.live,
        ...(payload.live || {})
      },
      prediction: {
        ...state.prediction,
        ...(payload.prediction || {})
      },
      history: {
        ...state.history,
        ...(payload.history || {})
      },
      nodeHistory: payload.nodeHistory && typeof payload.nodeHistory === 'object' && !Array.isArray(payload.nodeHistory)
        ? payload.nodeHistory
        : state.nodeHistory,
      settings: {
        ...state.settings,
        ...(payload.settings || {})
      },
      connection: {
        ...state.connection,
        ...(payload.connection || {})
      },
      nodes: Array.isArray(payload.nodes)
        ? payload.nodes
        : state.nodes,
      alerts: Array.isArray(payload.alerts)
        ? payload.alerts
        : state.alerts,
      notificationLog: Array.isArray(payload.notificationLog)
        ? payload.notificationLog
        : state.notificationLog
    };

    saveStateFile();
    return true;

  } catch (err) {
    console.warn("Unable to read Firebase state:", err.message);
    return false;
  }
}

const applyIncomingTelemetry = serialTasks(async (payload) => {
  const normalized = normalizeTelemetryPayload(payload, state);

  const nodeIndex = state.nodes.findIndex(
    (node) => node.id === normalized.node.id
  );

  if (nodeIndex < 0 && state.nodes.length >= 100) throw new Error('Maximum sensor node count reached');
  // Commit the observation and available forecast together before acknowledging
  // the device or changing operational state. No silent JSON fallback on failure.
  if (historyArchive) await historyArchive.append(normalized);

  const baseNode =
    nodeIndex >= 0
      ? state.nodes[nodeIndex]
      : {
          id: normalized.node.id,
          name: normalized.node.name,
          lat: normalized.node.lat,
          lng: normalized.node.lng,
          temp: state.live.temperature,
          hum: state.live.humidity,
          pres: state.live.pressure,
          batt: state.live.battery,
          solar: state.live.solar,
          signal: state.live.signal,
          hi: state.live.heatIndex,
          status: "online",
          cat: "caution",
        };

  const nextNode = {
    ...baseNode,
    ...normalized.node,
    lastSeen: normalized.sampledAt,
  };

  if (nextNode.status === "offline") {
    nextNode.cat = "offline";
  }

  if (nodeIndex >= 0) {
    state.nodes[nodeIndex] = nextNode;
  } else {
    if (state.nodes.length >= 100) {
      throw new Error('Maximum sensor node count reached');
    }
    state.nodes.push(nextNode);
  }

  state.live = {
    ...state.live,
    ...(normalized.live || {}),
  };

  state.prediction = {
    ...state.prediction,
    ...(normalized.prediction || {}),
  };

  state.connection = {
    ...state.connection,
    ...(normalized.connection || {}),
  };

  if (!state.history || typeof state.history !== "object") {
    state.history = {
      sampledAt: [],
      temperature: [],
      humidity: [],
      pressure: [],
      heatIndex: [],
      signal: [],
      solar: [],
      maxSamples: 720,
    };
  }

  if (!state.nodeHistory || typeof state.nodeHistory !== 'object' || Array.isArray(state.nodeHistory)) {
    state.nodeHistory = {};
  }

  const maxSamples =
    Number(state.history.maxSamples) > 0
      ? Number(state.history.maxSamples)
      : 720;

  function appendHistory(key, value) {
    if (!Array.isArray(state.history[key])) {
      state.history[key] = [];
    }

    state.history[key].push(value);

    while (state.history[key].length > maxSamples) {
      state.history[key].shift();
    }
  }

  const timestamp = normalized.sampledAt || new Date().toISOString();

  appendHistory("sampledAt", timestamp);
  appendHistory("temperature", state.live.temperature);
  appendHistory("humidity", state.live.humidity);
  appendHistory("pressure", state.live.pressure);
  appendHistory("heatIndex", state.live.heatIndex);
  appendHistory("signal", state.live.signal);
  appendHistory("solar", state.live.solar);

  const nodeHistory = state.nodeHistory[nextNode.id] && typeof state.nodeHistory[nextNode.id] === 'object'
    ? state.nodeHistory[nextNode.id]
    : { sampledAt: [], temperature: [], humidity: [], heatIndex: [] };
  state.nodeHistory[nextNode.id] = nodeHistory;
  for (const [key, value] of Object.entries({
    sampledAt: timestamp,
    temperature: nextNode.temp,
    humidity: nextNode.hum,
    heatIndex: nextNode.hi,
  })) {
    if (!Array.isArray(nodeHistory[key])) nodeHistory[key] = [];
    nodeHistory[key].push(value);
    while (nodeHistory[key].length > maxSamples) nodeHistory[key].shift();
  }

  const alertLevel =
    nextNode.cat === "extreme"
      ? "extreme"
      : nextNode.cat === "danger"
      ? "danger"
      : nextNode.cat === "offline"
      ? "offline"
      : "resolved";

  const alertTitle = `${
    alertLevel === "resolved" ? "Normal" : alertLevel
  } — ${nextNode.id} ${nextNode.name}`;

  if (!Array.isArray(state.alerts)) {
    state.alerts = [];
  }

  // Detect whether this is a genuinely new occurrence (vs. a node that was
  // already flagged and is just sending another routine telemetry update)
  // so we don't email on every single ingest cycle while a node sits in
  // the same danger/extreme state.
  const isNewOccurrence = operations.observeNode(nextNode, timestamp);

  const alertDesc = `Telemetry received at ${
    state.connection.lastSync || timestamp
  }.`;

  state.alerts = [
    {
      level: alertLevel,
      title: alertTitle,
      desc: alertDesc,
      time: "just now",
    },
    ...state.alerts.filter((alert) => alert.title !== alertTitle),
  ].slice(0, 6);

  if (isNewOccurrence && (alertLevel === "danger" || alertLevel === "extreme")) {
    const notifKey = alertLevel === "danger" ? "dangerAlerts" : "extremeAlerts";
    if (config.notifications && config.notifications[notifKey]) {
      const recipients = resolveRecipients(config);
      queueEmail({ level: alertLevel, title: alertTitle, desc: `${alertDesc} Observed local heat index; not an official PAGASA bulletin. Check current conditions before acting.` }, recipients, notifKey);
    }
  }

  saveStateFile();

  monitorDeviceHealth(state, config);
  try {
    await syncStateToFirebase(state);
  } catch (err) {
    console.warn("Unable to sync to Firebase:", err.message);
  }

  return state;
});

const handleApi = createApiRouter({
  hydrateStateFromFirebase,
  applyIncomingTelemetry,
  stateGetter: () => state,
  stateViewGetter: () => buildPublicState(state),
  configGetter: () => config,
  syncStateToFirebase,
  saveStateFile,
  saveConfigFile,
  recordNotification,
  historyArchive,
});

function serveStatic(req, res, pathname) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Invalid path');
  }

  const requestedPath = decodedPath === '/' ? 'index.html' : `.${decodedPath}`;
  const filePath = path.resolve(CLIENT_DIST, requestedPath);
  const relativePath = path.relative(CLIENT_DIST, filePath);
  if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    return res.end('Forbidden');
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      if (path.extname(decodedPath)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Not found');
      }
      // SPA fallback: unknown routes (e.g. client-side router paths) get
      // index.html so React Router / history-mode navigation still works.
      return fs.readFile(path.join(CLIENT_DIST, 'index.html'), (fallbackErr, indexData) => {
        if (fallbackErr) {
          res.writeHead(404, { 'Content-Type': 'text/plain' });
          return res.end(
            'Not found. Have you run `npm run build` yet? The server serves the built app from ./dist.'
          );
        }
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache',
        });
        res.end(indexData);
      });
    }

    const ext = path.extname(filePath);
    const cacheControl = relativePath.startsWith(`assets${path.sep}`)
      ? 'public, max-age=31536000, immutable'
      : 'no-cache';
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': cacheControl,
    });
    res.end(data);
  });
}

function applySecurityHeaders(res) {
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: https://*.tile.openstreetmap.org",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join('; '));
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (isProduction()) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
}

let backupFailure = false;
let backupTimer;
let outboxTimer;
async function readiness() {
  try {
    if (!serverless) fs.accessSync(path.join(CLIENT_DIST, 'index.html'), fs.constants.R_OK);
    if (!appStore) fs.accessSync(runtime.dataDir, fs.constants.R_OK | fs.constants.W_OK);
    await runOperational(() => { operations.readJournal(); });
    if (historyArchive && !await historyArchive.health()) throw new Error('Historical archive unavailable');
    if (backupFailure) throw new Error('Scheduled backup failed; check operator logs');
    return { ready: true };
  } catch (err) {
    console.warn('Readiness check failed:', err.message);
    return { ready: false };
  }
}

async function handleRequest(req, res) {
  applySecurityHeaders(res);
  let parsedUrl;

  try {
    parsedUrl = new URL(req.url, 'http://localhost');
  } catch (err) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: 'Invalid URL' }));
  }

  if (req.method === 'GET' && parsedUrl.pathname === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ status: 'ok', uptime: process.uptime() }));
  }

  if (req.method === 'GET' && parsedUrl.pathname === '/api/ready') {
    const result = await readiness();
    res.writeHead(result.ready ? 200 : 503, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    });
    return res.end(JSON.stringify(result));
  }

  if (parsedUrl.pathname.startsWith('/api/')) {
    try {
      if (parsedUrl.pathname === '/api/maintenance') {
        if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); return res.end(); }
        if (!process.env.CRON_SECRET || !safeEqualText(req.headers.authorization || '', `Bearer ${process.env.CRON_SECRET}`)) {
          res.writeHead(401, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          return res.end(JSON.stringify({ error: 'Unauthorized' }));
        }
        await maintenance();
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        return res.end(JSON.stringify({ ok: true }));
      }
      if (appStore && req.method === 'GET' && parsedUrl.pathname === '/api/public/dashboard') {
        const view = publicDashboard(await appStore.publicState());
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        return res.end(JSON.stringify(view));
      }
      if (appStore) {
        // Consume bounded bodies BEFORE taking the DB lock. Slow uploads must
        // not block monitoring/account operations inside an idle transaction.
        if (req.method === 'POST') {
          let timer;
          try {
            req.heatsafeParsedBody = await Promise.race([readJsonBody(req), new Promise((_, reject) => {
              timer = setTimeout(() => reject(Object.assign(new Error('Request timed out'), { statusCode: 408 })), 10000);
            })]);
          } catch (error) {
            if (error.statusCode === 408) {
              res.writeHead(408, { 'Content-Type': 'application/json', 'Connection': 'close', 'Cache-Control': 'no-store' });
              return res.end(JSON.stringify({ error: 'Request timed out' }));
            }
            return sendBodyError(req, res, error);
          } finally { clearTimeout(timer); }
        }
        const pending = bufferedResponse(res);
        try {
          await runOperational(async () => {
            const handled = await handleApi(req, pending, parsedUrl);
            if (handled === null) { pending.writeHead(404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); pending.end(JSON.stringify({ error: 'Not found' })); }
            pending.abortOnServerError();
          });
        } catch (error) {
          if (error.responseAborted) return pending.flush();
          throw error;
        }
        pending.flush();
        // Telemetry is already committed and acknowledged. Vercel keeps this
        // bounded maintenance promise alive; no continuous timers are needed.
        if (serverless && pending.statusCode < 400 && (
          (req.method === 'POST' && ['/api/sensors', '/api/firebase'].includes(parsedUrl.pathname)) ||
          (req.method === 'GET' && parsedUrl.pathname === '/api/state')
        )) {
          require('@vercel/functions').waitUntil(maintenance().catch(() => console.error('Request-driven maintenance failed')));
        }
        return;
      }
      const handled = await handleApi(req, res, parsedUrl);
      if (handled !== null) return;
    } catch (err) {
      console.error('API operation failed');
      res.writeHead(appStore ? 503 : 500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({ error: appStore ? 'Application database unavailable; please retry' : 'Internal server error' }));
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: 'Not found' }));
  }

  if (serverless) { res.writeHead(404); return res.end('Not found'); }
  return serveStatic(req, res, parsedUrl.pathname);
}

const server = http.createServer(handleRequest);

server.headersTimeout = 15000;
server.requestTimeout = 30000;
server.keepAliveTimeout = 5000;
server.maxHeadersCount = 100;

let initialization;
function initialize() {
  if (!initialization) initialization = initializeStorage().catch(error => { initialization = null; throw error; });
  return initialization;
}

async function initializeStorage() {
  if (historyArchive) {
    try { await historyArchive.initialize(); }
    catch {
      throw new Error('SQL archive startup validation failed. Check credentials, engine and schema privately; storage was not switched to JSON.');
    }
  }
  if (appStore) await appStore.initialize();
  await runOperational(() => { operations.readJournal(); ensureSeedUser(); });
  operations.escalationMinutes();
  if (process.env.BACKUP_DIR) {
    backupKey();
    const hours = Number(process.env.BACKUP_INTERVAL_HOURS || 24);
    if (!Number.isInteger(hours) || hours < 1 || hours > 168) throw new Error('BACKUP_INTERVAL_HOURS must be 1 to 168');
  }
  if (!appStore) await hydrateStateFromFirebase();
}

async function maintenance() {
  await runOperational(async () => {
    // Shared timestamp prevents concurrent warm instances from dispatching on
    // every poll. A rollback also rolls back the lease, allowing a later retry.
    if (serverless && Date.now() - (state.maintenanceAt || 0) < 60000) return;
    monitorDeviceHealth(state, config);
    await processOutbox(() => config, recordNotification, undefined, Date.now(), job => isHealthJobCurrent(job, state), serverless ? 1 : Infinity);
    if (serverless) { state.maintenanceAt = Date.now(); saveStateFile(); }
  });
}

async function start() {
  await initialize();
  await new Promise((resolve, reject) => {
    const onError = (err) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      console.log(`HEATSAFE server listening on ${runtime.host}:${runtime.port}`);
      if (!process.env.SENSOR_API_KEY && !process.env.SENSOR_KEY_HASHES) console.warn('Sensor ingestion is disabled: configure per-node SENSOR_KEY_HASHES on the server and a separate SENSOR_API_KEY on each device.');
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(runtime.port, runtime.host);
  });
  if (process.env.BACKUP_DIR) {
    const runBackup = async () => {
      try {
        await runOperational(() => {
        operations.audit('system', 'backup.scheduled.requested');
        writeScheduledBackup(state, config);
        operations.audit('system', 'backup.scheduled.completed');
        });
        backupFailure = false;
      } catch (error) {
        backupFailure = true;
        console.error('Scheduled backup failed:', error.message);
      }
    };
    runBackup();
    backupTimer = setInterval(runBackup, Number(process.env.BACKUP_INTERVAL_HOURS || 24) * 3600000);
    backupTimer.unref();
  }
  const dispatch = async () => {
    try {
      await maintenance();
    } catch (error) { console.error('Device health / email outbox failed:', error.message); }
  };
  dispatch();
  outboxTimer = setInterval(dispatch, 30000);
  outboxTimer.unref();
  return server;
}

server.on('close', () => {
  clearInterval(backupTimer); clearInterval(outboxTimer);
  historyArchive?.close().catch(() => console.error('Archive pool shutdown failed'));
  appStore?.close().catch(() => console.error('Application database pool shutdown failed'));
});

server.on('error', (err) => {
  console.error('Server failed:', err.message);
  process.exitCode = 1;
});

function shutdown(signal) {
  console.log(`${signal} received; shutting down.`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10000).unref();
}

if (!serverless) {
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

if (require.main === module) {
  start().catch((err) => {
    console.error('Startup failed:', err.message);
    process.exit(1);
  });
}

module.exports = { server, start, initialize, handleRequest, maintenance };
