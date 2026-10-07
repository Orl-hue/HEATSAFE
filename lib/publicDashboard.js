const { buildPublicState } = require('./stateView');
const { deviceConfig, nodeStaleTimeoutMs } = require('./deviceConfig');

// This is the anonymous API contract. Never spread internal state or node
// objects here: new administrative fields must remain private by default.
function publicDashboard(state, now = Date.now()) {
  const view = buildPublicState(state, now);
  return {
    samplingIntervalSeconds: deviceConfig(state).samplingIntervalSeconds,
    locations: view.nodes.map(node => {
      const received = Date.parse(node.lastSeen);
      const current = ['online', 'low-battery'].includes(node.status) && Number.isFinite(received);
      const number = value => current && Number.isFinite(value) ? value : null;
      return {
        name: typeof node.name === 'string' ? node.name : 'Monitoring location',
        status: current ? 'current' : 'unavailable',
        observedAt: Number.isFinite(received) ? new Date(received).toISOString() : null,
        validUntil: current ? new Date(received + nodeStaleTimeoutMs(state, node)).toISOString() : null,
        temperature: number(node.temp),
        humidity: number(node.hum),
        heatIndex: number(node.hi),
      };
    }),
  };
}

// Publish only the same environmental fields as the live viewer. Device IDs,
// coordinates, battery, credentials and operational notes remain private.
function publicHistory(state, locationIndex, now = Date.now()) {
  const node = state?.nodes?.[locationIndex];
  const history = node && state?.nodeHistory?.[node.id];
  const timestamps = Array.isArray(history?.sampledAt) ? history.sampledAt : [];
  const readings = [];
  for (let i = Math.max(0, timestamps.length - 720); i < timestamps.length; i++) {
    const time = Date.parse(timestamps[i]);
    if (!Number.isFinite(time) || time > now || time < now - 7 * 86400000) continue;
    const number = key => Number.isFinite(history[key]?.[i]) ? history[key][i] : null;
    readings.push({ observedAt: new Date(time).toISOString(), temperature: number('temperature'), humidity: number('humidity'), heatIndex: number('heatIndex') });
  }
  readings.sort((a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt));
  return { readings, source: 'rolling-history', limit: 720 };
}

module.exports = { publicDashboard, publicHistory };
