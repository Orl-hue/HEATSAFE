import { classifyHeatIndex, HEAT_RISK_LABELS } from '../../shared/heatRisk.mjs';

export const REPORT_COLUMNS = ['Report generated (UTC)', 'Node', 'Node ID', 'Last received (UTC)', 'Status', 'Temperature (C)', 'Humidity (%)', 'Heat index (C)', 'Battery (%)', 'Configured alert category', 'Source', 'PAGASA band of last reading (not an official bulletin)'];

export function buildReportRows(nodes, generatedAt) {
  return nodes.map((n) => [
    generatedAt, n.name, n.id, n.lastSeen || 'Unknown', n.status,
    n.temp, n.hum, n.hi === '—' ? '' : n.hi, n.batt, n.cat,
    'HEATSAFE local sensor; heat index calculated; not a PAGASA bulletin',
    HEAT_RISK_LABELS[classifyHeatIndex(n.hi)],
  ]);
}

// Quoting alone does not prevent spreadsheet formula execution.
export function escapeCsvCell(value) {
  let str = String(value ?? '');
  if (typeof value === 'string' && (/^[\s]*[=+@-]/.test(str) || /^[\t\r\n]/.test(str))) str = "'" + str;
  return /[,"\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

export function reportCsv(nodes, generatedAt) {
  return [REPORT_COLUMNS, ...buildReportRows(nodes, generatedAt)]
    .map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}
