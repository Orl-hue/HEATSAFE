import { useEffect, useState } from 'react';

const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast?latitude=7.448&longitude=125.804&current=temperature_2m,relative_humidity_2m,apparent_temperature&timezone=Asia%2FManila';
const REFRESH_MS = 15 * 60 * 1000;

export function usePublicWeather() {
  const [current, setCurrent] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let disposed = false, timer, controller;
    async function refresh() {
      clearTimeout(timer);
      if (disposed || document.visibilityState === 'hidden' || controller) return;
      controller = new AbortController();
      const timeout = setTimeout(() => controller?.abort(), 10000);
      try {
        const response = await fetch(WEATHER_URL, { cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw new Error('Weather unavailable');
        const payload = await response.json();
        const weather = payload.current;
        if (![weather?.temperature_2m, weather?.relative_humidity_2m, weather?.apparent_temperature].every(Number.isFinite)) throw new Error('Weather data unavailable');
        if (!disposed) setCurrent(weather);
      } catch {
        if (!disposed) setCurrent(null);
      } finally {
        clearTimeout(timeout);
        controller = null;
        if (!disposed) { setLoading(false); timer = setTimeout(refresh, REFRESH_MS); }
      }
    }
    function visibility() {
      if (document.visibilityState === 'hidden') clearTimeout(timer);
      else refresh();
    }
    refresh();
    document.addEventListener('visibilitychange', visibility);
    return () => {
      disposed = true;
      clearTimeout(timer);
      controller?.abort();
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);

  return { current, loading, error };
}
