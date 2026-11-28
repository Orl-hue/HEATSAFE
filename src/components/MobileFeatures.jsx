import React, { useState } from 'react';
import { Icon } from '../lib/icons.jsx';
import { useMobileApp } from '../hooks/useMobileApp.jsx';
import { useHeatsafe } from '../hooks/useHeatsafeState.jsx';
import { focusNavigationButton } from '../lib/navigation.js';

const quickPages = [
  { id: 'dashboard', label: 'Home', icon: 'dashboard' },
  { id: 'live', label: 'Live', icon: 'live' },
  { id: 'alerts', label: 'Alerts', icon: 'bell' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];
export function MobileNavigation({ page, onNavigate, allPagesOpen, onToggleAllPages }) {
  return <nav className="mobile-navigation" aria-label="Mobile quick navigation" onKeyDown={focusNavigationButton}>
    {quickPages.map(item => <button key={item.id} type="button" aria-current={page === item.id ? 'page' : undefined}
      data-nav-icon={item.icon} onClick={() => onNavigate(item.id)}><Icon name={item.icon} /><span>{item.label}</span></button>)}
    <button id="all-pages-toggle" type="button" aria-label={allPagesOpen ? 'Hide all pages' : 'Show all pages'}
      aria-expanded={allPagesOpen} aria-controls="primary-navigation" onClick={onToggleAllPages}>
      <Icon name="nodes" /><span>{allPagesOpen ? 'Hide pages' : 'All pages'}</span></button>
  </nav>;
}

export function MobileRefresh() {
  const { refresh } = useHeatsafe();
  const { online } = useMobileApp();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  return <div className={`mobile-refresh${message ? ' has-message' : ''}`}>
    <button type="button" className="tb-btn ghost" aria-label="Refresh monitoring data" title="Refresh monitoring data" disabled={pending || !online} onClick={async () => {
      if (pending) return;
      setPending(true); setMessage('');
      try { setMessage(await refresh() ? 'Dashboard refreshed. Check each sensor’s status for freshness.' : 'Unable to refresh. Check your server connection.'); }
      catch { setMessage('Unable to refresh. Check your server connection.'); }
      finally { setPending(false); }
    }}><Icon name="refresh" /><span className="mobile-refresh-label">{pending ? 'Refreshing…' : 'Refresh monitoring data'}</span></button>
    {message && <span className="mobile-refresh-message" role="status">{message}</span>}
  </div>;
}

export function MobileInstallPanel() {
  const { installed, installAvailable, installing, installMessage, install } = useMobileApp();
  return <section className="card mobile-install" aria-labelledby="mobile-install-title">
    <h2 id="mobile-install-title">HEATSAFE on your phone</h2>
    <p>Open this system’s HTTPS address on your phone, then add it to your home screen. Your phone must be able to reach the HEATSAFE server; localhost on a phone does not connect to this computer.</p>
    {installed ? <p>HEATSAFE is installed on this device. Open it from your home screen or app launcher.</p>
      : installAvailable || installing ? <button type="button" className="tb-btn" disabled={installing} onClick={install}>{installing ? 'Opening install prompt…' : 'Install HEATSAFE'}</button>
      : <p>In Safari, use Share → Add to Home Screen. In other supported browsers, look for Install app or Add to Home Screen in the browser menu. Availability depends on your browser and HTTPS setup.</p>}
    {installMessage && <p role="status">{installMessage}</p>}
    <p>Live monitoring requires a connection. This app does not provide offline readings, queued changes, or background push alerts. Keep using your configured email alerts when the app is closed.</p>
  </section>;
}
