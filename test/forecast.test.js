const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSafetyForecast, computeHeatIndexC, MODEL_VERSION } = require('../lib/telemetry');
const { buildPublicState } = require('../lib/stateView');
const { evaluateForecasts } = require('../lib/forecastEvaluation');
const origin = Date.parse('2026-09-06T00:00:00Z');
const at = (minute) => new Date(origin + minute * 60000).toISOString();
function history(minutes, temp = () => 35.8) {
  return { sampledAt: minutes.map(at), temperature: minutes.map(temp), humidity: minutes.map(() => 71) };
}
function forecast(past, minute = 10, extra = {}) {
  return buildSafetyForecast({ nodeId: 'A', history: past, current: { temperature: 35.8, humidity: 71, heatIndex: 54 }, settings: { predictionInterval: 30 }, timestamp: at(minute), ...extra });
}
test('null and invalid readings cannot become zero-valued forecast observations', () => {
  const past = history([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(forecast(past, 10, { current: { temperature: null, humidity: 71 } }).available, false);
  past.temperature.fill(null);
  assert.equal(forecast(past).available, false);
  assert.equal(forecast(past, 10, { timestamp: 'invalid' }).available, false);
});
test('duplicate timestamps do not satisfy the minimum observation count', () => {
  assert.equal(forecast(history(Array(30).fill(0)), 1).available, false);
});
test('a returning sensor must rebuild continuous history after an outage', () => {
  assert.equal(forecast(history(Array.from({ length: 11 }, (_, i) => i)), 30).available, false);
});
test('irregular sample intervals produce a forecast at the requested elapsed horizon', () => {
  const result = forecast(history([0, 2, 7], (m) => 30 + m * 0.05), 10, {
    current: { temperature: 30.5, humidity: 71, heatIndex: computeHeatIndexC(30.5, 71) },
    settings: { predictionInterval: 30, samplingInterval: 300 },
  });
  assert.equal(result.temperature, 32);
  assert.equal(result.riskCategory, require('../shared/heatRisk.mjs').classifyHeatIndex(result.heatIndex));
  assert.equal(result.validAt, at(40));
});
test('fresh forecasts expire when their horizon passes or settings change', () => {
  const prediction = forecast(history(Array.from({ length: 10 }, (_, i) => i)));
  const state = { nodes: [{ id: 'A', status: 'online', lastSeen: at(10) }], settings: { predictionInterval: 30 }, prediction };
  assert.equal(buildPublicState(state, origin + 10 * 60000).prediction.available, true);
  state.settings.predictionInterval = 60;
  assert.equal(buildPublicState(state, origin + 10 * 60000).prediction.available, false);
  state.settings = { predictionInterval: 30, samplingInterval: 3600 };
  assert.equal(buildPublicState(state, origin + 41 * 60000).prediction.available, false);
  assert.equal(prediction.modelVersion, MODEL_VERSION);
});
test('missing timestamps stay unknown and legacy forecast versions cannot appear ready', () => {
  const view = buildPublicState({ connection: { lastTelemetryAt: null }, nodes: [] }, origin);
  assert.equal(view.connection.lastTelemetryAt, null);
  const prediction = forecast(history(Array.from({ length: 10 }, (_, i) => i)));
  prediction.modelVersion = 'safety-trend-v1';
  assert.equal(buildPublicState({ prediction, nodes: [{ id: 'A', lastSeen: at(10), status: 'online' }] }, origin + 10 * 60000).prediction.available, false);
});
test('evaluation reports no score for absent or unmatched observations', () => {
  assert.equal(evaluateForecasts({}).successRatePercent, null);
  const result = evaluateForecasts({ nodeHistory: { A: history(Array.from({ length: 11 }, (_, i) => i)) } });
  assert.equal(result.forecastsIssued, 1);
  assert.equal(result.matchedForecasts, 0);
  assert.equal(result.successRatePercent, null);
});
test('chronological evaluation scores known constant data and future jumps correctly', () => {
  const fixture = history(Array.from({ length: 41 }, (_, i) => i));
  const state = { nodeHistory: { A: fixture } };
  const stable = evaluateForecasts(state);
  assert.equal(stable.matchedForecasts, 1);
  assert.equal(stable.maeC, 0);
  assert.equal(stable.successRatePercent, 100);
  fixture.temperature[40] = 40;
  const jump = evaluateForecasts(state);
  assert.equal(jump.matchedForecasts, 1);
  assert.equal(jump.successRatePercent, 0);
  assert.ok(jump.maeC > 2);
});
