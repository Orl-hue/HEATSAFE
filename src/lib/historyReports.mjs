import { HEAT_RISK_LABELS } from '../../shared/heatRisk.mjs';
import { escapeCsvCell } from './reporting.mjs';

function phtMidnight(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Choose valid start and end dates');
  const ms = Date.parse(`${value}T00:00:00+08:00`);
  if (!Number.isFinite(ms) || new Date(ms + 8 * 3600000).toISOString().slice(0, 10) !== value) throw new Error('Invalid calendar date');
  return ms;
}

export function historyFilters({ kind, nodeId, fromDate, toDate }) {
  const from = phtMidnight(fromDate);
  const to = phtMidnight(toDate) + 86400000; // Inclusive end date in Philippine time.
  if (to <= from || to - from > 31 * 86400000) throw new Error('Choose a date range of 1 to 31 days');
  if (!['readings', 'forecasts'].includes(kind)) throw new Error('Choose readings or forecasts');
  const node = nodeId.trim();
  if (node && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(node)) throw new Error('Invalid node ID');
  return { kind, ...(node ? { nodeId: node } : {}), from: new Date(from).toISOString(), to: new Date(to).toISOString() };
}

export function historyReportTable(result) {
  const forecast = result.kind === 'forecasts';
  const metadata = ['Report generated (UTC)', 'Range start inclusive (UTC)', 'Range end exclusive (UTC)', 'Coverage', 'Record ID', 'Node ID'];
  const columns = [...metadata, ...(forecast
    ? ['Issued (UTC)', 'Target (UTC)', 'Horizon (minutes)', 'Predicted HI (C)', 'PAGASA band', 'Model version', 'Method', 'Validation status', 'Source reading ID']
    : ['Received (UTC)', 'Measured (UTC)', 'Temperature (C)', 'Humidity (%)', 'Calculated HI (C)', 'PAGASA band', 'Battery (%)', 'Signal (%)', 'Solar charging', 'Provenance'])];
  const rows = result.rows.map(row => {
    const prefix = [result.generatedAt, result.from, result.to, result.nextCursor ? 'Partial: loaded records only' : 'Complete selected range', row.id, row.nodeId];
    const band = HEAT_RISK_LABELS[row.riskCategory] || 'Unavailable';
    return [...prefix, ...(forecast
      ? [row.issuedAt, row.targetAt, row.horizonMinutes, row.heatIndex, band, row.modelVersion, row.method, row.validationStatus, row.sourceReadingId]
      : [row.receivedAt, row.measuredAt, row.temperature, row.humidity, row.heatIndex, band, row.battery, row.signal, row.solarCharging, row.provenance])];
  });
  return { columns, rows };
}

export function historicalCsv(result) {
  const { columns, rows } = historyReportTable(result);
  return [columns, ...rows].map(row => row.map(escapeCsvCell).join(',')).join('\r\n');
}
