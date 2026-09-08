export const CAT_COLOR = { caution: '#FACC15', danger: '#F97316', extreme: '#DC2626', offline: '#5B6B85' };

export function heatCategory(hi, dangerThreshold = 42, extremeThreshold = 52) {
  if (hi === null || hi === undefined || hi === '' || !Number.isFinite(Number(hi))) return { label: 'Unavailable', cls: 'b-warning', color: '#5B6B85', desc: 'No valid heat-index reading.', action: 'Check sensor telemetry.' };
  const cautionThreshold = 33;
  if (hi >= extremeThreshold) return { label: 'Extreme danger', cls: 'b-extreme', color: '#DC2626', desc: 'Heat cramps and heat exhaustion likely; heat stroke probable with continued exposure.', action: 'Suspend outdoor activity. Move to air-conditioned space immediately.' };
  if (hi >= dangerThreshold) return { label: 'Danger', cls: 'b-danger', color: '#F97316', desc: 'Heat cramps and heat exhaustion likely; heat stroke possible with prolonged exposure.', action: 'Limit strenuous outdoor activity. Increase hydration and rest breaks.' };
  if (hi >= cautionThreshold) return { label: 'Extreme caution', cls: 'b-warning', color: '#FACC15', desc: 'Heat cramps and heat exhaustion possible with prolonged exposure or physical activity.', action: 'Stay hydrated and take shade breaks during outdoor work.' };
  if (hi >= 27) return { label: 'Caution', cls: 'b-warning', color: '#FACC15', desc: 'Fatigue is possible with prolonged exposure and activity.', action: 'Normal precautions. Monitor conditions periodically.' };
  return { label: 'Below caution range', cls: 'b-success', color: '#22C55E', desc: 'Heat index is below 27°C.', action: 'Continue monitoring local conditions.' };
}

export function getNodeSeverity(node, dangerThreshold = 42, extremeThreshold = 52) {
  if (node.status === 'offline' || node.cat === 'offline') return { label: 'Offline', color: '#5B6B85', cls: 'b-danger' };
  return heatCategory(node.hi, dangerThreshold, extremeThreshold);
}

// Real relative-time formatting from an actual ISO timestamp (e.g. a
// node's lastSeen field) — replaces hardcoded "just now" / "2h 10m ago"
// placeholder strings.
export function timeAgo(isoString) {
  if (!isoString) return 'Unknown';
  const then = new Date(isoString).getTime();
  if (Number.isNaN(then)) return 'Unknown';
  const diffMs = Date.now() - then;
  if (diffMs < 0) return 'Just now';
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  const remMin = diffMin % 60;
  if (diffHr < 24) return remMin > 0 ? `${diffHr}h ${remMin}m ago` : `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

// Legacy grid values are not surveyed locations. Only explicitly declared
// geographic coordinates may be plotted on the operational map.
export function toMapCoordinates(node) {
  if (node.coordinateSystem !== 'WGS84' || node.lat == null || node.lng == null || node.lat === '' || node.lng === '') return null;
  const lat = Number(node.lat);
  const lng = Number(node.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return [lat, lng];
}

// Real time-based windowing: returns only samples whose actual recorded
// timestamp falls within the last `hoursBack` hours — NOT just "the last N
// array entries", which would silently misrepresent the time span if the
// sampling interval isn't exactly one sample per hour (it usually isn't).
export function getRealWindow(history, key, hoursBack) {
  const sampledAt = Array.isArray(history?.sampledAt) ? history.sampledAt : [];
  const values = Array.isArray(history?.[key]) ? history[key] : [];
  if (!sampledAt.length || !values.length) return { labels: [], data: [] };

  const cutoff = Date.now() - hoursBack * 3600 * 1000;
  const labels = [];
  const data = [];

  for (let i = 0; i < sampledAt.length; i++) {
    const ts = sampledAt[i];
    const t = new Date(ts).getTime();
    const value = historyNumber(values[i], key);

    if (!Number.isFinite(t) || !Number.isFinite(value) || t < cutoff || t > Date.now()) continue;

    const d = new Date(ts);
    labels.push(
      d.getHours().toString().padStart(2, '0') + ':' + d.getMinutes().toString().padStart(2, '0')
    );
    data.push(value);
  }

  return { labels, data };
}

// Converts minute-level telemetry into weather-forecast-style hourly points.
// Collection remains minute-based; only the chart representation is averaged.
export function getHourlyWindow(history, key, hoursBack) {
  const sampledAt = Array.isArray(history?.sampledAt) ? history.sampledAt : [];
  const values = Array.isArray(history?.[key]) ? history[key] : [];
  if (!sampledAt.length || !values.length) return { labels: [], data: [], sampleCount: 0 };

  const now = Date.now();
  const cutoff = now - hoursBack * 3600 * 1000;
  const buckets = new Map();
  let sampleCount = 0;

  for (let i = 0; i < sampledAt.length; i++) {
    const date = new Date(sampledAt[i]);
    const timestamp = date.getTime();
    const value = historyNumber(values[i], key);
    if (!Number.isFinite(timestamp) || !Number.isFinite(value) || timestamp < cutoff || timestamp > now) continue;

    const hour = new Date(
      date.getFullYear(),
      date.getMonth(),
      date.getDate(),
      date.getHours()
    ).getTime();
    const bucket = buckets.get(hour) || { sum: 0, count: 0 };
    bucket.sum += value;
    bucket.count += 1;
    buckets.set(hour, bucket);
    sampleCount += 1;
  }

  const hourly = [...buckets.entries()].sort((a, b) => a[0] - b[0]);
  return {
    labels: hourly.map(([timestamp]) => new Date(timestamp).toLocaleTimeString(undefined, { hour: 'numeric' })),
    data: hourly.map(([, bucket]) => Math.round((bucket.sum / bucket.count) * 10) / 10),
    sampleCount,
  };
}

// Builds a real {labels, data, isSufficient, sampleCount} chart payload from
// actual telemetry history within the given real time window — no random
// fallback data. The UI is responsible for showing an honest "not enough
// data yet" state when isSufficient is false, rather than this function
// silently padding with fabricated numbers.
export function makeChartFromHistory(history, historyKey, hoursBack) {
  const hourly = getHourlyWindow(history, historyKey, hoursBack);
  if (hourly.data.length >= 2) {
    return {
      labels: hourly.labels,
      data: hourly.data,
      isSufficient: true,
      sampleCount: hourly.sampleCount,
      granularity: 'hourly',
    };
  }

  // During the first hour of operation there is only one hourly bucket, which
  // cannot form a line. Keep the real minute readings visible until the next
  // hour starts, then automatically switch to hourly averages.
  const live = getRealWindow(history, historyKey, hoursBack);
  return {
    labels: live.labels,
    data: live.data,
    isSufficient: live.data.length >= 2,
    sampleCount: live.data.length,
    granularity: 'minute',
  };
}

// --- Real history aggregation (used by Analytics) -------------------------
//
// Unlike the old random-data generators this file used to have (removed —
// rely on for a random demo chart), these functions build a chart from the
// actual persisted `history` samples the backend has recorded from real
// telemetry ingest. Ranges longer than the data actually available are
// reported as such via `sampleCount`/`isSufficient`, rather than silently
// padding with fabricated points.
function dayKey(date) {
  return date.toISOString().slice(0, 10); // YYYY-MM-DD
}

function groupHistoryByDayKey(history, key = 'heatIndex') {
  const sampledAt = Array.isArray(history?.sampledAt) ? history.sampledAt : [];
  const values = Array.isArray(history?.[key]) ? history[key] : [];
  const groups = new Map(); // dayKey -> { sum, count, label, timestamp }

  sampledAt.forEach((ts, i) => {
    const value = historyNumber(values[i], key);
    if (!Number.isFinite(value)) return;
    const date = new Date(ts);
    if (Number.isNaN(date.getTime())) return;
    const day = dayKey(date);
    if (!groups.has(day)) {
      groups.set(day, { sum: 0, count: 0, timestamp: date.getTime() });
    }
    const g = groups.get(day);
    g.sum += value;
    g.count += 1;
  });

  return [...groups.entries()]
    .sort((a, b) => a[1].timestamp - b[1].timestamp)
    .map(([key, g]) => ({ key, avg: Math.round((g.sum / g.count) * 10) / 10 }));
}

// Builds a real {labels, data, sampleCount, isSufficient} chart payload for
// the given Analytics range, using only actual recorded telemetry.
export function aggregateHistoryByRange(history, range, dangerThreshold = 42, key = 'heatIndex') {
  const sampledAt = Array.isArray(history?.sampledAt) ? history.sampledAt : [];
  const values = Array.isArray(history?.[key]) ? history[key] : [];

  if (range === 'daily') {
    // Averages minute-level readings into one real point per hour, matching
    // the familiar layout of an hourly weather forecast.
    const hourly = getHourlyWindow(history, key, 24);
    if (hourly.data.length >= 2) {
      return {
        ...finalizeAggregate(hourly.labels, hourly.data, dangerThreshold, hourly.sampleCount),
        granularity: 'hourly',
      };
    }
    const live = getRealWindow(history, key, 24);
    return {
      ...finalizeAggregate(live.labels, live.data, dangerThreshold, live.data.length),
      granularity: 'minute',
    };
  }

  // weekly/monthly/yearly all group by calendar day, then take the last
  // N days available (7 / 30 / 365) — real daily averages, not random data.
  const daysBack = range === 'weekly' ? 7 : range === 'monthly' ? 30 : 365;
  const byDay = groupHistoryByDayKey(history, key);
  const recent = byDay.slice(-daysBack);
  const labels = recent.map((g) => {
    const d = new Date(g.key);
    return range === 'weekly'
      ? d.toLocaleDateString(undefined, { weekday: 'short' })
      : range === 'monthly'
      ? d.getDate().toString()
      : d.toLocaleDateString(undefined, { month: 'short' });
  });
  const data = recent.map((g) => g.avg);
  return { ...finalizeAggregate(labels, data, dangerThreshold, sampledAt.length), granularity: 'daily' };
}

function finalizeAggregate(labels, data, dangerThreshold, totalSamples) {
  const hasData = data.length > 0;
  const avg = hasData ? (data.reduce((a, b) => a + b, 0) / data.length).toFixed(1) : '—';
  const peak = hasData ? Math.max(...data) : null;
  const peakIdx = hasData ? data.indexOf(peak) : -1;
  const breaches = hasData ? data.filter((v) => v >= dangerThreshold).length : 0;

  return {
    labels,
    data,
    avg,
    peak: hasData ? peak.toFixed(1) : '—',
    peakLabel: hasData ? labels[peakIdx] : '—',
    breaches,
    sampleCount: totalSamples,
    // Fewer than 3 real data points isn't enough to call a "trend" — the
    // UI shows an honest empty/low-data state instead of a chart in that case.
    isSufficient: data.length >= 3
  };
}

export function nodeStatusColor(status) {
  return status === 'online' ? '#16A34A' : status === 'low-battery' ? '#CA8A04' : '#DC2626';
}

export function alertLevelColor(l) {
  return { extreme: '#DC2626', danger: '#EA580C', prediction: '#7C3AED', battery: '#CA8A04', offline: '#64748B', resolved: '#16A34A' }[l] || '#64748B';
}

export function alertLevelIcon(l) {
  return { extreme: 'alert', danger: 'alert', prediction: 'brain', battery: 'battery', offline: 'wifioff', resolved: 'check' }[l] || 'bell';
}

export function getCssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// Computes a real trend (direction + formatted delta) by comparing the
// current value to a value from `samplesBack` readings ago in real
// history — replaces hardcoded strings like "+0.3° / sync".
export function computeRealTrend(history, key, currentValue, samplesBack = 5, unit = '', decimals = 1) {
  const arr = Array.isArray(history?.[key]) ? history[key] : [];
  if (arr.length < 2 || currentValue === null || currentValue === undefined) {
    return { direction: null, label: 'Awaiting more data' };
  }
  const compareIdx = Math.max(0, arr.length - 1 - samplesBack);
  const previous = historyNumber(arr[compareIdx], key);
  const current = historyNumber(currentValue, key);
  if (!Number.isFinite(previous) || !Number.isFinite(current)) {
    return { direction: null, label: 'Awaiting more data' };
  }
  const delta = Math.round((current - previous) * Math.pow(10, decimals)) / Math.pow(10, decimals);
  if (Math.abs(delta) < Math.pow(10, -decimals)) {
    return { direction: 'flat', label: `Steady over last ${samplesBack} readings` };
  }
  const direction = delta > 0 ? 'up' : 'down';
  const sign = delta > 0 ? '+' : '';
  return { direction, label: `${sign}${delta}${unit} / last ${samplesBack} readings` };
}

function historyNumber(value, key) {
  if (key === 'solar' && typeof value === 'boolean') return Number(value);
  return typeof value === 'number' && Number.isFinite(value) ? value : NaN;
}
