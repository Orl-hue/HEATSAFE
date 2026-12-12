import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import BrandLogo from '../components/BrandLogo.jsx';
import LoadingScreen from '../components/LoadingScreen.jsx';
import { Icon } from '../lib/icons.jsx';
import { heatCategory } from '../lib/helpers.js';
import { heatSceneBand } from '../../shared/heatRisk.mjs';
import { isCurrentReading, PERIODS, windowReadings, historyCoverage } from '../lib/publicMonitoring.mjs';
import { usePublicMonitoring } from '../hooks/usePublicMonitoring.js';
import { usePublicWeather } from '../hooks/usePublicWeather.js';
import './PublicDashboard.css';

const MonitoringChart = lazy(() => import('../components/PublicMonitoringChart.jsx'));
const heatMetrics = ['heatIndex'];
const environmentMetrics = ['temperature', 'humidity'];
const pht = (date, options) => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', ...options }).format(date);
const formatInterval = seconds => seconds >= 60 && seconds % 60 === 0
  ? `${seconds / 60} minute${seconds === 60 ? '' : 's'}`
  : `${seconds} seconds`;
const navItems = [['overview', 'dashboard', 'Dashboard'], ['monitoring', 'live', 'Live monitoring'], ['status', 'wifi', 'Status'], ['history', 'chart', 'History'], ['about', 'nodes', 'About HEATSAFE']];
const sectionIds = ['overview', 'monitoring', 'status', 'history', 'about'];
const sectionScrollTop = section => Math.max(0, Math.min(
  window.scrollY + section.getBoundingClientRect().top - (document.querySelector('.hs-header')?.getBoundingClientRect().height || 0) - 16,
  document.documentElement.scrollHeight - window.innerHeight
));

function AnimatedValue({ value }) {
  const reduced = useReducedMotion();
  const previous = useRef(value);
  const [display, setDisplay] = useState(value);
  useEffect(() => {
    if (!Number.isFinite(value) || !Number.isFinite(previous.current) || reduced) { previous.current = value; setDisplay(value); return; }
    const from = previous.current, start = performance.now();
    let frame;
    const tick = time => {
      const progress = Math.min((time - start) / 650, 1);
      setDisplay(from + (value - from) * (1 - (1 - progress) ** 3));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick); previous.current = value;
    return () => cancelAnimationFrame(frame);
  }, [value, reduced]);
  return <>{Number.isFinite(value) && Number.isFinite(display) ? display.toFixed(1) : '—'}</>;
}

function Sparkline({ rows, metric, color }) {
  const values = rows.map(row => row[metric]).filter(Number.isFinite).slice(-40);
  if (values.length < 2) return <div className="hs-spark-empty">Awaiting trend</div>;
  const min = Math.min(...values) - .5, max = Math.max(...values) + .5;
  const path = values.map((v, i) => `${i ? 'L' : 'M'}${i / (values.length - 1) * 110},${34 - (v - min) / (max - min) * 28}`).join(' ');
  return <svg className="hs-spark" viewBox="0 0 110 40" aria-hidden="true"><path d={`${path} L110,40 L0,40 Z`} fill={color} opacity=".07" /><path d={path} fill="none" stroke={color} strokeWidth="1.7" /></svg>;
}

function MetricCard({ title, icon, value, unit, metric, rows, color, index, featured, current }) {
  const reduced = useReducedMotion();
  const values = rows.map(row => row[metric]).filter(Number.isFinite);
  const delta = values.length > 1 ? values.at(-1) - values[0] : null;
  return <motion.article className={`hs-card hs-metric ${featured ? 'hs-featured' : ''} hs-${metric}`} style={{ '--metric-color': color }} initial={reduced ? false : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * .075, duration: .45 }}>
    {current && !reduced && <motion.span key={value} className="hs-reading-flash" initial={{ opacity: .1 }} animate={{ opacity: 0 }} transition={{ duration: 1.2 }} aria-hidden="true" />}
    <div className="hs-card-label"><span>{title}</span><span className="hs-icon-tile"><Icon name={icon} /></span></div>
    <div className="hs-reading"><AnimatedValue value={value} /><span>{unit}</span></div>
    <p className="hs-metric-caption">{featured ? 'How it feels outside' : metric === 'temperature' ? 'Ambient air temperature' : 'Relative humidity'}</p>
    <div className="hs-metric-bottom"><span>{current && delta !== null ? <><Icon name={delta < 0 ? 'trenddown' : 'trendup'} /> {delta >= 0 ? '+' : ''}{delta.toFixed(1)}{unit} <small>in view</small></> : 'Waiting for readings'}</span><Sparkline rows={rows} metric={metric} color={color} /></div>
  </motion.article>;
}

export default function PublicDashboard() {
  const [publicReady, setPublicReady] = useState(false);
  const [selected, setSelected] = useState(0);
  const [period, setPeriod] = useState('Live');
  const [active, setActive] = useState('overview');
  const [menu, setMenu] = useState(false);
  const [showTable, setShowTable] = useState(false);
  const navigationTarget = useRef(null);
  const navigationFrame = useRef(null);
  const reduced = useReducedMotion();
  const revealOnScroll = reduced
    ? { initial: false, whileInView: { opacity: 1 }, viewport: { once: true, amount: 0.12 }, transition: { duration: 0 } }
    : { initial: { opacity: 0 }, whileInView: { opacity: 1 }, viewport: { once: true, amount: 0.12 }, transition: { duration: 0.45, ease: 'easeOut' } };
  const data = usePublicMonitoring(selected);
  const weather = usePublicWeather();
  useEffect(() => {
    if (!data.loading) setPublicReady(true);
  }, [data.loading]);
  const locations = data.locations;
  const location = locations[selected] || locations[0];
  const current = isCurrentReading(location, data.now, data.error || !data.connected);
  const reading = key => current && Number.isFinite(location?.[key]) ? location[key] : null;
  const category = heatCategory(reading('heatIndex'));
  const heatBand = heatSceneBand(reading('heatIndex'), current);
  const rows = useMemo(() => windowReadings(data.history, period, data.now), [data.history, period, data.now]);
  const coverage = historyCoverage(data.history, period, data.now);
  const weatherStatus = weather.current
    ? `Feels like ${Math.round(weather.current.apparent_temperature)}°C`
    : weather.loading ? 'Loading weather' : 'Weather unavailable';
  const age = location?.observedAt ? Math.max(0, Math.floor((data.now - Date.parse(location.observedAt)) / 1000)) : null;
  const updated = age === null || !Number.isFinite(age) ? 'No reading yet' : age < 60 ? `${age}s ago` : age < 3600 ? `${Math.floor(age / 60)}m ago` : `${Math.floor(age / 3600)}h ago`;

  useEffect(() => { document.title = "HEATSAFE · St. Mary's College of Tagum Inc."; }, []);
  useEffect(() => { if (selected && selected >= locations.length) setSelected(0); }, [locations.length, selected]);
  useEffect(() => {
    let frame;
    const update = () => {
      frame = null;
      const destination = navigationTarget.current;
      if (destination && (destination.top === null || Math.abs(window.scrollY - destination.top) <= 2)) {
        // Keep an explicit tap selected while content or viewport layout settles.
        // A real scroll away from the destination releases this selection.
        if (destination.top !== null) {
          const section = document.getElementById(destination.id);
          const top = section ? sectionScrollTop(section) : destination.top;
          if (Math.abs(top - destination.top) > 2) {
            destination.top = top;
            window.scrollTo({ top, behavior: 'instant' });
          }
        }
        setActive(destination.id);
        return;
      }
      navigationTarget.current = null;
      // At the top of the page, the dashboard overview is always the active section.
      // This also avoids the end-of-document fallback winning on short viewports.
      if (window.scrollY <= 2) {
        setActive('overview');
        return;
      }
      // Select the last section above the reading line, including Station status.
      // Looking at every section avoids competing updates from overlapping regions.
      const line = (document.querySelector('.hs-header')?.getBoundingClientRect().bottom || 0) + 40;
      let next = 'overview';
      for (const id of sectionIds) {
        const section = document.getElementById(id);
        if (section && section.getBoundingClientRect().top <= line) next = id;
      }
      if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) next = 'about';
      setActive(next);
    };
    const schedule = () => { if (frame == null) frame = requestAnimationFrame(update); };
    const release = () => { navigationTarget.current = null; schedule(); };
    const scrollKey = event => {
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)
        && !event.target.closest('input, select, textarea, [contenteditable="true"]')) release();
    };
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    window.addEventListener('wheel', release, { passive: true });
    window.addEventListener('touchmove', release, { passive: true });
    window.addEventListener('keydown', scrollKey);
    window.addEventListener('hashchange', release);
    const observer = new ResizeObserver(schedule);
    const main = document.getElementById('public-content');
    if (main) observer.observe(main);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(navigationFrame.current);
      observer.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('wheel', release);
      window.removeEventListener('touchmove', release);
      window.removeEventListener('keydown', scrollKey);
      window.removeEventListener('hashchange', release);
    };
  }, [publicReady]);
  useEffect(() => {
    if (!menu) return;
    const escape = event => { if (event.key === 'Escape') { setMenu(false); document.getElementById('hs-menu-toggle')?.focus(); } };
    window.addEventListener('keydown', escape); return () => window.removeEventListener('keydown', escape);
  }, [menu]);
  function navigate(event, id) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const section = document.getElementById(id);
    if (!section) return;
    event.preventDefault();
    setActive(id);
    setMenu(false);
    navigationTarget.current = { id, top: null };
    cancelAnimationFrame(navigationFrame.current);
    // Align after React closes the menu, using the actual sticky header height.
    navigationFrame.current = requestAnimationFrame(() => {
      if (!section.isConnected) return;
      const top = sectionScrollTop(section);
      navigationTarget.current = { id, top };
      if (window.location.hash !== `#${id}`) window.history.pushState(window.history.state, '', `#${id}`);
      window.scrollTo({ top, behavior: 'instant' });
    });
  }
  const heatValues = rows.map(row => row.heatIndex).filter(Number.isFinite);
  const summary = fn => heatValues.length ? `${fn(heatValues).toFixed(1)}°` : '—';

  if (!publicReady) return <LoadingScreen stage="public" />;

  return <div className="hs-public" data-heat-band={heatBand}>
    <a className="skip-link" href="#public-content">Skip to main content</a>
    <div className="hs-ambience" aria-hidden="true"><div className="hs-thermal-rings" /></div>
    <header className="hs-header"><div className="hs-header-inner">
      <a className="hs-brand" href="#overview" onClick={event => navigate(event, 'overview')} aria-label="HEATSAFE home"><BrandLogo compact decorative /><span className="hs-brand-name">HEATSAFE</span></a>
      <nav className="hs-desktop-nav" aria-label="Primary navigation">{navItems.map(([id, , label]) => <a key={id} href={`#${id}`} onClick={event => navigate(event, id)} className={active === id ? 'active' : ''} aria-current={active === id ? 'location' : undefined}>{label}</a>)}</nav>
      <div className="hs-header-actions"><span className="hs-status hs-weather" role="status" aria-label={`Weather feels like for Tagum City: ${weather.current ? `${weather.current.apparent_temperature.toFixed(1)} degrees Celsius` : weatherStatus}`}><i />{weatherStatus}</span><a className="hs-admin" href="/admin" aria-label="Administrator sign in"><Icon name="user" /></a><button className="hs-menu-toggle" id="hs-menu-toggle" aria-label={menu ? 'Close navigation' : 'Open navigation'} aria-expanded={menu} aria-controls="hs-mobile-menu" onClick={() => setMenu(!menu)}><span className="hs-menu-icon" aria-hidden="true"><i /><i /><i /></span></button></div>
    </div>{menu && <nav id="hs-mobile-menu" className="hs-mobile-menu" aria-label="Mobile navigation">{navItems.map(([id, icon, label]) => <a key={id} href={`#${id}`} onClick={event => navigate(event, id)} aria-current={active === id ? 'location' : undefined}><Icon name={icon} />{label}</a>)}<a href="/admin"><Icon name="user" />Administrator sign in</a></nav>}</header>

    <main id="public-content" className="hs-main" tabIndex={-1}>
      <section id="overview" className="hs-intro">
        <motion.div initial={reduced ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .5 }}><p className="hs-eyebrow"><span />ST. MARY'S CAMPUS · TAGUM CITY</p><h1>Campus heat <span>conditions.</span></h1><p className="hs-subtitle">Live temperature, humidity, and heat-index readings from campus sensors.</p></motion.div>
        <div className="hs-date"><Icon name="clock" /><div>{pht(data.now, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}<span>{pht(data.now, { hour: '2-digit', minute: '2-digit', hour12: true })} <small>PHILIPPINE STANDARD TIME</small></span></div></div>
      </section>
      <div className="hs-toolbar"><div className="hs-location"><Icon name="map" /><label className="hs-sr-only" htmlFor="hs-location">Monitoring location</label><select id="hs-location" value={selected < locations.length ? selected : 0} onChange={e => setSelected(Number(e.target.value))}>{locations.length ? locations.map((item, i) => <option value={i} key={`${item.name}-${i}`}>{item.name}</option>) : <option value={0}>No monitoring station available</option>}</select><span className="hs-location-tag">SCHOOL CAMPUS</span></div></div>
      {(data.error || !data.connected) && <div className="hs-notice" role="alert"><Icon name="wifioff" /><span><strong>{!data.connected ? 'You’re offline.' : 'Connection interrupted.'}</strong> Current conditions are unavailable. We’ll reconnect automatically.</span><button onClick={data.refresh}>Retry <Icon name="refresh" /></button></div>}

      {current && reading('heatIndex') >= 42 && <div className="hs-notice hs-heat-alert" role="alert"><Icon name="alert" /><span><strong>High heat index: {reading('heatIndex').toFixed(1)}°C — {category.label}.</strong> {category.action}</span></div>}
      <section id="monitoring" aria-labelledby="hs-current-title">
        <div className="hs-section-heading"><h2 id="hs-current-title">Current conditions <span className="hs-section-label">SENSOR READINGS</span></h2><span className="hs-updated"><Icon name="refresh" />{data.loading ? 'Connecting to monitoring station…' : `Updated ${updated.toLowerCase()}`}</span></div>
        <div className="hs-metrics">
          <MetricCard title="Air temperature" icon="thermo" metric="temperature" value={reading('temperature')} unit="°C" rows={rows} color="#4D7FE7" index={0} current={current} />
          <MetricCard title="Humidity" icon="droplet" metric="humidity" value={reading('humidity')} unit="%" rows={rows} color="#53cced" index={1} current={current} />
          <MetricCard title="Heat index" icon="sun" metric="heatIndex" value={reading('heatIndex')} unit="°C" rows={rows} color="#F4C542" index={2} featured current={current} />
          <motion.article className="hs-card hs-risk" style={{ '--risk-color': category.color }} initial={reduced ? false : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: .225, duration: .45 }}><div className="hs-card-label"><span>Risk level</span><span className="hs-icon-tile"><Icon name="alert" /></span></div><div className="hs-risk-value">{category.label}</div><p className="hs-metric-caption">{current ? 'Current heat classification' : 'Awaiting a fresh observation'}</p><div className="hs-risk-scale" aria-hidden="true">{['#45c893', '#e6d166', '#efa648', '#fa774d', '#e95865'].map(color => <i key={color} style={{ background: color }} />)}{Number.isFinite(reading('heatIndex')) && <b style={{ left: `${Math.max(2, Math.min(98, (reading('heatIndex') - 20) / 38 * 100))}%` }} />}</div><div className="hs-scale-labels"><span>Lower heat</span><span>Extreme danger</span></div></motion.article>
        </div>
      </section>
      <motion.section className="hs-weather-context" aria-labelledby="hs-weather-context-title" {...revealOnScroll}>
        <div className="hs-weather-context-heading"><div><h2 id="hs-weather-context-title">Regional weather context</h2><p>Tagum City · model estimate</p></div><span>Separate from campus sensors</span></div>
        <div className="hs-weather-context-values">
          <div><span>Air temperature</span><strong>{weather.current ? `${weather.current.temperature_2m.toFixed(1)}°C` : weather.loading ? 'Loading' : 'Unavailable'}</strong></div>
          <div><span>Relative humidity</span><strong>{weather.current ? `${Math.round(weather.current.relative_humidity_2m)}%` : weather.loading ? 'Loading' : 'Unavailable'}</strong></div>
          <div><span>Feels like</span><strong>{weather.current ? `${weather.current.apparent_temperature.toFixed(1)}°C` : weather.loading ? 'Loading' : 'Unavailable'}</strong></div>
        </div>
        <p className="hs-weather-context-note">Weather estimates are regional context only; they do not replace campus readings or determine HEATSAFE risk levels.</p>
      </motion.section>
      <motion.section id="status" className="hs-station-status" aria-labelledby="hs-status-title" {...revealOnScroll}>
        <div className="hs-section-heading"><h2 id="hs-status-title">Station status <span className="hs-section-label">CONNECTIVITY &amp; FRESHNESS</span></h2></div>
        <div className="hs-device-strip">
          <div><span className="hs-strip-icon"><Icon name="nodes" /></span><span>Monitoring station<strong>{current ? 'Reporting' : 'Awaiting sensor'}</strong></span><span className={`hs-mini-badge ${current ? 'connected' : ''}`}>{current ? 'ONLINE' : 'UNAVAILABLE'}</span></div>
          <div><span className="hs-strip-icon"><Icon name="clock" /></span><span>Last observation<strong>{updated}</strong></span></div>
          <div><span className="hs-strip-icon"><Icon name="wifi" /></span><span>Data connection<strong>{data.error || !data.connected ? 'Disconnected' : data.loading ? 'Connecting…' : 'Connected to monitoring API'}</strong></span><i className={`${!data.error && data.connected && !data.loading ? 'hs-connection-dot connected' : 'hs-connection-dot'}`} /></div>
          <div className="hs-auto-update"><Icon name="refresh" /><span>Updates automatically<small>Checks every {formatInterval(data.samplingIntervalSeconds)}</small></span></div>
        </div>
      </motion.section>

      <motion.section id="history" className="hs-history" aria-labelledby="hs-history-title" {...revealOnScroll}>
        <div className="hs-section-heading"><h2 id="hs-history-title">Environmental trends <span className="hs-section-label">RECORDED OBSERVATIONS</span></h2><div className="hs-periods" role="group" aria-label="Chart time period">{Object.keys(PERIODS).map(item => <button key={item} onClick={() => setPeriod(item)} aria-pressed={period === item} className={period === item ? 'active' : ''}>{item === 'Live' && <i />}{item}</button>)}</div></div>
        {['24 Hours', '7 Days'].includes(period) && <div className="hs-notice hs-history-coverage" role="status">
          <Icon name="clock" /><span><strong>{coverage.status === 'available' ? 'Recorded timestamp coverage' : coverage.status === 'partial' ? 'Partial history' : 'No retained readings'} for {period}.</strong> Public charts use the latest 720 readings and may contain gaps. Administrators can retrieve archived records in Reports.</span>
          <a href="/admin/reports?view=history">Archive reports <Icon name="arrowright" /></a>
        </div>}
        <div className="hs-chart-grid min-w-0">
          <motion.article className="hs-card hs-chart-card" {...revealOnScroll}><div className="hs-chart-heading"><div><h3><Icon name="chart" />Heat index history</h3><p>The temperature your body experiences</p></div><span className="hs-chart-unit">°C</span></div><Suspense fallback={<div className="hs-chart-placeholder">Loading chart…</div>}><MonitoringChart rows={rows} metrics={heatMetrics} reduced={reduced} period={period} error={data.historyError} /></Suspense><div className="hs-chart-summary"><div><span>Minimum</span><strong>{summary(v => Math.min(...v))}</strong></div><div><span>Average</span><strong>{summary(v => v.reduce((a, b) => a + b, 0) / v.length)}</strong></div><div><span>Maximum</span><strong>{summary(v => Math.max(...v))}</strong></div><span className="hs-chart-legend"><i />Heat index</span></div></motion.article>
          <motion.article className="hs-card hs-chart-card" {...revealOnScroll}><div className="hs-chart-heading"><div><h3><Icon name="live" />Temperature & humidity</h3><p>A closer look at your environment</p></div></div><Suspense fallback={<div className="hs-chart-placeholder">Loading chart…</div>}><MonitoringChart rows={rows} metrics={environmentMetrics} reduced={reduced} period={period} error={data.historyError} /></Suspense><div className="hs-secondary-legend"><span><i style={{ background: '#4D7FE7' }} />Temperature (°C)</span><span><i style={{ background: '#53cced' }} />Humidity (%)</span><span className="hs-touch-hint">Tap or hover to inspect</span></div></motion.article>
        </div>
        <div className="hs-history-caption"><span role="status">{data.historyError ? 'History could not be refreshed; any displayed history may be outdated.' : coverage.status === 'unavailable' ? `No retained readings available for ${period}.` : `${coverage.status === 'partial' ? 'Partial coverage' : 'Recorded coverage'} for ${period}: ${coverage.count} readings, ${pht(Date.parse(coverage.from), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} to ${pht(Date.parse(coverage.to), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}. Gaps may exist.`} Only the latest 720 readings are available here; choosing a longer period does not retrieve the full archive. All times in PHT.</span><button onClick={() => setShowTable(!showTable)} aria-expanded={showTable} aria-controls="hs-history-table"><Icon name="table" />{showTable ? 'Hide readings' : 'View readings'}</button></div>
        {showTable && <div id="hs-history-table" className="hs-card hs-table-wrap" role="region" aria-label="Recorded environmental readings" tabIndex={0}><table><caption>Recorded readings · latest 100 in selected period</caption><thead><tr><th scope="col">Time (PHT)</th><th scope="col">Temperature</th><th scope="col">Humidity</th><th scope="col">Heat index</th></tr></thead><tbody>{rows.slice(-100).reverse().map((row, i) => <tr key={`${row.observedAt}-${i}`}><td>{pht(Date.parse(row.observedAt), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>{['temperature', 'humidity', 'heatIndex'].map(key => <td key={key}>{Number.isFinite(row[key]) ? `${row[key].toFixed(1)}${key === 'humidity' ? '%' : '°C'}` : '—'}</td>)}</tr>)}{!rows.length && <tr><td colSpan={4}>No readings in this period.</td></tr>}</tbody></table></div>}
      </motion.section>

      <motion.section className="hs-bottom-grid" {...revealOnScroll}>
        <article className="hs-condition" style={{ '--risk-color': category.color }} aria-labelledby="hs-condition-title"><div className="hs-condition-icon"><Icon name={current ? 'sun' : 'wifi'} /></div><div><p className="hs-eyebrow">HEAT-SAFETY GUIDANCE</p><h2 id="hs-condition-title">{current ? 'Recommended response' : 'No current reading'}</h2><p>{current ? category.desc : 'Current heat risk cannot be determined until a campus sensor reports again.'}</p><div className="hs-condition-note"><Icon name={current ? 'droplet' : 'live'} /><span>{current ? category.action : 'Last recorded values are not shown as current.'}</span></div></div></article>
        <article id="about" className="hs-card hs-about"><div className="hs-about-title"><span className="hs-icon-tile"><Icon name="nodes" /></span><h2>How campus readings reach you</h2></div><p>BME280 sensors measure campus conditions. ESP32 devices send those readings to HEATSAFE for review alongside clearly separated regional weather estimates.</p><div className="hs-architecture"><span>BME280</span><Icon name="arrowright" /><span>ESP32</span><Icon name="arrowright" /><span>Supabase</span><Icon name="arrowright" /><span>HEATSAFE</span></div><div className="hs-about-footer"><span><i />St. Mary's College campus sensors</span><a href="/admin">Manage system <Icon name="arrowright" /></a></div></article>
      </motion.section>
      <footer className="hs-footer"><a href="#overview" onClick={event => navigate(event, 'overview')} className="hs-footer-brand" aria-label="HEATSAFE home"><BrandLogo compact decorative /><span className="hs-footer-brand-name">HEATSAFE</span><small>Campus heat monitoring</small></a><p>Sensor readings: St. Mary's College of Tagum Inc. · Regional weather: <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>, Tagum City.</p><span>Campus readings and regional estimates are shown separately <span className="hs-footer-dot">●</span></span></footer>
    </main>
    <nav className="hs-bottom-nav" aria-label="Quick navigation">{[['overview', 'dashboard', 'Dashboard'], ['status', 'wifi', 'Status'], ['history', 'chart', 'History'], ['about', 'nodes', 'About']].map(([id, icon, label]) => <a key={id} href={`#${id}`} className={active === id ? 'active' : ''} aria-current={active === id ? 'location' : undefined} onClick={event => navigate(event, id)}><Icon name={icon} />{label}</a>)}</nav>
  </div>;
}
