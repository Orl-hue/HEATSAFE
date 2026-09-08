import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { fetchState, pushState as pushStateApi, AuthError } from '../lib/api.js';
import { useAuth } from './useAuth.jsx';
import { connectionAwareNodes } from '../lib/operationsUi.mjs';

const DEFAULT_STATE = {
  live: { temperature: 34.8, humidity: 71, pressure: 1009, heatIndex: 42.5, battery: 92, solar: true, signal: 87 },
  prediction: { available: false, status: 'collecting', reason: 'Waiting for telemetry', temperature: null, humidity: null, heatIndex: null, confidence: null, quality: 'unavailable', time: '+30 min', observations: [] },
  nodes: [
    { id: 'HS-01', name: 'Rooftop North', lat: 22, lng: 28, temp: 35.1, hum: 70, pres: 1008, batt: 94, solar: true, status: 'online', hi: 43.8, cat: 'danger' },
    { id: 'HS-02', name: 'Rooftop East', lat: 44, lng: 62, temp: 36.7, hum: 66, pres: 1007, batt: 81, solar: true, status: 'online', hi: 47.9, cat: 'extreme' },
    { id: 'HS-03', name: 'Courtyard Central', lat: 60, lng: 40, temp: 33.2, hum: 74, pres: 1010, batt: 58, solar: false, status: 'online', hi: 39.4, cat: 'caution' },
    { id: 'HS-04', name: 'Gymnasium Roof', lat: 30, lng: 78, temp: 34.4, hum: 69, pres: 1009, batt: 12, solar: true, status: 'low-battery', hi: 41.6, cat: 'danger' },
    { id: 'HS-05', name: 'Parking Structure', lat: 75, lng: 20, temp: 31.9, hum: 77, pres: 1011, batt: 0, solar: false, status: 'offline', hi: '—', cat: 'offline' },
    { id: 'HS-06', name: 'Library Annex', lat: 15, lng: 55, temp: 33.0, hum: 72, pres: 1009, batt: 88, solar: true, status: 'online', hi: 38.2, cat: 'caution' },
    { id: 'ESP-01', name: 'ESP32 - Rooftop A', lat: 35, lng: 60, temp: 34.5, hum: 72, pres: 1009, batt: 88, solar: false, status: 'online', hi: 43.2, cat: 'danger' },
    { id: 'ESP-02', name: 'ESP32 - Rooftop B', lat: 52, lng: 48, temp: 36.0, hum: 68, pres: 1008, batt: 76, solar: true, status: 'online', hi: 46.1, cat: 'extreme' }
  ],
  alerts: [
    { level: 'extreme', title: 'Extreme danger — HS-02 Rooftop East', desc: 'Heat index reached 47.9°C, exceeding the extreme danger threshold. Email dispatched to 4 recipients.', time: '2 min ago' },
    { level: 'danger', title: 'Danger threshold — HS-01 Rooftop North', desc: 'Heat index sustained above 43°C for 15 minutes.', time: '18 min ago' },
    { level: 'prediction', title: 'AI prediction alert', desc: 'Model forecasts heat index of 45.4°C within the next 30 minutes.', time: '22 min ago' },
    { level: 'battery', title: 'Low battery — HS-04 Gymnasium Roof', desc: 'Battery at 12%, solar charging active but insufficient today.', time: '41 min ago' },
    { level: 'offline', title: 'Node offline — HS-05 Parking Structure', desc: 'No telemetry received for 2 hours 10 minutes.', time: '1 hr ago' },
    { level: 'resolved', title: 'Resolved — HS-03 Courtyard Central', desc: 'Heat index returned to caution range after peaking at danger level.', time: '3 hrs ago' }
  ],
  settings: { dangerThreshold: 42, extremeThreshold: 52, predictionInterval: 30, samplingInterval: 60, realtimeSync: true, offlineCaching: true },
  notifications: { dangerAlerts: true, extremeAlerts: true, predictionAlerts: false, lowBatteryAlerts: false },
  connection: { status: 'online', lastSync: 'booting' },
  history: { sampledAt: [], temperature: [], humidity: [], pressure: [], heatIndex: [], signal: [], solar: [], maxSamples: 720 },
  notificationLog: []
};

const HeatsafeContext = createContext(null);

// Never render realistic demonstration readings while the authenticated
// production state is still loading.
DEFAULT_STATE.live = { temperature: null, humidity: null, pressure: null, heatIndex: null, battery: null, solar: false, signal: null };
DEFAULT_STATE.prediction = { available: false, status: 'collecting', reason: 'Waiting for telemetry', temperature: null, humidity: null, heatIndex: null, confidence: null, quality: 'unavailable', time: '+30 min', observations: [] };
DEFAULT_STATE.nodes = [];
DEFAULT_STATE.alerts = [];
DEFAULT_STATE.connection = { status: 'offline', lastSync: 'Waiting for telemetry' };

function hydrate(prev, payload) {
  if (!payload) return prev;
  const next = { ...prev };
  if (payload.live) next.live = { ...prev.live, ...payload.live };
  if (payload.prediction) next.prediction = { ...prev.prediction, ...payload.prediction };
  if (Array.isArray(payload.nodes)) next.nodes = payload.nodes.map(n => ({ ...n }));
  if (Array.isArray(payload.alerts)) next.alerts = payload.alerts.map(a => ({ ...a }));
  if (Array.isArray(payload.notificationLog)) next.notificationLog = payload.notificationLog.map(n => ({ ...n }));
  if (payload.settings) next.settings = { ...prev.settings, ...payload.settings };
  if (payload.notifications && typeof payload.notifications === 'object') {
    next.notifications = { ...(prev.notifications || {}), ...payload.notifications };
  }
  if (payload.connection) next.connection = { ...prev.connection, ...payload.connection };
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
  const stateRef = useRef(state);
  stateRef.current = state;
  const { logout } = useAuth();

  const refresh = useCallback(async () => {
    try {
      const payload = await fetchState();
      setState(prev => hydrate({
        ...prev,
        connection: { status: 'online', lastSync: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }
      }, payload));
      return true;
    } catch (err) {
      if (err instanceof AuthError) {
        // Session expired server-side (e.g. server restarted, or the 12h
        // TTL lapsed) — bounce back to the login screen instead of
        // quietly polling a 401 forever.
        logout();
        return false;
      }
      console.warn(err);
      setState(prev => ({ ...prev, connection: { status: 'offline', lastSync: 'offline' } }));
      return false;
    }
  }, [logout]);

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
        logout();
        return null;
      }
      console.warn(err);
      setState(prev => ({ ...prev, connection: { status: 'offline', lastSync: 'offline' } }));
      return null;
    }
  }, [logout]);

  // Merges the given partial settings into the current settings and
  // persists the result to the backend via the same /api/state endpoint
  // `push` uses — this is what lets the Settings page thresholds actually
  // take effect instead of only toasting.
  const saveThresholds = useCallback(async (partialSettings) => {
    const current = stateRef.current;
    const mergedSettings = { ...current.settings, ...partialSettings };
    const payload = {
      settings: mergedSettings,
    };
    try {
      const next = await pushStateApi(payload);
      setState(prev => hydrate(prev, next));
      return next;
    } catch (err) {
      if (err instanceof AuthError) logout();
      console.warn(err);
      setState(prev => ({ ...prev, connection: { status: 'offline', lastSync: 'offline' } }));
      throw err;
    }
  }, [logout]);

  // Realtime-ish polling: 2s while healthy, backs off to 5s on failure,
  // and pauses entirely while the tab is hidden — mirrors the original app.
  useEffect(() => {
    let timer = null;
    let delay = 2000;
    const FAILURE_DELAY = 5000;
    let stopped = false;

    async function pollOnce() {
      if (document.visibilityState === 'hidden') return;
      const ok = await refresh();
      delay = ok ? 2000 : FAILURE_DELAY;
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
  const value = { ...state, nodes, prediction, refresh, pushState: push, saveThresholds };
  return <HeatsafeContext.Provider value={value}>{children}</HeatsafeContext.Provider>;
}

export function useHeatsafe() {
  const ctx = useContext(HeatsafeContext);
  if (!ctx) throw new Error('useHeatsafe must be used within a HeatsafeProvider');
  return ctx;
}
