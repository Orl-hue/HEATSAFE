// Fresh installations in every environment start without invented telemetry.
// Return independent collections; persisted observations are loaded separately.
const DEFAULT_SAMPLING_INTERVAL_SECONDS = 30;

function createInitialState(modelVersion = null) {
  return {
    live: { temperature: null, humidity: null, pressure: null, heatIndex: null, battery: null, solar: null, signal: null },
    prediction: { available: false, status: 'collecting', reason: 'Waiting for timestamped readings from one sensor node.',
      temperature: null, humidity: null, heatIndex: null, confidence: null, quality: 'unavailable', riskCategory: 'unavailable',
      time: '+30 min', method: 'Time-aware node trend + NWS heat-index equation', modelVersion, observations: [] },
    nodes: [], alerts: [], notificationLog: [], nodeHistory: {},
    history: { sampledAt: [], temperature: [], humidity: [], pressure: [], heatIndex: [], signal: [], solar: [], maxSamples: 720 },
    settings: { dangerThreshold: 42, extremeThreshold: 52, predictionInterval: 30, samplingInterval: DEFAULT_SAMPLING_INTERVAL_SECONDS },
    connection: { status: 'offline', lastSync: 'Waiting for telemetry', lastTelemetryAt: null },
  };
}

function hasServerSettings(settings) {
  return settings && ['dangerThreshold', 'extremeThreshold', 'predictionInterval', 'samplingInterval']
    .every(key => typeof settings[key] === 'number' && Number.isFinite(settings[key]));
}

module.exports = { DEFAULT_SAMPLING_INTERVAL_SECONDS, createInitialState, hasServerSettings };
