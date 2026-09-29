const fs = require('fs');
const path = require('path');
const { sensorRegistry } = require('./sensorCredentials');
const { storageMode } = require('./appStorage');

const root = path.join(__dirname, '..');

function isProduction() {
  return process.env.NODE_ENV === 'production';
}

function dataDirectory() {
  return process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(root, 'data');
}

function parsePort(value = process.env.PORT || '3000') {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }
  return port;
}

function validateRuntimeConfig() {
  parsePort();

  const errors = [];
  const mode = storageMode();
  if (process.env.VERCEL === '1') {
    if (mode !== 'postgres') errors.push('Vercel requires APP_STORAGE=postgres; local files are not persistent');
    if (!isProduction()) errors.push('Vercel requires NODE_ENV=production');
    if (process.env.BACKUP_DIR) errors.push('BACKUP_DIR is not supported on Vercel; export database backups separately');
    if (!process.env.CRON_SECRET || process.env.CRON_SECRET.length < 32) errors.push('CRON_SECRET must contain at least 32 random characters on Vercel');
  }
  if (mode === 'postgres') {
    if (process.env.HISTORY_STORAGE !== 'postgres') errors.push('APP_STORAGE=postgres requires HISTORY_STORAGE=postgres for one transactional database');
    if (process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.FIREBASE_DATABASE_URL) errors.push('Disable the Firebase mirror before enabling PostgreSQL operational storage');
    try { require('./postgresSetup').connectionOptions(); } catch (error) { errors.push(error.message); }
  }
  const required = [
    ['ADMIN_USERNAME', 1],
    ['ADMIN_PASSWORD', 12],
    ['SESSION_SECRET', 32],
  ];

  let registry;
  try { registry = sensorRegistry(); } catch (error) { errors.push(error.message); }
  if (isProduction()) {
    if (!registry) errors.push('SENSOR_KEY_HASHES must configure a separate credential for each production node');
    for (const [name, minLength] of required) {
      const value = process.env[name] || '';
      if (value.length < minLength) {
        errors.push(`${name} must be set and contain at least ${minLength} characters`);
      } else if (/replace|change-me|heatsafe123/i.test(value)) {
        errors.push(`${name} still contains a documented placeholder or default value`);
      }
    }
    if (process.env.SESSION_SECRET && process.env.SESSION_SECRET === process.env.SENSOR_API_KEY) {
      errors.push('SESSION_SECRET and SENSOR_API_KEY must be different values');
    }
  }

  const smtpFields = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'];
  const smtpConfigured = smtpFields.filter((name) => Boolean(process.env[name]));
  if (smtpConfigured.length > 0 && smtpConfigured.length < smtpFields.length) {
    errors.push('SMTP_HOST, SMTP_USER, and SMTP_PASS must be configured together');
  }

  if (process.env.SMTP_PORT) {
    const smtpPort = Number(process.env.SMTP_PORT);
    if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
      errors.push('SMTP_PORT must be an integer between 1 and 65535');
    }
  }

  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    const credentialPath = path.resolve(process.env.GOOGLE_APPLICATION_CREDENTIALS);
    if (!fs.existsSync(credentialPath)) {
      errors.push('GOOGLE_APPLICATION_CREDENTIALS does not point to a readable file');
    }
    if (!process.env.FIREBASE_DATABASE_URL) {
      errors.push('FIREBASE_DATABASE_URL is required when Firebase credentials are configured');
    }
  }

  if (errors.length) {
    throw new Error(`Invalid runtime configuration:\n- ${errors.join('\n- ')}`);
  }

  const dir = dataDirectory();
  if (mode === 'file') {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.R_OK | fs.constants.W_OK);
  }
  // Development credentials/cookies are not suitable for network exposure.
  return { port: parsePort(), host: isProduction() ? '0.0.0.0' : '127.0.0.1', dataDir: dir };
}

module.exports = { dataDirectory, isProduction, parsePort, validateRuntimeConfig };
