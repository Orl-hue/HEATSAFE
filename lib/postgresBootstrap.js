const crypto = require('node:crypto');
const { hashPassword } = require('./auth');
const { createInitialState } = require('../shared/initialState.cjs');
const { createInitialConfig } = require('../shared/initialConfig');
const { validateSnapshot } = require('./postgresImport');
const { safeError } = require('./postgresSetup');

function newInstallation(env = process.env) {
  const username = env.ADMIN_USERNAME, password = env.ADMIN_PASSWORD;
  if (!/^[a-zA-Z0-9._-]{3,64}$/.test(username || '') || typeof password !== 'string' || password.length < 12 || password.length > 128 || /replace|change-me|heatsafe123/i.test(password)) {
    throw safeError('Configure ADMIN_USERNAME and a unique ADMIN_PASSWORD (12–128 characters) privately before bootstrapping');
  }
  return validateSnapshot({
    state: createInitialState(), config: createInitialConfig(), 'auth-limits': [],
    users: { users: [{ id: crypto.randomUUID(), username, ...hashPassword(password),
      role: 'administrator', active: true, sessionVersion: 1, createdAt: new Date().toISOString() }] },
  }, '');
}
module.exports = { newInstallation };
