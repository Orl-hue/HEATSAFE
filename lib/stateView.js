const { MODEL_VERSION, validReading } = require('./telemetry');
const { nodeStaleTimeoutMs } = require('./deviceConfig');
const { classifyHeatIndex } = require('../shared/heatRisk.cjs');
const { DEFAULT_SAMPLING_INTERVAL_SECONDS } = require('../shared/initialState.cjs');

function finiteTimestamp(value) {
  if (value === null || value === undefined || value === '') return null;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}

function staleTimeoutMs(state) {
  const samplingSeconds = Number(state?.settings?.samplingInterval);
  const expectedSeconds = Number.isFinite(samplingSeconds) && samplingSeconds > 0
    ? samplingSeconds
    : DEFAULT_SAMPLING_INTERVAL_SECONDS;
  return Math.max(3 * 60 * 1000, expectedSeconds * 3 * 1000);
}

function buildPublicState(state, nowMs = Date.now()) {
  const timeoutMs = staleTimeoutMs(state);
  const freshNodeIds = new Set();
  let latestTelemetryMs = finiteTimestamp(state?.connection?.lastTelemetryAt);

  const nodes = Array.isArray(state?.nodes) ? state.nodes.map((node) => {
    const lastSeenMs = finiteTimestamp(node.lastSeen);
    if (lastSeenMs !== null && (latestTelemetryMs === null || lastSeenMs > latestTelemetryMs)) {
      latestTelemetryMs = lastSeenMs;
    }
    const fresh = lastSeenMs !== null && nowMs - lastSeenMs <= nodeStaleTimeoutMs(state, node) && nowMs >= lastSeenMs;
    if (fresh && node.status !== 'offline') freshNodeIds.add(node.id);
    const riskCategory = classifyHeatIndex(node.hi); // Also correct legacy saved records.
    if (fresh) return { ...node, riskCategory };
    return { ...node, riskCategory, status: 'offline', cat: 'offline' };
  }) : [];

  const connectionOnline = freshNodeIds.size > 0;
  const connection = {
    ...(state?.connection || {}),
    status: connectionOnline ? 'online' : 'offline',
    lastTelemetryAt: latestTelemetryMs === null ? null : new Date(latestTelemetryMs).toISOString(),
    staleAfterSeconds: Math.round(timeoutMs / 1000),
  };

  const storedPrediction = state?.prediction && typeof state.prediction === 'object'
    ? state.prediction
    : {};
  const generatedAtMs = finiteTimestamp(storedPrediction.generatedAt);
  const sourceFresh = storedPrediction.nodeId && freshNodeIds.has(storedPrediction.nodeId);
  const predictionFresh = storedPrediction.available === true &&
    storedPrediction.modelVersion === MODEL_VERSION &&
    validReading(storedPrediction.temperature, storedPrediction.humidity) &&
    typeof storedPrediction.heatIndex === 'number' && Number.isFinite(storedPrediction.heatIndex) &&
    Number(storedPrediction.horizonMinutes) === Number(state?.settings?.predictionInterval || 30) &&
    finiteTimestamp(storedPrediction.validAt) > nowMs &&
    generatedAtMs !== null &&
    nowMs >= generatedAtMs &&
    nowMs - generatedAtMs <= timeoutMs &&
    sourceFresh;

  let prediction = { ...storedPrediction };
  if (!predictionFresh && storedPrediction.available === true) {
    prediction = {
      ...storedPrediction,
      available: false,
      status: 'stale',
      reason: 'Forecast expired or its source data or settings changed. Waiting for fresh telemetry.',
      temperature: null,
      humidity: null,
      heatIndex: null,
      confidence: null,
      quality: 'unavailable',
      validAt: null,
    };
  } else if (storedPrediction.available !== true) {
    const isCurrentForecast = storedPrediction.modelVersion === MODEL_VERSION;
    const stale = !connectionOnline && latestTelemetryMs !== null;
    prediction = {
      ...storedPrediction,
      available: false,
      status: stale ? 'stale' : isCurrentForecast ? storedPrediction.status || 'collecting' : 'collecting',
      reason: stale
        ? 'Forecast unavailable because no sensor node is reporting fresh data.'
        : isCurrentForecast
        ? storedPrediction.reason
        : 'Waiting for new per-node telemetry before generating a forecast.',
      temperature: null,
      humidity: null,
      heatIndex: null,
      confidence: null,
      quality: 'unavailable',
      validAt: null,
    };
  }

  prediction.riskCategory = classifyHeatIndex(prediction.available ? prediction.heatIndex : null);
  const settings = { ...state.settings };
  delete settings.realtimeSync;
  delete settings.offlineCaching;
  const maintenance = {
    lastCheckAt: Number.isFinite(state.maintenanceAt) ? new Date(state.maintenanceAt).toISOString() : null,
    schedulerLastSeenAt: Number.isFinite(state.schedulerAt) ? new Date(state.schedulerAt).toISOString() : null,
    schedulerRecent: Number.isFinite(state.schedulerAt) && nowMs >= state.schedulerAt && nowMs - state.schedulerAt <= 180000,
  };
  return { ...state, settings, nodes, connection, prediction, maintenance };
}

module.exports = { buildPublicState, staleTimeoutMs };
