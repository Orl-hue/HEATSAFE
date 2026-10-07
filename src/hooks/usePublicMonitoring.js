import { useEffect, useState } from 'react';

export function usePublicMonitoring(demo, selected) {
  const [locations, setLocations] = useState([]);
  const [history, setHistory] = useState([]);
  const [historyError, setHistoryError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [connected, setConnected] = useState(navigator.onLine);
  const [now, setNow] = useState(Date.now());
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 1000);
    const online = () => { setConnected(true); setAttempt(n => n + 1); };
    const offline = () => setConnected(false);
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    return () => { clearInterval(clock); window.removeEventListener('online', online); window.removeEventListener('offline', offline); };
  }, []);
  useEffect(() => {
    if (demo) return;
    let disposed = false, timer, controller;
    setLoading(true);
    setHistory([]);
    async function refresh() {
      clearTimeout(timer);
      if (disposed || document.visibilityState === 'hidden' || controller) return;
      controller = new AbortController();
      const timeout = setTimeout(() => controller?.abort(), 10000);
      async function json(url) {
        const response = await fetch(url, { credentials: 'omit', cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw new Error('Unavailable');
        return response.json();
      }
      const [live, past] = await Promise.allSettled([json('/api/public/dashboard'), json(`/api/public/history?location=${selected}`)]);
      clearTimeout(timeout);
      controller = null;
      if (disposed) return;
      if (live.status === 'fulfilled' && Array.isArray(live.value.locations)) {
        setLocations(live.value.locations); setError(false); setNow(Date.now());
      } else setError(true);
      if (past.status === 'fulfilled' && Array.isArray(past.value.readings)) {
        setHistory(past.value.readings); setHistoryError(false);
      } else setHistoryError(true);
      setLoading(false);
      timer = setTimeout(refresh, import.meta.env.PROD ? 30000 : 10000);
    }
    function visibility() { if (document.visibilityState === 'hidden') clearTimeout(timer); else refresh(); }
    refresh();
    document.addEventListener('visibilitychange', visibility);
    return () => { disposed = true; clearTimeout(timer); controller?.abort(); document.removeEventListener('visibilitychange', visibility); };
  }, [demo, selected, attempt]);
  return { locations, history, historyError, loading, error, connected, now, refresh: () => setAttempt(n => n + 1) };
}
