const { audit, projectJournal } = require('./operations');
const { buildPublicState } = require('./stateView');
const { queueEmail, jobs } = require('./outbox');
const { resolveRecipients } = require('./email');

// Maintenance warning defaults, not city-approved safety thresholds.
const LOW_BATTERY_PERCENT = 20;
const BATTERY_RECOVERY_PERCENT = 25;
const preference = { offline: 'deviceOfflineAlerts', battery: 'deviceLowBatteryAlerts' };

function healthEpisodes() {
  return projectJournal('device-health', (all, event) => {
    if (event.action === 'device.health.changed') all.set(event.details.id, {
      ...event.details, sequence: event.sequence, time: event.time,
    });
  });
}

function activeCondition(node, kind, previous) {
  if (kind === 'offline') return node.status === 'offline';
  // Loss of contact / battery data is not evidence of battery recovery.
  if (node.status === 'offline' || !Number.isFinite(node.batt)) return previous?.active || false;
  return previous?.active ? node.batt <= BATTERY_RECOVERY_PERCENT : node.batt <= LOW_BATTERY_PERCENT;
}

function monitorDeviceHealth(state, config, now = Date.now()) {
  const episodes = new Map(healthEpisodes().map(entry => [entry.id, entry]));
  const queued = new Set(jobs().map(job => job.deduplicationKey).filter(Boolean));
  const recipients = resolveRecipients(config);
  for (const node of buildPublicState(state, now).nodes) {
    for (const kind of ['offline', 'battery']) {
      const id = `${node.id}:${kind}`;
      let episode = episodes.get(id);
      const active = activeCondition(node, kind, episode);
      if (!episode || episode.active !== active) {
        const event = audit('system', 'device.health.changed', {
          id, nodeId: node.id, kind, active, lastSeen: node.lastSeen || null,
          battery: Number.isFinite(node.batt) ? node.batt : null,
        }, new Date(now).toISOString());
        episode = { ...event.details, sequence: event.sequence, time: event.time };
        episodes.set(id, episode);
      }
      const deduplicationKey = `device-health:${episode.sequence}`;
      if (!active || !config.notifications?.[preference[kind]] || !recipients.length || queued.has(deduplicationKey)) continue;
      if (kind === 'battery' && (node.status === 'offline' || !Number.isFinite(node.batt))) continue;
      const title = kind === 'offline' ? `Node offline - ${node.id} ${node.name}` : `Low battery - ${node.id} ${node.name}`;
      const detail = kind === 'offline' ? 'No fresh contact is confirmed. Inspect power, network and device operation.'
        : `Last reported battery: ${node.batt}%. Inspect the power supply and charging system.`;
      queueEmail({ level: kind, title, desc: `${detail} Last received (UTC): ${node.lastSeen || 'unknown'}. Maintenance notice, not a heat-risk assessment.` },
        recipients, preference[kind], now, { deduplicationKey, condition: { nodeId: node.id, kind, sequence: episode.sequence } });
      queued.add(deduplicationKey);
    }
  }
}

function isHealthJobCurrent(job, state, now = Date.now()) {
  if (!job.condition) return true;
  const { nodeId, kind, sequence } = job.condition;
  const episode = healthEpisodes().find(entry => entry.nodeId === nodeId && entry.kind === kind);
  if (!episode?.active || episode.sequence !== sequence) return false;
  const node = buildPublicState(state, now).nodes.find(entry => entry.id === nodeId);
  if (!node) return false;
  if (kind === 'offline') return node.status === 'offline';
  return kind === 'battery' && node.status !== 'offline' && Number.isFinite(node.batt) && node.batt <= BATTERY_RECOVERY_PERCENT;
}
module.exports = { monitorDeviceHealth, healthEpisodes, isHealthJobCurrent };
