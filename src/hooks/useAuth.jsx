import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { fetchMe, login as loginApi, logout as logoutApi } from '../lib/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [username, setUsername] = useState(null);
  const [role, setRole] = useState(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    (async () => {
      const me = await fetchMe();
      setUsername(me ? me.username : null);
      setRole(me?.role || null);
      setChecking(false);
    })();
  }, []);

  const login = useCallback(async (user, pass) => {
    const result = await loginApi(user, pass);
    setUsername(result.username);
    setRole(result.role);
    return result;
  }, []);

  const logout = useCallback(async () => {
    await logoutApi();
    setUsername(null);
    setRole(null);
  }, []);

  const value = { username, role, isAuthenticated: Boolean(username), checking, login, logout };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}

