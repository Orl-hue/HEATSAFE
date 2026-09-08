const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { dataDirectory, isProduction } = require('./runtimeConfig');

const SESSION_COOKIE = isProduction() ? '__Host-heatsafe_session' : 'heatsafe_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const developmentSecret = crypto.randomBytes(32).toString('hex');

function usersFile() {
  return path.join(dataDirectory(), 'users.json');
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, expectedHash) {
  try {
    const { hash } = hashPassword(password, salt);
    const actual = Buffer.from(hash, 'hex');
    const expected = Buffer.from(expectedHash, 'hex');
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function readUsers() {
  try {
    const file = usersFile();
    if (!fs.existsSync(file)) return null;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!parsed || !Array.isArray(parsed.users)) throw new Error('Invalid users store');
    return parsed;
  } catch (err) {
    throw new Error(`Unable to read users store: ${err.message}`);
  }
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2), { encoding: 'utf8', mode: 0o600, flush: true });
  fs.renameSync(temporary, file);
}

function saveUsers(users) {
  writeJsonAtomic(usersFile(), users);
}

function ensureSeedUser() {
  const existing = readUsers();
  if (existing && existing.users.length) return;

  const username = process.env.ADMIN_USERNAME || 'admin';
  const password = process.env.ADMIN_PASSWORD || 'heatsafe123';
  const { salt, hash } = hashPassword(password);
  saveUsers({
    users: [{
      id: 'usr_admin',
      username,
      salt,
      hash,
      role: 'administrator',
      sessionVersion: 1,
      createdAt: new Date().toISOString(),
    }],
  });

  if (!process.env.ADMIN_PASSWORD) {
    console.warn('[heatsafe] Development login seeded as admin/heatsafe123. Set ADMIN_PASSWORD before deployment.');
  }
}

function findUser(username) {
  const store = readUsers();
  return store ? store.users.find((user) => user.username === username) || null : null;
}

function authenticate(username, password) {
  const user = findUser(username);
  if (!user || user.active === false || !verifyPassword(password, user.salt, user.hash)) {
    return { ok: false, error: 'Invalid username or password' };
  }
  return { ok: true, user };
}

function sessionSecret() {
  return process.env.SESSION_SECRET || developmentSecret;
}

function sign(value) {
  return crypto.createHmac('sha256', sessionSecret()).update(value).digest('base64url');
}

function createSession(user) {
  const encoded = Buffer.from(JSON.stringify({
    sub: user.username,
    role: user.role,
    ver: Number(user.sessionVersion) || 1,
    exp: Date.now() + SESSION_TTL_MS,
  })).toString('base64url');
  return `${encoded}.${sign(encoded)}`;
}

function getSession(token) {
  if (!token || typeof token !== 'string') return null;
  const separator = token.lastIndexOf('.');
  if (separator < 1) return null;
  const encoded = token.slice(0, separator);
  const suppliedSignature = token.slice(separator + 1);
  const expectedSignature = sign(encoded);
  const supplied = Buffer.from(suppliedSignature);
  const expected = Buffer.from(expectedSignature);
  if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) return null;

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload.sub || !Number.isFinite(payload.exp) || payload.exp <= Date.now()) return null;
    const user = findUser(payload.sub);
    if (!user || user.active === false || (Number(user.sessionVersion) || 1) !== payload.ver) return null;
    return { username: user.username, role: user.role, expiresAt: payload.exp };
  } catch {
    return null;
  }
}

function updateUserPassword(username, newPassword) {
  validatePassword(newPassword);
  const store = readUsers();
  if (!store) throw new Error('No users store found');
  const user = store.users.find((entry) => entry.username === username);
  if (!user) throw new Error('User not found');
  const { salt, hash } = hashPassword(newPassword);
  user.salt = salt;
  user.hash = hash;
  user.sessionVersion = (Number(user.sessionVersion) || 1) + 1;
  saveUsers(store);
}

const ROLES = ['administrator', 'operator', 'viewer'];
function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
    throw new Error('Password must contain 12 to 128 characters');
  }
}
function listUsers() {
  return (readUsers()?.users || []).map(({ username, role, active, createdAt }) => ({
    username, role, active: active !== false, createdAt,
  }));
}
function manageUser(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
      Object.keys(payload).some(key => !['username', 'role', 'active', 'password'].includes(key)) ||
      typeof payload.username !== 'string' || !/^[a-zA-Z0-9._-]{3,64}$/.test(payload.username) ||
      !ROLES.includes(payload.role) || typeof payload.active !== 'boolean') {
    throw new Error('Supply a valid username (3–64 letters, digits, dot, underscore or hyphen), role and active flag');
  }
  const store = readUsers();
  if (!store) throw new Error('No users store found');
  let user = store.users.find(entry => entry.username === payload.username);
  if (!user || payload.password !== undefined) validatePassword(payload.password);
  if (user?.role === 'administrator' && user.active !== false &&
      (payload.role !== 'administrator' || !payload.active) &&
      !store.users.some(entry => entry !== user && entry.role === 'administrator' && entry.active !== false)) {
    throw new Error('Cannot disable or demote the last active administrator');
  }
  if (!user) {
    user = { id: crypto.randomUUID(), username: payload.username, createdAt: new Date().toISOString() };
    store.users.push(user);
  }
  if (payload.password !== undefined) Object.assign(user, hashPassword(payload.password));
  Object.assign(user, { role: payload.role, active: payload.active, sessionVersion: (Number(user.sessionVersion) || 1) + 1 });
  saveUsers(store);
  return listUsers().find(entry => entry.username === payload.username);
}
// Deliberately logs out every session for this named user, including copied cookies.
function revokeSessions(username) {
  const store = readUsers();
  const user = store?.users.find(entry => entry.username === username);
  if (!user) return;
  user.sessionVersion = (Number(user.sessionVersion) || 1) + 1;
  saveUsers(store);
}

function parseCookies(req) {
  const output = {};
  const header = req.headers.cookie;
  if (!header) return output;
  for (const pair of header.split(';')) {
    const separator = pair.indexOf('=');
    if (separator < 0) continue;
    const key = pair.slice(0, separator).trim();
    try {
      if (key) output[key] = decodeURIComponent(pair.slice(separator + 1).trim());
    } catch {
      // Ignore malformed cookie values.
    }
  }
  return output;
}

function setSessionCookie(res, token) {
  const attributes = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    'SameSite=Strict',
  ];
  if (isProduction()) attributes.push('Secure');
  res.setHeader('Set-Cookie', attributes.join('; '));
}

function clearSessionCookie(res) {
  const attributes = [`${SESSION_COOKIE}=`, 'HttpOnly', 'Path=/', 'Max-Age=0', 'SameSite=Strict'];
  if (isProduction()) attributes.push('Secure');
  res.setHeader('Set-Cookie', attributes.join('; '));
}

function getRequestSession(req) {
  return getSession(parseCookies(req)[SESSION_COOKIE]);
}

function login(username, password) {
  const result = authenticate(username, password);
  if (!result.ok) return result;
  const { user } = result;
  return { ok: true, token: createSession(user), username: user.username, role: user.role };
}

module.exports = {
  listUsers,
  manageUser,
  revokeSessions,
  SESSION_COOKIE,
  authenticate,
  clearSessionCookie,
  ensureSeedUser,
  findUser,
  getRequestSession,
  getSession,
  hashPassword,
  login,
  parseCookies,
  setSessionCookie,
  updateUserPassword,
  verifyPassword,
};
