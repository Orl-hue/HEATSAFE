const { buildPublicState } = require('./stateView');
const { nodeStaleTimeoutMs } = require('./deviceConfig');

// This is the anonymous API contract. Never spread internal state or node
// objects here: new administrative fields must remain private by default.
function publicDashboard(state, now = Date.now()) {
  const view = buildPublicState(state, now);
  return {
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

module.exports = { publicDashboard };
