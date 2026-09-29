import React, { useEffect, useState } from 'react';
import BrandLogo from '../components/BrandLogo.jsx';
import { heatCategory } from '../lib/helpers.js';
import { formatPht } from '../lib/operationsUi.mjs';
import './PublicDashboard.css';

export default function PublicDashboard() {
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    document.title = 'Public heat monitoring | HEATSAFE';
    let disposed = false, timer, controller;
    const clock = setInterval(() => setNow(Date.now()), 1000);
    async function refresh() {
      clearTimeout(timer);
      if (disposed || document.visibilityState === 'hidden') return;
      controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const response = await fetch('/api/public/dashboard', { credentials: 'omit', cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw new Error('Monitoring unavailable');
        const data = await response.json();
        if (!Array.isArray(data.locations)) throw new Error('Invalid monitoring response');
        if (!disposed) { setLocations(data.locations); setError(false); setNow(Date.now()); }
      } catch {
        if (!disposed) setError(true);
      } finally {
        clearTimeout(timeout);
        controller = null;
        if (!disposed) { setLoading(false); timer = setTimeout(refresh, import.meta.env.PROD ? 60000 : 10000); }
      }
    }
    function onVisibility() {
      if (document.visibilityState === 'hidden') clearTimeout(timer);
      else if (!controller) refresh();
    }
    refresh();
    document.addEventListener('visibilitychange', onVisibility);
    return () => { disposed = true; clearTimeout(timer); clearInterval(clock); controller?.abort(); document.removeEventListener('visibilitychange', onVisibility); };
  }, []);

  const isCurrent = location => !error && location.status === 'current' && Date.parse(location.observedAt) <= now && Date.parse(location.validUntil) >= now;
  const currentCount = locations.filter(isCurrent).length;
  const metric = value => Number.isFinite(value) ? value.toFixed(1) : '—';

  return <div className="public-dashboard">
    <a className="skip-link" href="#public-content">Skip to main content</a>
    <header className="public-header">
      <a href="/" aria-label="HEATSAFE public dashboard"><BrandLogo /></a>
      <a className="tb-btn ghost" href="/admin">Administrator sign in</a>
    </header>
    <main id="public-content" tabIndex={-1}>
      <div className="public-intro">
        <p className="public-eyebrow">Tagum City · Public monitoring</p>
        <h1>Heat conditions near you</h1>
        <p>Current temperature, humidity, and heat index from local monitoring locations.</p>
        {!loading && <p className="public-availability">{currentCount} of {locations.length} locations reporting current readings</p>}
      </div>
      {loading && <div className="card" role="status">Loading current conditions…</div>}
      {error && <div className="card feedback error" role="alert">Current conditions are unavailable. Reconnecting automatically.</div>}
      {!loading && !error && !locations.length && <div className="card"><h2>Waiting for current readings</h2><p>Monitoring information will appear here when available.</p></div>}
      <div className="public-locations">
        {locations.map((location, index) => {
          const current = isCurrent(location);
          const category = heatCategory(current ? location.heatIndex : null);
          return <article className="card public-location" key={`${location.name}-${index}`}>
            <h2>{location.name}</h2>
            <p className="public-observed">Last observation: {formatPht(location.observedAt)}</p>
            <span className={`badge ${current ? category.cls : 'b-warning'}`}>{current ? category.label : 'Current conditions unavailable'}</span>
            <dl className="public-readings">
              <div className="public-heat-index"><dt>Heat index</dt><dd>{metric(current ? location.heatIndex : null)}<small> °C</small></dd></div>
              <div><dt>Temperature</dt><dd>{metric(current ? location.temperature : null)}<small> °C</small></dd></div>
              <div><dt>Humidity</dt><dd>{metric(current ? location.humidity : null)}<small> %</small></dd></div>
            </dl>
            {!current && <p className="public-observed">Waiting for a fresh reading from this location.</p>}
          </article>;
        })}
      </div>
      <p className="public-footnote">Local sensor observations · Times shown in Philippine Standard Time · Readings update automatically.</p>
    </main>
  </div>;
}
