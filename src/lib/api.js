// Thin wrappers around the existing Node/Express-style backend (server.js).
// All requests are relative (`/api/...`) so this works both:
//  - in dev, via the Vite proxy (see vite.config.js) forwarding to :3000
//  - in production, once server.js serves the built client from the same origin

// Thrown when a dashboard-facing endpoint 401s — lets callers (see
// hooks/useHeatsafeState.jsx) distinguish "your session expired" from a
// genuine network/offline failure and react accordingly (bounce back to
// the login screen instead of just showing a stale "offline" chip).
export class AuthError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AuthError';
  }
}

export async function fetchState() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch('/api/state', { credentials: 'include', signal: controller.signal });
    if (res.status === 401) throw new AuthError('Session expired');
    if (!res.ok) throw new Error('Unable to reach HEATSAFE API');
    return await res.json();
  } finally { clearTimeout(timeout); }
}

export async function pushState(payload) {
  const res = await fetch('/api/state', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(payload)
  });
  if (res.status === 401) throw new AuthError('Session expired');
  if (!res.ok) throw new Error('Failed to sync state');
  return res.json();
}

export async function fetchSettings() {
  const res = await fetch('/api/settings', { credentials: 'include' });
  if (res.status === 401) throw new AuthError('Session expired');
  if (!res.ok) throw new Error('Failed to load settings');
  return res.json();
}

export async function saveSettings(partial) {
  const res = await fetch('/api/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(partial)
  });
  if (res.status === 401) throw new AuthError('Session expired');
  if (!res.ok) throw new Error('Failed to save settings');
  return res.json();
}

export async function sendTestEmail() {
  const res = await fetch('/api/test-email', { method: 'POST', credentials: 'include' });
  if (res.status === 401) throw new AuthError('Session expired');
  // This endpoint returns 200 with { ok: false, reason } for expected
  // "not configured" cases, and only a non-2xx for genuine server errors.
  if (!res.ok) throw new Error('Failed to reach test-email endpoint');
  return res.json();
}

// --- Admin authentication -------------------------------------------
// The session itself lives in an httpOnly cookie the browser manages
// automatically (see lib/auth.js on the server) — these calls never touch
// the token directly, they just need `credentials: 'include'` so the
// cookie rides along on same-origin requests.

export async function login(username, password) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      signal: controller.signal,
      body: JSON.stringify({ username, password })
    });
    const data = await res.json().catch(() => ({}));
    if (controller.signal.aborted) throw new Error('Sign-in timed out. Check your connection and try again.');
    if (res.status === 429) throw new Error('Too many sign-in attempts. Please wait before trying again.');
    if (res.status >= 500) throw new Error('The sign-in service is unavailable. Please try again shortly.');
    if (!res.ok) throw new Error(data.error || 'Login failed');
    if (typeof data.username !== 'string' || !data.username.trim() || typeof data.role !== 'string') throw new Error('Unable to verify sign-in. Please try again.');
    if (data.role !== 'administrator') throw new Error('Administrator access is required to use this workspace. You can view current conditions on the public dashboard.');
    return data;
  } catch (error) {
    if (controller.signal.aborted) throw new Error('Sign-in timed out. Check your connection and try again.');
    if (error instanceof TypeError) throw new Error('Cannot reach HEATSAFE. Check your connection and try again.');
    throw error;
  } finally { clearTimeout(timeout); }
}

export async function logout() {
  const res = await fetch('/api/logout', { method: 'POST', credentials: 'include' });
  if (!res.ok) throw new Error('Logout failed; retry to revoke your sessions');
}

export async function operationsRequest(path, payload) {
  const response = await fetch(`/api/${path}`, {
    credentials: 'include', method: payload === undefined ? 'GET' : 'POST',
    headers: payload === undefined ? {} : { 'Content-Type': 'application/json' },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Operation failed');
  return data;
}

// /api/me always returns 200 — { authenticated: false } isn't a fetch
// error, it's a valid answer to "am I logged in" — so this never needs to
// branch on res.ok. Returns null only if the request itself couldn't be
// made at all (server unreachable), which the caller treats the same as
// "not authenticated."
export async function fetchMe() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch('/api/me', { credentials: 'include', signal: controller.signal });
    if (!res.ok) return null;
    const data = await res.json();
    return data.authenticated ? data : null;
  } catch {
    return null;
  } finally { clearTimeout(timeout); }
}

export async function changePassword(currentPassword, newPassword) {
  const res = await fetch('/api/account/password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ currentPassword, newPassword })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to change password');
  return data;
}
