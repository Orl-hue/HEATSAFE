const crypto = require('node:crypto');
const { audit, projectJournal } = require('./operations');
const { sendAlertEmail, resolveRecipients } = require('./email');
let processing = false;

function jobs() {
  return projectJournal('outbox', (all, event) => {
    const data = event.details;
    if (event.action === 'email.queued') all.set(data.id, { ...data, attempts: 0, nextAttemptAt: event.time });
    if (event.action === 'email.dispatching' && all.has(data.id)) Object.assign(all.get(data.id), data);
    if (event.action === 'email.result' && all.has(data.id)) Object.assign(all.get(data.id), data);
  });
}

function queueEmail(alert, recipients, notificationKey, now = Date.now(), { deduplicationKey, condition } = {}) {
  const id = crypto.randomUUID();
  audit('system', 'email.queued', { id, alert, recipients, notificationKey, deduplicationKey, condition,
    expiresAt: new Date(now + 10 * 60000).toISOString() }, new Date(now).toISOString());
  return id;
}

// At-least-once transport: a crash after SMTP acceptance can cause a duplicate.
// Bounded retries / expiry prevent a delayed historical warning from being sent indefinitely.
async function processOutbox(config, recordNotification, send = sendAlertEmail, now = Date.now(), isCurrent = () => true, maxJobs = Infinity) {
  if (processing) return;
  processing = true;
  try {
    for (const job of jobs().filter(entry => !entry.done && Date.parse(entry.nextAttemptAt) <= now).slice(0, maxJobs)) {
      // Resolve preferences again after every await, including changes made while
      // a previous SMTP attempt was in flight. An in-flight message cannot be recalled.
      const currentConfig = typeof config === 'function' ? config() : config;
      const allowed = new Set(resolveRecipients(currentConfig));
      const recipients = job.recipients.filter(address => allowed.has(address));
      const cancelled = Date.parse(job.expiresAt) <= now || job.attempts >= 3 ||
        !currentConfig.notifications?.[job.notificationKey] || !recipients.length || !isCurrent(job);
      if (cancelled) {
        audit('system', 'email.result', { id: job.id, done: true, acceptedByTransport: false, reason: 'Expired, retries exhausted, disabled, condition no longer current or no approved recipients' });
        recordNotification({ title: job.alert.title, recipients, sent: false, reason: 'Not dispatched: expired, disabled, condition no longer current, retries exhausted or no approved recipients' });
        continue;
      }
      const attempts = job.attempts + 1;
      const nextAttemptAt = new Date(now + 2 ** (attempts - 1) * 60000).toISOString();
      // Record before await. Restart will wait before retrying an ambiguous send.
      audit('system', 'email.dispatching', { id: job.id, attempts, nextAttemptAt });
      let result;
      try { result = await send(job.alert, recipients); }
      catch { result = { sent: false, reason: 'SMTP transport error' }; }
      const accepted = new Set(result.accepted || (result.sent ? recipients : []));
      const remaining = recipients.filter(address => !accepted.has(address));
      const done = remaining.length === 0 || attempts >= 3;
      audit('system', 'email.result', { id: job.id, attempts, nextAttemptAt, done,
        recipients: remaining, acceptedByTransport: remaining.length === 0, acceptedCount: recipients.length - remaining.length });
      recordNotification({ title: job.alert.title, recipients, sent: remaining.length === 0,
        reason: remaining.length ? `${result.reason || 'SMTP did not accept every recipient'}; ${done ? 'retries exhausted; use backup channel' : 'retry pending'}` : null });
    }
  } finally { processing = false; }
}
module.exports = { queueEmail, processOutbox, jobs };
