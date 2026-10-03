import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { fetchMe, login as loginApi, logout as logoutApi } from '../lib/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [username, setUsername] = useState(null);
  const [role, setRole] = useState(null);
  const [checking, setChecking] = useState(true);
  const [idleExpiresAt, setIdleExpiresAt] = useState(null);
  const [sessionNotice, setSessionNotice] = useState('');
  const activityEnabled = Number.isFinite(idleExpiresAt);
  const expireSession = useCallback((message) => {
    setUsername(null);
    setRole(null);
    setIdleExpiresAt(null);
    setSessionNotice(typeof message === 'string' ? message : 'Your session ended. Sign in again to continue. Unsaved changes may have been lost.');
  }, []);

  useEffect(() => {
    const expired = () => expireSession();
    window.addEventListener('heatsafe:session-expired', expired);
    return () => window.removeEventListener('heatsafe:session-expired', expired);
  }, [expireSession]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const me = await fetchMe();
      if (cancelled) return;
      setUsername(me ? me.username : null);
      setRole(me?.role || null);
      setIdleExpiresAt(me?.idleExpiresAt || null);
      setChecking(false);
    })();
    return () => { cancelled = true; };
  }, []);

  const login = useCallback(async (user, pass) => {
    const result = await loginApi(user, pass);
    setUsername(result.username);
    setRole(result.role);
    setIdleExpiresAt(result.idleExpiresAt || null);
    setSessionNotice('');
    return result;
  }, []);

  const logout = useCallback(async () => {
    await logoutApi();
    setUsername(null);
    setRole(null);
    setIdleExpiresAt(null);
    setSessionNotice('');
  }, []);

  useEffect(() => {
    if (!username || !Number.isFinite(idleExpiresAt)) return;
    const timer = setTimeout(expireSession, Math.max(0, idleExpiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [username, idleExpiresAt, expireSession]);

  useEffect(() => {
    if (!username || !activityEnabled) return;
    let lastSent = 0, pending = false, disposed = false;
    let controller;
    async function onActivity(event) {
      // Only interaction renews the server lease; polling and hidden tabs do not.
      if (!event.isTrusted || document.visibilityState !== 'visible' || pending || Date.now() - lastSent < 60000) return;
      pending = true;
      lastSent = Date.now();
      controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const response = await fetch('/api/session/activity', { method: 'POST', credentials: 'include', signal: controller.signal });
        if (disposed) return;
        if (response.status === 401) { expireSession(); return; }
        if (response.ok) {
          const data = await response.json();
          if (!disposed && Number.isFinite(data.idleExpiresAt)) setIdleExpiresAt(data.idleExpiresAt);
        }
      } catch { /* Never extend local expiry on a failed renewal. */ }
      finally { clearTimeout(timeout); pending = false; }
    }
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    events.forEach(name => window.addEventListener(name, onActivity, { passive: true }));
    return () => {
      disposed = true;
      controller?.abort();
      events.forEach(name => window.removeEventListener(name, onActivity));
    };
  }, [username, expireSession, activityEnabled]);

  const value = { username, role, isAuthenticated: Boolean(username), checking, login, logout, expireSession, sessionNotice, idleExpiresAt };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}

