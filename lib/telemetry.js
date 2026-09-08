// Heat-index calculation and short-range operational forecasting.
//
// The experimental Random Forest is intentionally not used here. It was
// trained on synthetic, same-time heat-index labels and cannot establish
// future forecasting skill. The operational forecast uses one sensor node's
// timestamped temperature/humidity trend and the NWS heat-index equation.

const MAX_FORECAST_SAMPLES = 720;
const MODEL_VERSION = 'safety-trend-v2';
const FORECAST_LOOKBACK_MS = 6 * 60 * 60 * 1000;
const MIN_FORECAST_SAMPLES = 4;

function toFahrenheit(celsius) {
  return celsius * 9 / 5 + 32;
}

function toCelsius(fahrenheit) {
  return (fahrenheit - 32) * 5 / 9;
}

function computeHeatIndexC(tempC, humidityPct) {
  if (tempC === null || tempC === undefined || humidityPct === null || humidityPct === undefined) {
    return null;
  }

  const temperature = Number(tempC);
  const humidity = Number(humidityPct);
  if (!Number.isFinite(temperature) || !Number.isFinite(humidity)) return null;

  const temperatureF = toFahrenheit(temperature);
  const relativeHumidity = Math.max(0, Math.min(100, humidity));
  const simpleF = 0.5 * (
    temperatureF +
    61.0 +
    (temperatureF - 68.0) * 1.2 +
    relativeHumidity * 0.094
  );
  let heatIndexF = (simpleF + temperatureF) / 2;

  if (heatIndexF >= 80) {
    heatIndexF =
      -42.379 +
      2.04901523 * temperatureF +
      10.14333127 * relativeHumidity -
      0.22475541 * temperatureF * relativeHumidity -
      0.00683783 * temperatureF * temperatureF -
      0.05481717 * relativeHumidity * relativeHumidity +
      0.00122874 * temperatureF * temperatureF * relativeHumidity +
      0.00085282 * temperatureF * relativeHumidity * relativeHumidity -
      0.00000199 * temperatureF * temperatureF * relativeHumidity * relativeHumidity;

    if (relativeHumidity < 13 && temperatureF >= 80 && temperatureF <= 112) {
      heatIndexF -= ((13 - relativeHumidity) / 4) *
        Math.sqrt((17 - Math.abs(temperatureF - 95)) / 17);
    } else if (relativeHumidity > 85 && temperatureF >= 80 && temperatureF <= 87) {
      heatIndexF += ((relativeHumidity - 85) / 10) * ((87 - temperatureF) / 5);
    }
  }

  return Math.round(toCelsius(heatIndexF) * 10) / 10;
}

function validReading(temperature, humidity) {
  const numeric = (value) => (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number.isFinite(Number(value));
  return numeric(temperature) && numeric(humidity) &&
    Number(temperature) >= -50 && Number(temperature) <= 80 &&
    Number(humidity) >= 0 && Number(humidity) <= 100;
}

function historySamples(history, current, timestamp, settings) {
  const sampledAt = Array.isArray(history?.sampledAt) ? history.sampledAt : [];
  const temperatures = Array.isArray(history?.temperature) ? history.temperature : [];
  const humidities = Array.isArray(history?.humidity) ? history.humidity : [];
  const nowMs = new Date(timestamp).getTime();
  const samples = [];

  for (let i = 0; i < sampledAt.length; i++) {
    if (!sampledAt[i] || !validReading(temperatures[i], humidities[i])) continue;
    const timeMs = new Date(sampledAt[i]).getTime();
    const temperature = Number(temperatures[i]);
    const humidity = Number(humidities[i]);
    if (!Number.isFinite(timeMs) || !Number.isFinite(temperature) || !Number.isFinite(humidity)) continue;
    if (timeMs > nowMs || timeMs < nowMs - FORECAST_LOOKBACK_MS) continue;

    samples.push({
      timestamp: new Date(timeMs).toISOString(),
      timeMs,
      temperature,
      humidity,
      heatIndex: computeHeatIndexC(temperature, humidity),
    });
  }

  samples.push({
    timestamp,
    timeMs: nowMs,
    temperature: Number(current.temperature),
    humidity: Number(current.humidity),
    heatIndex: computeHeatIndexC(current.temperature, current.humidity),
  });

  const sorted = samples
    .filter((sample) =>
      Number.isFinite(sample.timeMs) &&
      Number.isFinite(sample.temperature) &&
      Number.isFinite(sample.humidity) &&
      Number.isFinite(sample.heatIndex)
    )
    .sort((a, b) => a.timeMs - b.timeMs)
    .slice(-MAX_FORECAST_SAMPLES);
  const unique = [...new Map(sorted.map((sample) => [sample.timeMs, sample])).values()];
  const maxGapMs = Math.max(180000, (Number(settings?.samplingInterval) || 60) * 3000);
  // Only the contiguous run ending at the current observation is relevant.
  for (let i = unique.length - 1; i > 0; i--) {
    if (unique[i].timeMs - unique[i - 1].timeMs > maxGapMs) return unique.slice(i);
  }
  return unique;
}

function regressByElapsedTime(samples, key) {
  if (samples.length < MIN_FORECAST_SAMPLES) return null;
  const origin = samples[0].timeMs;
  const xs = samples.map((sample) => (sample.timeMs - origin) / 60000);
  const ys = samples.map((sample) => Number(sample[key]));
  if (ys.some((value) => !Number.isFinite(value))) return null;

  const count = samples.length;
  const meanX = xs.reduce((sum, value) => sum + value, 0) / count;
  const meanY = ys.reduce((sum, value) => sum + value, 0) / count;
  let numerator = 0;
  let denominator = 0;
  for (let i = 0; i < count; i++) {
    numerator += (xs[i] - meanX) * (ys[i] - meanY);
    denominator += (xs[i] - meanX) ** 2;
  }
  if (denominator === 0) return null;

  const slopePerMinute = numerator / denominator;
  const intercept = meanY - slopePerMinute * meanX;
  let residual = 0;
  let total = 0;
  for (let i = 0; i < count; i++) {
    const fitted = intercept + slopePerMinute * xs[i];
    residual += (ys[i] - fitted) ** 2;
    total += (ys[i] - meanY) ** 2;
  }

  return {
    origin,
    slopePerMinute,
    intercept,
    r2: total === 0 ? 1 : Math.max(0, 1 - residual / total),
  };
}

function observationSummary(samples) {
  return samples.slice(-24).map(({ timestamp, heatIndex }) => ({ timestamp, heatIndex }));
}

function unavailableForecast({
  nodeId,
  nodeName,
  timestamp,
  horizonMinutes,
  samples,
  reason,
  status = 'collecting',
}) {
  const observedMinutes = samples.length > 1
    ? Math.round(((samples[samples.length - 1].timeMs - samples[0].timeMs) / 60000) * 10) / 10
    : 0;

  return {
    available: false,
    status,
    reason,
    temperature: null,
    humidity: null,
    heatIndex: null,
    confidence: null,
    quality: 'unavailable',
    time: `+${horizonMinutes} min`,
    horizonMinutes,
    nodeId,
    nodeName,
    method: 'Time-aware node trend + NWS heat-index equation',
    modelVersion: MODEL_VERSION,
    generatedAt: timestamp,
    validAt: null,
    sampleCount: samples.length,
    observedMinutes,
    observations: observationSummary(samples),
  };
}

function buildSafetyForecast({
  nodeId,
  nodeName,
  history,
  current,
  settings,
  timestamp = new Date().toISOString(),
}) {
  const horizonMinutes = Math.max(1, Math.min(240, Number(settings?.predictionInterval) || 30));
  if (!timestamp || !Number.isFinite(Date.parse(timestamp)) || !validReading(current?.temperature, current?.humidity)) {
    return unavailableForecast({ nodeId, nodeName, timestamp: null, horizonMinutes, samples: [], status: 'invalid', reason: 'Current telemetry is incomplete or invalid.' });
  }
  const samples = historySamples(history, current, timestamp, settings);
  const observedMinutes = samples.length > 1
    ? (samples[samples.length - 1].timeMs - samples[0].timeMs) / 60000
    : 0;
  const minimumObservedMinutes = Math.min(10, Math.max(3, horizonMinutes / 3));

  if (samples.length < MIN_FORECAST_SAMPLES || observedMinutes < minimumObservedMinutes) {
    return unavailableForecast({
      nodeId,
      nodeName,
      timestamp,
      horizonMinutes,
      samples,
      reason: `Collecting at least ${Math.ceil(minimumObservedMinutes)} minutes of readings from this node.`,
    });
  }

  const temperatureTrend = regressByElapsedTime(samples, 'temperature');
  const humidityTrend = regressByElapsedTime(samples, 'humidity');
  if (!temperatureTrend || !humidityTrend) {
    return unavailableForecast({
      nodeId,
      nodeName,
      timestamp,
      horizonMinutes,
      samples,
      reason: 'The node history does not contain enough distinct timestamps for a forecast.',
    });
  }

  const latest = samples[samples.length - 1];
  const temperatureTarget = (latest.timeMs - temperatureTrend.origin) / 60000 + horizonMinutes;
  const humidityTarget = (latest.timeMs - humidityTrend.origin) / 60000 + horizonMinutes;
  const rawTemperature = temperatureTrend.intercept + temperatureTrend.slopePerMinute * temperatureTarget;
  const rawHumidity = humidityTrend.intercept + humidityTrend.slopePerMinute * humidityTarget;
  const currentTemperature = Number(current.temperature);
  const currentHumidity = Number(current.humidity);

  // Conservative bounds prevent a short noisy trend from creating an unsafe
  // runaway extrapolation while still allowing a genuine short-range change.
  const predictedTemperature = Math.round((
    currentTemperature + Math.max(-2, Math.min(2, rawTemperature - currentTemperature))
  ) * 10) / 10;
  const predictedHumidity = Math.round(Math.max(
    0,
    Math.min(100, currentHumidity + Math.max(-5, Math.min(5, rawHumidity - currentHumidity)))
  ));
  const predictedHeatIndex = computeHeatIndexC(predictedTemperature, predictedHumidity);
  const validAt = new Date(new Date(timestamp).getTime() + horizonMinutes * 60000).toISOString();
  const quality = observedMinutes >= horizonMinutes && samples.length >= 10
    ? 'high'
    : observedMinutes >= horizonMinutes / 2
    ? 'medium'
    : 'low';
  const delta = predictedHeatIndex - Number(current.heatIndex);

  return {
    available: true,
    status: 'ready',
    reason: null,
    temperature: predictedTemperature,
    humidity: predictedHumidity,
    heatIndex: predictedHeatIndex,
    confidence: null,
    quality,
    direction: delta > 0.3 ? 'rising' : delta < -0.3 ? 'falling' : 'steady',
    time: `+${horizonMinutes} min`,
    horizonMinutes,
    nodeId,
    nodeName,
    method: 'Time-aware node trend + NWS heat-index equation',
    modelVersion: MODEL_VERSION,
    generatedAt: timestamp,
    validAt,
    sampleCount: samples.length,
    observedMinutes: Math.round(observedMinutes * 10) / 10,
    observations: observationSummary(samples),
  };
}

function normalizeTelemetryPayload(payload, state) {
  const source = payload && typeof payload === 'object' ? payload : {};
  const telemetry = source.telemetry || source.sensor || source.device || {};
  const nodeId = source.nodeId || telemetry.nodeId || telemetry.id || source.id || 'HS-UNKNOWN';
  const name = source.name || telemetry.name || `Node ${nodeId}`;
  const sampledAt = new Date().toISOString();
  const temp = source.temperature ?? telemetry.temperature ?? telemetry.temp ?? null;
  const humidity = source.humidity ?? telemetry.humidity ?? telemetry.hum ?? null;
  const pressure = source.pressure ?? telemetry.pressure ?? telemetry.pres ?? null;
  const battery = source.battery ?? telemetry.battery ?? telemetry.batt ?? null;
  const signal = source.signal ?? telemetry.signal ?? null;
  const solar = source.solar ?? telemetry.solar ?? null;
  const status = source.status ?? telemetry.status ?? null;
  const lat = source.lat ?? telemetry.lat ?? null;
  const lng = source.lng ?? telemetry.lng ?? null;

  const effectiveTemp = temp !== null ? Number(temp) : state?.live?.temperature ?? 0;
  const effectiveHumidity = humidity !== null ? Number(humidity) : state?.live?.humidity ?? 0;
  const rawHeatIndex = source.heatIndex ?? telemetry.heatIndex ?? telemetry.hi ?? null;
  const computedHeatIndex = computeHeatIndexC(effectiveTemp, effectiveHumidity);
  const effectiveHeatIndex = computedHeatIndex !== null
    ? computedHeatIndex
    : rawHeatIndex !== null && rawHeatIndex !== undefined
    ? Number(rawHeatIndex)
    : state?.live?.heatIndex ?? 0;

  const dangerThreshold = Number(state?.settings?.dangerThreshold) || 42;
  const extremeThreshold = Number(state?.settings?.extremeThreshold) || 52;
  const hasValidHeatIndex = Number.isFinite(Number(effectiveHeatIndex));
  const category = hasValidHeatIndex
    ? Number(effectiveHeatIndex) >= extremeThreshold
      ? 'extreme'
      : Number(effectiveHeatIndex) >= dangerThreshold
      ? 'danger'
      : 'caution'
    : 'offline';

  const node = {
    id: nodeId,
    name,
    coordinateSystem: (source.coordinateSystem ?? telemetry.coordinateSystem) === 'WGS84' ? 'WGS84' : null,
    lat: lat ?? 7.4475,
    lng: lng ?? 125.806,
    temp: effectiveTemp,
    hum: effectiveHumidity,
    pres: pressure !== null ? Number(pressure) : state?.live?.pressure ?? 0,
    batt: battery !== null ? Number(battery) : state?.live?.battery ?? 0,
    solar: solar !== null ? Boolean(solar) : Boolean(state?.live?.solar),
    signal: signal !== null ? Number(signal) : state?.live?.signal ?? 0,
    status: status || (battery !== null && Number(battery) <= 10 ? 'low-battery' : 'online'),
    hi: effectiveHeatIndex,
    cat: category,
  };

  if (node.status === 'offline') node.cat = 'offline';
  node.led = node.cat === 'danger' || node.cat === 'extreme';
  node.buzzer = node.cat === 'extreme';

  const live = {
    temperature: effectiveTemp,
    humidity: effectiveHumidity,
    pressure: node.pres,
    heatIndex: effectiveHeatIndex,
    battery: node.batt,
    solar: node.solar,
    signal: node.signal,
  };

  const prediction = buildSafetyForecast({
    nodeId,
    nodeName: name,
    history: state?.nodeHistory?.[nodeId],
    current: live,
    settings: state?.settings,
    timestamp: sampledAt,
  });

  const connection = {
    status: 'online',
    lastSync: new Date(sampledAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    lastTelemetryAt: sampledAt,
  };

  return { node, live, prediction, connection, sampledAt };
}

module.exports = { normalizeTelemetryPayload, computeHeatIndexC, buildSafetyForecast, MODEL_VERSION, validReading };
