const { buildSafetyForecast, computeHeatIndexC, MODEL_VERSION, validReading } = require('./telemetry');
const { DEFAULT_SAMPLING_INTERVAL_SECONDS } = require('../shared/initialState.cjs');

// R² is undefined with fewer than two matches or constant observed targets.
// Negative values are meaningful: worse than predicting the target mean.
function regressionR2(observed, errors) {
  if (observed.length < 2 || observed.length !== errors.length) return null;
  const mean = observed.reduce((sum, value) => sum + value, 0) / observed.length;
  const total = observed.reduce((sum, value) => sum + (value - mean) ** 2, 0);
  return total === 0 ? null : 1 - errors.reduce((sum, value) => sum + value ** 2, 0) / total;
}

// Chronological replay: only earlier readings are supplied to each forecast.
// This is a retrospective backtest, not measured deployed-model accuracy.
function evaluateForecasts(state, toleranceC = 2) {
  const settings = state.settings || {};
  const horizon = Number(settings.predictionInterval) || 30;
  const matchToleranceMs = Math.min(120000, Math.max(1000, (Number(settings.samplingInterval) || DEFAULT_SAMPLING_INTERVAL_SECONDS) * 1000));
  const errors = [];
  const baselineErrors = [];
  const observedTargets = [];
  let issued = 0;
  let misses = 0;
  let observedDanger = 0;
  let falseAlarms = 0;
  let predictedDanger = 0;
  let excluded = 0;
  let nodesWithHistory = 0;
  for (const [nodeId, history] of Object.entries(state.nodeHistory || {})) {
    const samples = [];
    for (let i = 0; i < (history.sampledAt || []).length; i++) {
      const timestamp = history.sampledAt[i];
      const temperature = history.temperature?.[i];
      const humidity = history.humidity?.[i];
      if (!timestamp || !Number.isFinite(Date.parse(timestamp)) || !validReading(temperature, humidity)) {
        excluded++;
        continue;
      }
      samples.push({ timestamp, time: Date.parse(timestamp), temperature: Number(temperature), humidity: Number(humidity), heatIndex: computeHeatIndexC(temperature, humidity) });
    }
    const sorted = [...new Map(samples.sort((a, b) => a.time - b.time).map((s) => [s.time, s])).values()];
    if (sorted.length) nodesWithHistory++;
    const past = { sampledAt: [], temperature: [], humidity: [], heatIndex: [] };
    let nextIssue = -Infinity;
    for (let i = 0; i < sorted.length; i++) {
      const current = sorted[i];
      if (current.time >= nextIssue) {
        const forecast = buildSafetyForecast({ nodeId, history: past, current, settings, timestamp: current.timestamp });
        if (forecast.available) {
          issued++;
          nextIssue = current.time + horizon * 60000;
          const target = Date.parse(forecast.validAt);
          let nearest;
          for (let j = i + 1; j < sorted.length; j++) {
            const candidate = sorted[j];
            if (candidate.time > target + matchToleranceMs) break;
            if (Math.abs(candidate.time - target) <= matchToleranceMs &&
                (!nearest || Math.abs(candidate.time - target) < Math.abs(nearest.time - target))) nearest = candidate;
          }
          if (nearest) {
            errors.push(forecast.heatIndex - nearest.heatIndex);
            observedTargets.push(nearest.heatIndex);
            baselineErrors.push(current.heatIndex - nearest.heatIndex);
            const threshold = Number(settings.dangerThreshold) || 42;
            const actualDanger = nearest.heatIndex >= threshold;
            const wouldAlert = forecast.heatIndex >= threshold;
            observedDanger += Number(actualDanger);
            predictedDanger += Number(wouldAlert);
            misses += Number(actualDanger && !wouldAlert);
            falseAlarms += Number(!actualDanger && wouldAlert);
          }
        }
      }
      past.sampledAt.push(current.timestamp);
      past.temperature.push(current.temperature);
      past.humidity.push(current.humidity);
      past.heatIndex.push(current.heatIndex);
    }
  }
  const n = errors.length;
  const mean = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;
  const round = (v) => Math.round(v * 100) / 100;
  const r2 = regressionR2(observedTargets, errors);
  return {
    modelVersion: MODEL_VERSION,
    evaluation: 'Retrospective per-node backtest; data provenance must be verified before claiming real-world accuracy',
    horizonMinutes: horizon,
    successDefinition: `Absolute heat-index error <= ${toleranceC} C (reporting tolerance, not a safety certification)`,
    nodesWithHistory,
    forecastsIssued: issued,
    matchedForecasts: n,
    unmatchedForecasts: issued - n,
    excludedInvalidReadings: excluded,
    successRatePercent: n ? round(100 * errors.filter((e) => Math.abs(e) <= toleranceC).length / n) : null,
    maeC: n ? round(mean(errors.map(Math.abs))) : null,
    rmseC: n ? round(Math.sqrt(mean(errors.map((e) => e * e)))) : null,
    r2: r2 === null ? null : round(r2),
    r2UnavailableReason: r2 !== null ? null : n < 2 ? 'At least two matched forecasts are required' : 'Observed targets have zero variance',
    persistenceBaselineMaeC: n ? round(mean(baselineErrors.map(Math.abs))) : null,
    dangerEvents: observedDanger,
    missedDangerEvents: misses,
    dangerRecallPercent: observedDanger ? round(100 * (observedDanger - misses) / observedDanger) : null,
    falseAlarmPercent: predictedDanger ? round(100 * falseAlarms / predictedDanger) : null,
  };
}

module.exports = { evaluateForecasts, regressionR2 };
