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

function expiredSession() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('heatsafe:session-expired'));
  return new AuthError('Session expired. Sign in again.');
}

async function settingsRequest(path, payload, { failure, timeoutMs = 15000, passwordChange = false, signal } = {}) {
  const controller = new AbortController();
  let timedOut = false;
  const cancel = () => controller.abort();
  if (signal?.aborted) cancel();
  signal?.addEventListener('abort', cancel, { once: true });
  const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  try {
    const res = await fetch(path, {
      credentials: 'include', signal: controller.signal,
      ...(payload !== undefined ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : {}),
    });
    const data = await res.json().catch(() => null);
    if (controller.signal.aborted) throw new DOMException('Request cancelled', 'AbortError');
    if (res.status === 401 && !(passwordChange && data?.error === 'Current password is incorrect')) throw expiredSession();
    if (!res.ok) throw new Error(data?.error || data?.reason || failure);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('The server returned an incomplete response. Refresh and check the saved settings.');
    return data;
  } catch (error) {
    if (timedOut) throw new Error(payload === undefined ? 'Request timed out. Check your connection and try again.' : 'Request timed out. Refresh to check whether your changes were saved before trying again.');
    if (error instanceof TypeError) throw new Error('Cannot reach HEATSAFE. Check your connection and try again.');
    throw error;
  } finally { clearTimeout(timeout); signal?.removeEventListener('abort', cancel); }
}

export async function fetchState() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch('/api/state', { credentials: 'include', signal: controller.signal });
    if (res.status === 401) throw expiredSession();
    if (!res.ok) throw new Error('Unable to reach HEATSAFE API');
    return await res.json();
  } finally { clearTimeout(timeout); }
}

export async function pushState(payload) {
  return settingsRequest('/api/state', payload, { failure: 'Failed to save monitoring settings' });
}

export async function fetchSettings() {
  return settingsRequest('/api/settings', undefined, { failure: 'Failed to load settings' });
}

export async function saveSettings(partial) {
  const result = await settingsRequest('/api/settings', partial, { failure: 'Failed to save settings' });
  if (result.ok !== true || !result.config || Object.keys(partial).some(key => !result.config[key])) {
    throw new Error('Unable to confirm saved settings. Refresh before trying again.');
  }
  return result;
}

export async function sendTestEmail() {
  return settingsRequest('/api/test-email', {}, { failure: 'Failed to send test email', timeoutMs: 45000 });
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
  return settingsRequest('/api/logout', {}, { failure: 'Logout failed; retry to revoke your sessions', timeoutMs: 10000 });
}

export async function operationsRequest(path, payload, options = {}) {
  return settingsRequest(`/api/${path}`, payload, { failure: 'Operation failed', ...options });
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
  const data = await settingsRequest('/api/account/password', { currentPassword, newPassword }, {
    failure: 'Failed to change password', passwordChange: true,
  });
  if (data.ok !== true) throw new Error('Unable to confirm the password change. Try signing in again.');
  return data;
}
