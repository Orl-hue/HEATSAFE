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
