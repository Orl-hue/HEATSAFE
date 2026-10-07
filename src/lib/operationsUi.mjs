import { DEFAULT_SAMPLING_INTERVAL_SECONDS } from '../../shared/initialState.mjs';

export function formatPht(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Not recorded';
  return `${new Date(value).toLocaleString('en-PH', { timeZone: 'Asia/Manila', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} PHT`;
}

export function summarizeIncidents(entries) {
  return {
    open: entries.filter(entry => entry.status === 'open').length,
    overdue: entries.filter(entry => entry.status === 'open' && entry.overdue).length,
    acknowledged: entries.filter(entry => entry.status === 'acknowledged').length,
    resolved: entries.filter(entry => entry.status === 'resolved').length,
  };
}

export function filterIncidents(entries, filter = 'active', query = '') {
  const term = query.trim().toLowerCase();
  return entries.filter(entry => {
    const matchesStatus = filter === 'all' || (filter === 'active' ? entry.status !== 'resolved' :
      filter === 'overdue' ? entry.status === 'open' && entry.overdue : entry.status === filter);
    return matchesStatus && `${entry.nodeId} ${entry.nodeName} ${entry.id}`.toLowerCase().includes(term);
  }).sort((a, b) => {
    const priority = entry => entry.status === 'resolved' ? 3 : entry.overdue ? 0 : entry.level === 'extreme' ? 1 : 2;
    return priority(a) - priority(b) || Date.parse(b.openedAt) - Date.parse(a.openedAt);
  });
}

export function latestObservation(nodes) {
  return nodes.filter(node => node.lastSeen && Number.isFinite(Date.parse(node.lastSeen)))
    .reduce((latest, node) => !latest || Date.parse(node.lastSeen) > Date.parse(latest.lastSeen) ? node : latest, null);
}

export function isFreshNode(node, settings = {}, now = Date.now()) {
  const received = node?.lastSeen ? Date.parse(node.lastSeen) : NaN;
  const expiry = Math.max(180, 3 * (Number(settings.samplingInterval) || DEFAULT_SAMPLING_INTERVAL_SECONDS), 3 * (Number(node?.appliedSamplingIntervalSeconds) || 0)) * 1000;
  return ['online', 'low-battery'].includes(node?.status) && Number.isFinite(received) && received <= now && now - received <= expiry;
}

export function freshBatterySummary(nodes, settings = {}, now = Date.now()) {
  const readings = nodes.filter(node => isFreshNode(node, settings, now) &&
    Number.isFinite(node.batt) && node.batt >= 0 && node.batt <= 100);
  return { count: readings.length, average: readings.length ? Math.round(readings.reduce((sum, node) => sum + node.batt, 0) / readings.length) : null,
    lowCount: readings.filter(node => node.batt <= 20).length };
}
// Cached measurements remain historical evidence, never proof of connectivity.
export function connectionAwareNodes(nodes, connection) {
  return connection?.status === 'online' ? nodes : nodes.map(node => ({
    ...node, status: 'offline', cat: 'offline', connectivityConfirmed: false,
  }));
}
export function samplingStatus(node, requested = 60) {
  const reported = node.appliedSamplingIntervalSeconds;
  if (!Number.isInteger(reported)) return `Unconfirmed; requested ${requested}s`;
  if (node.status === 'offline') return `Last reported ${reported}s; offline; requested ${requested}s`;
  return reported === requested ? `Confirmed ${reported}s` : `Reported ${reported}s; pending ${requested}s`;
}
