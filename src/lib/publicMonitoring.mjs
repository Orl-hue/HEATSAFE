export const PERIODS = { Live: 15 * 60000, '1 Hour': 3600000, '6 Hours': 6 * 3600000, '24 Hours': 86400000, '7 Days': 7 * 86400000 };

export function isCurrentReading(location, now, disconnected = false) {
  return !disconnected && location?.status === 'current' && Date.parse(location.observedAt) <= now && Date.parse(location.validUntil) >= now;
}

export function windowReadings(readings, period, now) {
  return readings.filter(row => {
    const at = Date.parse(row.observedAt);
    return at <= now && at >= now - PERIODS[period];
  }).sort((a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt));
}

export function historyCoverage(readings, period, now) {
  const rows = windowReadings(readings, period, now);
  if (!rows.length) return { status: 'unavailable', count: 0, from: null, to: null };
  const first = Date.parse(rows[0].observedAt), last = Date.parse(rows.at(-1).observedAt);
  // Coverage means observed timestamps, not an assertion of uninterrupted data.
  return { status: first > now - PERIODS[period] + 60000 || last < now - 60000 ? 'partial' : 'available',
    count: rows.length, from: rows[0].observedAt, to: rows.at(-1).observedAt };
}

export function demoReadings(now) {
  const drift = Math.sin(now / 120000) * .25;
  const rows = Array.from({ length: 673 }, (_, i) => {
    const offset = 672 - i;
    const wave = Math.sin(offset * .13) * 1.5 + Math.sin(offset * .67) * .3 + drift;
    return { observedAt: new Date(now - offset * 15 * 60000).toISOString(), temperature: +(32.6 + wave * .65).toFixed(1), humidity: +(71 - wave * 2).toFixed(1), heatIndex: +(39.4 + wave).toFixed(1) };
  });
  const recent = Array.from({ length: 14 }, (_, i) => {
    const fraction = (i + 1) / 15;
    const from = rows.at(-2), to = rows.at(-1);
    return { observedAt: new Date(now - (14 - i) * 60000).toISOString(), ...Object.fromEntries(['temperature', 'humidity', 'heatIndex'].map(key => [key, +(from[key] + (to[key] - from[key]) * fraction).toFixed(1)])) };
  });
  return [...rows.slice(0, -1), ...recent, rows.at(-1)];
}
