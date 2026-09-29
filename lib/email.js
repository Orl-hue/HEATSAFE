// Real SMTP email sending for HEATSAFE alerts, via nodemailer.
//
// Disabled gracefully (same pattern as lib/firebase.js) if SMTP env vars
// aren't set — callers get back { sent: false, reason } instead of a thrown
// error, so missing config never crashes telemetry ingest.
//
// Required env vars:
//   SMTP_HOST   e.g. smtp.gmail.com
//   SMTP_PORT   e.g. 587 (STARTTLS) or 465 (SSL)
//   SMTP_USER   the account to authenticate as / send from
//   SMTP_PASS   an app password (NOT your normal account password —
//               see https://support.google.com/accounts/answer/185833
//               for Gmail app passwords)
// Optional:
//   SMTP_FROM   defaults to SMTP_USER if unset

// Placeholder kept only so a legacy config.json that still has old
// admin/facilities/nurse role data doesn't crash anything — those keys
// are no longer read by resolveRecipients() at all now that there are no
// fixed/role recipients, only whatever the Settings page's "Email
// recipients" list actually contains.

let transporterPromise;

function getSmtpConfig() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;
  return { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM };
}

async function ensureTransporter() {
  if (transporterPromise) return transporterPromise;

  transporterPromise = (async () => {
    const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = getSmtpConfig();

    if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
      return null;
    }

    const nodemailer = require('nodemailer');
    const port = Number(SMTP_PORT) || 587;

    return nodemailer.createTransport({
      host: SMTP_HOST,
      port,
      secure: port === 465,
      requireTLS: port !== 465,
      connectionTimeout: process.env.VERCEL === '1' ? 3000 : 10000,
      greetingTimeout: process.env.VERCEL === '1' ? 3000 : 10000,
      socketTimeout: process.env.VERCEL === '1' ? 5000 : 20000,
      auth: { user: SMTP_USER, pass: SMTP_PASS },
    });
  })();

  return transporterPromise;
}

// Turns the recipients config saved via /api/settings into an actual
// address list. There are no fixed/role recipients anymore — this is
// purely whatever entries the Settings page's "Email recipients" list
// contains, each individually toggleable and deletable.
function resolveRecipients(config) {
  const r = (config && config.recipients) || {};
  const list = [];

  if (Array.isArray(r.extra)) {
    r.extra.forEach((entry) => {
      // Backward-compatible with the older plain-string format (a bare
      // email was always "on"); the current format is { email, enabled }
      // so entries can be toggled off without being deleted.
      if (typeof entry === 'string') {
        if (entry) list.push(entry);
      } else if (entry && typeof entry === 'object') {
        if (entry.email && entry.enabled !== false) list.push(entry.email);
      }
    });
  }

  // De-duplicate in case the same address was somehow added twice.
  return [...new Set(list)];
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

async function sendAlertEmail({ level, title, desc }, recipients) {
  if (!recipients || !recipients.length) {
    return { sent: false, reason: 'No recipients configured' };
  }

  const transporter = await ensureTransporter();
  if (!transporter) {
    return {
      sent: false,
      reason: 'SMTP is not configured (set SMTP_HOST, SMTP_USER, SMTP_PASS env vars)',
    };
  }

  const { SMTP_FROM, SMTP_USER } = getSmtpConfig();
  const from = SMTP_FROM || SMTP_USER;

  try {
    const result = await transporter.sendMail({
      from,
      to: recipients.join(', '),
      subject: `HEATSAFE ${String(level || 'alert').toUpperCase()} — ${title}`,
      text: desc,
      html: `<p><strong>${escapeHtml(title)}</strong></p><p>${escapeHtml(desc)}</p>`,
    });
    const accepted = (result.accepted || []).map(String);
    const rejected = (result.rejected || []).map(String);
    return { sent: accepted.length > 0 && rejected.length === 0, recipients, accepted, rejected,
      reason: rejected.length ? 'SMTP rejected one or more recipients' : accepted.length ? null : 'SMTP accepted no recipients' };
  } catch (err) {
    return { sent: false, reason: err.message };
  }
}

module.exports = { sendAlertEmail, resolveRecipients };
