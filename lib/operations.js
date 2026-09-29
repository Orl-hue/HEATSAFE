// Single-process, append-only event journal for file-backed local development.
// Hash chaining detects accidental edits; it is NOT protection from a host administrator.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { dataDirectory } = require('./runtimeConfig');
const storage = require('./appStorage');
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const journalFile = () => path.join(dataDirectory(), 'operations.jsonl');
let cached = null;
function fingerprint(file) {
  try {
    const stat = fs.statSync(file, { bigint: true });
    return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
  } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
function freeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
function snapshot(file = journalFile()) {
  if (storage.storageMode() === 'postgres' && file === journalFile()) {
    const scope = storage.current();
    if (!scope.journalCache) scope.journalCache = { events: verifyJournal(scope.journal.length ? `${scope.journal.join('\n')}\n` : '').map(freeze), projections: new Map() };
    return scope.journalCache;
  }
  const stamp = fingerprint(file);
  if (!cached || cached.file !== file || cached.stamp !== stamp) {
    if (cached?.file === file && cached.events.length && stamp === null) throw new Error('Operations journal disappeared; investigate before continuing');
    const events = stamp === null ? [] : verifyJournal(fs.readFileSync(file, 'utf8')).map(freeze);
    cached = { file, stamp, events, projections: new Map() };
  }
  return cached;
}

function readJournal(file = journalFile()) {
  return snapshot(file).events.slice();
}

// Fold only newly appended events; a detected external edit reloads and verifies
// the whole chain and discards projections. Still strictly single-process.
function projectJournal(name, reduce) {
  const current = snapshot();
  if (!current.projections.has(name)) current.projections.set(name, { position: 0, all: new Map() });
  const projection = current.projections.get(name);
  for (; projection.position < current.events.length; projection.position++) {
    reduce(projection.all, current.events[projection.position]);
  }
  return [...projection.all.values()].map(entry => ({ ...entry }));
}

function verifyJournal(raw) {
  if (raw && !raw.endsWith('\n')) throw new Error('Incomplete operations journal; restore or investigate before continuing');
  let previous = '0';
  return raw.split('\n').filter(Boolean).map((line, index) => {
    const { hash, ...record } = JSON.parse(line);
    if (record.sequence !== index + 1 || record.previous !== previous || hash !== digest(record)) {
      throw new Error('Operations journal integrity check failed');
    }
    previous = hash;
    return { ...record, hash };
  });
}

function audit(actor, action, details = {}, time = new Date().toISOString()) {
  const current = snapshot();
  const entries = current.events;
  const record = { sequence: entries.length + 1, previous: entries.at(-1)?.hash || '0', time, actor, action, details };
  // Detach details from callers before caching so later mutation cannot corrupt it.
  const complete = freeze(JSON.parse(JSON.stringify({ ...record, hash: digest(record) })));
  if (storage.storageMode() === 'postgres') {
    storage.current().appended.push(JSON.stringify(complete));
    current.events.push(complete);
    return complete;
  }
  fs.mkdirSync(dataDirectory(), { recursive: true });
  const fd = fs.openSync(journalFile(), 'a', 0o600);
  try {
    fs.writeFileSync(fd, `${JSON.stringify(complete)}\n`);
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  current.events.push(complete);
  current.stamp = fingerprint(current.file);
  return complete;
}

function escalationMinutes() {
  const value = Number(process.env.ALERT_ACK_MINUTES || 5);
  if (!Number.isInteger(value) || value < 1 || value > 1440) throw new Error('ALERT_ACK_MINUTES must be 1 to 1440');
  return value;
}

function incidents(now = Date.now()) {
  const all = projectJournal('incidents', (all, event) => {
    const data = event.details;
    if (event.action === 'incident.opened') all.set(data.id, { ...data, openedAt: event.time, status: 'open' });
    if (event.action === 'incident.raised' && all.has(data.id)) {
      Object.assign(all.get(data.id), data, { acknowledgedAt: null, acknowledgedBy: null, status: 'open' });
    }
    if (event.action === 'incident.cleared' && all.has(data.id)) all.get(data.id).clearedAt = event.time;
    if (event.action === 'incident.acknowledged' && all.has(data.id)) {
      Object.assign(all.get(data.id), { status: 'acknowledged', acknowledgedAt: event.time, acknowledgedBy: event.actor, acknowledgement: data.note });
    }
    if (event.action === 'incident.escalated' && all.has(data.id)) {
      Object.assign(all.get(data.id), { escalatedAt: event.time, escalatedBy: event.actor, escalation: data.note });
    }
    if (event.action === 'incident.resolved' && all.has(data.id)) {
      Object.assign(all.get(data.id), { status: 'resolved', resolvedAt: event.time, resolvedBy: event.actor, resolution: data.note });
    }
  });
  return all.reverse().map(entry => ({
    ...entry, overdue: entry.status === 'open' && now >= Date.parse(entry.acknowledgeBy),
  }));
}

function observeNode(node, time = new Date().toISOString()) {
  const active = incidents().find(entry => entry.nodeId === node.id && !entry.clearedAt && entry.status !== 'resolved');
  const dangerous = ['danger', 'extreme'].includes(node.cat);
  if (!dangerous) {
    // Offline / unknown observations must never be recorded as environmental recovery.
    if (active && node.status !== 'offline' && Number.isFinite(node.hi) && !['offline', 'unavailable'].includes(node.cat)) {
      audit('sensor', 'incident.cleared', { id: active.id, heatIndex: node.hi }, time);
    }
    return false;
  }
  const acknowledgeBy = new Date(Date.parse(time) + escalationMinutes() * 60000).toISOString();
  if (!active) {
    audit('sensor', 'incident.opened', { id: crypto.randomUUID(), nodeId: node.id, nodeName: node.name,
      level: node.cat, heatIndex: node.hi, acknowledgeBy }, time);
    return true;
  }
  if (node.cat === 'extreme' && active.level !== 'extreme') {
    audit('sensor', 'incident.raised', { id: active.id, level: node.cat, heatIndex: node.hi, acknowledgeBy }, time);
    return true;
  }
  return false;
}

function actOnIncident(actor, { id, action, note }) {
  if (!['acknowledged', 'escalated', 'resolved'].includes(action) || typeof note !== 'string' || !note.trim() || note.length > 1000) {
    throw new Error('Choose an incident action and provide a note (1–1000 characters)');
  }
  const incident = incidents().find(entry => entry.id === id);
  if (!incident || incident.status === 'resolved') throw new Error('Incident is missing or already resolved');
  if (action === 'acknowledged' && incident.status !== 'open') throw new Error('Incident already acknowledged');
  if (action === 'resolved' && (!incident.clearedAt || !incident.acknowledgedAt)) {
    throw new Error('Acknowledge and wait for a below-danger observation before resolving');
  }
  audit(actor, `incident.${action}`, { id, note: note.trim() });
}

module.exports = { audit, readJournal, verifyJournal, projectJournal, incidents, observeNode, actOnIncident, escalationMinutes };
