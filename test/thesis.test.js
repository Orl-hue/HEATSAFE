const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyHeatIndex, HEAT_RISK_LABELS } = require('../shared/heatRisk.cjs');
const { normalizeTelemetryPayload } = require('../lib/telemetry');
const { buildPublicState } = require('../lib/stateView');
const { evaluateForecasts, regressionR2 } = require('../lib/forecastEvaluation');

test('thesis bands agree between backend, UI and exports independently of alarm thresholds', async () => {
  const { heatCategory } = await import('../src/lib/helpers.js');
  const { buildReportRows } = await import('../src/lib/reporting.mjs');
  for (const [hi, code] of [[26.9, 'below-caution'], [27, 'caution'], [32.9, 'caution'], [33, 'extreme-caution'], [41.9, 'extreme-caution'], [42, 'danger'], [51.9, 'danger'], [52, 'extreme-danger'], [null, 'unavailable'], [false, 'unavailable'], ['', 'unavailable'], [' ', 'unavailable'], [NaN, 'unavailable'], [Infinity, 'unavailable'], [[], 'unavailable']]) {
    assert.equal(classifyHeatIndex(hi), code);
    assert.equal(heatCategory(hi, 35, 40).label, HEAT_RISK_LABELS[code]);
    assert.equal(buildReportRows([{ hi }], '2026-09-09T00:00:00Z')[0].at(-1), HEAT_RISK_LABELS[code]);
  }
});

test('temperature and humidity suffice; risk category and configured alarm remain separate', () => {
  const result = normalizeTelemetryPayload({ nodeId: 'THESIS-TEST', temperature: 30, humidity: 70 }, { settings: { dangerThreshold: 34, extremeThreshold: 50 } });
  assert.equal(result.node.pres, null);
  assert.equal(result.node.hi, 35);
  assert.equal(result.node.riskCategory, 'extreme-caution');
  assert.equal(result.node.cat, 'danger');
  assert.equal(result.node.led, true);
  assert.equal(result.prediction.riskCategory, 'unavailable');
  const view = buildPublicState({ nodes: [{ ...result.node, riskCategory: 'incorrect', lastSeen: '2020-01-01T00:00:00Z' }], prediction: { available: false, heatIndex: 55, riskCategory: 'extreme-danger' } });
  assert.equal(view.nodes[0].riskCategory, 'extreme-caution');
  assert.equal(view.nodes[0].status, 'offline');
  assert.equal(view.prediction.riskCategory, 'unavailable');
});

test('evaluation R² uses matched future targets, preserves negative scores, and rejects undefined cases', () => {
  assert.equal(regressionR2([], []), null);
  assert.equal(regressionR2([3], [0]), null);
  assert.equal(regressionR2([3, 3], [0, 0]), null);
  assert.equal(regressionR2([1, 2, 3], [0, 0, 0]), 1);
  assert.equal(regressionR2([1, 2, 3], [1, 0, -1]), 0);
  assert.equal(regressionR2([1, 2, 3], [2, 2, 2]), -5);
  assert.equal(evaluateForecasts({}).r2, null);
});
