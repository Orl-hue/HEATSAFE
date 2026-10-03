import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { fetchState, pushState as pushStateApi, AuthError } from '../lib/api.js';
import { useAuth } from './useAuth.jsx';
import { connectionAwareNodes } from '../lib/operationsUi.mjs';
import { createInitialState, hasServerSettings } from '../../shared/initialState.mjs';

const DEFAULT_STATE = createInitialState();
const HeatsafeContext = createContext(null);

function hydrate(prev, payload) {
  if (!payload) return prev;
  const next = { ...prev };
  if (payload.live) next.live = { ...prev.live, ...payload.live };
  if (payload.prediction) next.prediction = { ...prev.prediction, ...payload.prediction };
  if (Array.isArray(payload.nodes)) next.nodes = payload.nodes.map(n => ({ ...n }));
  // Never substitute the mixed-node network history for a source node's trend.
  next.nodeHistory = payload.nodeHistory && typeof payload.nodeHistory === 'object' && !Array.isArray(payload.nodeHistory)
    ? payload.nodeHistory : {};
  if (Array.isArray(payload.alerts)) next.alerts = payload.alerts.map(a => ({ ...a }));
  if (Array.isArray(payload.notificationLog)) next.notificationLog = payload.notificationLog.map(n => ({ ...n }));
  if (payload.settings) next.settings = { ...prev.settings, ...payload.settings };
  if (payload.notifications && typeof payload.notifications === 'object') {
    next.notifications = { ...(prev.notifications || {}), ...payload.notifications };
  }
  if (payload.connection) next.connection = { ...prev.connection, ...payload.connection };
  if (payload.maintenance) next.maintenance = { ...payload.maintenance };
  if (payload.history && typeof payload.history === 'object') {
    next.history = {
      ...prev.history,
      ...payload.history,
      sampledAt: Array.isArray(payload.history.sampledAt) ? payload.history.sampledAt : prev.history.sampledAt,
      temperature: Array.isArray(payload.history.temperature) ? payload.history.temperature : prev.history.temperature,
      humidity: Array.isArray(payload.history.humidity) ? payload.history.humidity : prev.history.humidity,
      pressure: Array.isArray(payload.history.pressure) ? payload.history.pressure : prev.history.pressure,
      heatIndex: Array.isArray(payload.history.heatIndex) ? payload.history.heatIndex : prev.history.heatIndex,
      signal: Array.isArray(payload.history.signal) ? payload.history.signal : prev.history.signal,
      solar: Array.isArray(payload.history.solar) ? payload.history.solar : prev.history.solar
    };
  }
  return next;
}

export function HeatsafeProvider({ children }) {
  const [state, setState] = useState(DEFAULT_STATE);
  const [settingsStatus, setSettingsStatus] = useState('loading');
  const [initialLoading, setInitialLoading] = useState(true);
  const [startupError, setStartupError] = useState(false);
  const loadedOnce = useRef(false);
  const settingsWriteVersion = useRef(0);
  const refreshVersion = useRef(0);
  const stateRef = useRef(state);
  stateRef.current = state;
  const { expireSession } = useAuth();

  const refresh = useCallback(async () => {
    const version = settingsWriteVersion.current;
    const requestVersion = ++refreshVersion.current;
    const outdated = () => version !== settingsWriteVersion.current || requestVersion !== refreshVersion.current;
    try {
      const payload = await fetchState();
      if (outdated()) return true;
      if (!payload || !Array.isArray(payload.nodes)) throw new Error('Incomplete monitoring response');
      setState(prev => hydrate({
        ...prev,
        connection: { status: 'offline', lastSync: 'Telemetry status unavailable' }
      }, payload));
      setSettingsStatus(hasServerSettings(payload?.settings) ? 'ready' : 'error');
      loadedOnce.current = true;
      setStartupError(false);
      return true;
    } catch (err) {
      if (outdated()) return true;
      if (!loadedOnce.current) setStartupError(true);
      setSettingsStatus('error');
      if (err instanceof AuthError) {
        // Session expired server-side (restart, inactivity or absolute
        // lifetime) — bounce back to the login screen instead of
        // quietly polling a 401 forever.
        expireSession();
        return false;
      }
      console.warn(err);
      setState(prev => ({ ...prev, connection: { status: 'offline', lastSync: 'offline' } }));
      return false;
    } finally { if (!outdated()) setInitialLoading(false); }
  }, [expireSession]);

  const push = useCallback(async (silent = true) => {
    const current = stateRef.current;
    const payload = {
      live: { ...current.live },
      prediction: { ...current.prediction },
      nodes: current.nodes.map(n => ({ ...n })),
      alerts: current.alerts.map(a => ({ ...a })),
      settings: { ...current.settings },
      connection: { status: 'online', lastSync: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }
    };
    try {
      const next = await pushStateApi(payload);
      setState(prev => hydrate(prev, next));
      return next;
    } catch (err) {
      if (err instanceof AuthError) {
        expireSession();
        return null;
      }
      console.warn(err);
      setState(prev => ({ ...prev, connection: { status: 'offline', lastSync: 'offline' } }));
      return null;
    }
  }, [expireSession]);

  // Send only the edited settings. Ignore polls crossing this write so an
  // older response cannot replace the settings just confirmed by the server.
  const saveThresholds = useCallback(async (partialSettings) => {
    settingsWriteVersion.current++;
    const payload = { settings: partialSettings };
    try {
      const next = await pushStateApi(payload);
      if (!hasServerSettings(next?.settings)) throw new Error('Unable to confirm saved monitoring settings. Refresh before trying again.');
      setState(prev => hydrate(prev, next));
      setSettingsStatus('ready');
      return next;
    } catch (err) {
      if (err instanceof AuthError) expireSession();
      console.warn(err);
      throw err;
    } finally { settingsWriteVersion.current++; }
  }, [expireSession]);

  // Production polling is bounded for the free cloud plan; local development
  // retains fast feedback. Pause entirely while the tab is hidden.
  // and pauses entirely while the tab is hidden — mirrors the original app.
  useEffect(() => {
    let timer = null;
    const HEALTHY_DELAY = import.meta.env.PROD ? 30000 : 2000;
    let delay = HEALTHY_DELAY;
    const FAILURE_DELAY = import.meta.env.PROD ? 60000 : 5000;
    let stopped = false;

    async function pollOnce() {
      if (document.visibilityState === 'hidden') return;
      const ok = await refresh();
      delay = ok ? HEALTHY_DELAY : FAILURE_DELAY;
      if (stopped || document.visibilityState === 'hidden') return;
      timer = setTimeout(pollOnce, delay);
    }

    function start() {
      if (timer || stopped) return;
      timer = setTimeout(pollOnce, delay);
    }
    function stop() {
      if (timer) clearTimeout(timer);
      timer = null;
    }
    function onVisibility() {
      if (document.visibilityState === 'hidden') stop();
      else start();
    }

    refresh().finally(start);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopped = true;
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const prediction = state.connection.status === 'offline'
    ? { ...state.prediction, available: false, status: 'stale', reason: 'Forecast unavailable while telemetry is disconnected.', temperature: null, humidity: null, heatIndex: null }
    : state.prediction;
  const nodes = connectionAwareNodes(state.nodes, state.connection);
  const value = { ...state, nodes, prediction, settingsStatus, initialLoading, startupError, refresh, pushState: push, saveThresholds };
  return <HeatsafeContext.Provider value={value}>{children}</HeatsafeContext.Provider>;
}

export function useHeatsafe() {
  const ctx = useContext(HeatsafeContext);
  if (!ctx) throw new Error('useHeatsafe must be used within a HeatsafeProvider');
  return ctx;
}
