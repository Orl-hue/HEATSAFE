import React, { useEffect, useRef, useState } from 'react';
import { Icon } from '../lib/icons.jsx';
import { useClock } from '../hooks/useClock.js';
import { useHeatsafe } from '../hooks/useHeatsafeState.jsx';
import { useAuth } from '../hooks/useAuth.jsx';
import { useToast } from '../hooks/useToast.jsx';
import { useConfirm } from '../hooks/useConfirm.jsx';

export default function Navbar({ onNavigate, theme, onToggleTheme }) {
  const { date, time } = useClock();
  const { nodes, connection, startupError } = useHeatsafe();
  const apiUnavailable = startupError || connection.lastSync === 'offline';
  const sensorStatus = apiUnavailable ? 'API unavailable' : connection.status === 'online' ? 'Sensors live' : nodes.length ? 'Sensors offline' : 'Awaiting sensor';
  const { username, role, logout, idleExpiresAt } = useAuth();
  const showToast = useToast();
  const confirm = useConfirm();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const searchRef = useRef(null);
  const inputRef = useRef(null);
  const results = nodes.filter(node => `${node.id} ${node.name} ${node.status}`.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 6);
  useEffect(() => {
    const close = event => { if (!searchRef.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);
  const selectNode = id => { setOpen(false); setQuery(''); onNavigate('nodes', { nodeSearch: id }); };
  return <header className="navbar">
    <div className="nav-clock"><span>{date}</span><strong className="mono">{time}</strong></div>
    <div className="search" ref={searchRef} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <Icon name="search" />
      <input ref={inputRef} aria-label="Search sensor nodes" aria-expanded={open && Boolean(query.trim())} aria-controls="node-search-results"
        placeholder="Find a node or site" value={query} onFocus={() => setOpen(true)}
        onChange={event => { setQuery(event.target.value); setOpen(true); }} onKeyDown={event => {
          if (event.key === 'Escape') setOpen(false);
          if (event.key === 'Enter' && query.trim()) { event.preventDefault(); if (results.length) selectNode(results[0].id); else showToast('No matching sensor nodes'); }
        }} />
      <div id="node-search-results" className={`search-results${open && query.trim() ? ' show' : ''}`} onKeyDown={event => { if (event.key === 'Escape') { setOpen(false); inputRef.current?.focus(); } }}>
        {!results.length && <p className="search-empty">No matching nodes. Try a site name or node ID.</p>}
        {results.map(node => <button className="search-result" key={node.id} onClick={() => selectNode(node.id)}><span className="sr-text"><span className="sr-title">{node.name}</span><span className="sr-sub">{node.id} · {node.status}</span></span></button>)}
      </div>
    </div>
    <div className="nav-right">
      <a className="tb-btn ghost" href="/">Public view</a>
      <span className={`status-tag ${connection.status === 'online' && !apiUnavailable ? 'positive' : 'muted'}`} aria-label={`Monitoring status: ${sensorStatus}`}><span className="status-dot" aria-hidden="true" />{sensorStatus}</span>
      <button className="icon-btn" aria-label="Open incident queue" title="Open incident queue" onClick={() => onNavigate('alerts')}><Icon name="bell" /></button>
      <button className="icon-btn" aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`} title="Change theme" onClick={onToggleTheme}><Icon name={theme === 'light' ? 'moon' : 'sun'} /></button>
      <button className="staff-identity" onClick={() => onNavigate('settings')} aria-label={`Account settings for ${username}, ${role}`}><strong>{username}</strong><span>{role}</span></button>
      <button className="icon-btn" title="Log out of all your sessions" aria-label="Log out" disabled={loggingOut} onClick={async () => {
        if (loggingOut || !await confirm({ title: 'Log out?', message: 'This will sign you out of all your HEATSAFE sessions. Unsaved changes on this page will be lost.', confirmLabel: 'Log out' })) return;
        setLoggingOut(true);
        try { await logout(); } catch (error) { showToast(error.message); }
        finally { setLoggingOut(false); }
      }}><Icon name="logout" /></button>
    </div>
    {Number.isFinite(idleExpiresAt) && idleExpiresAt - Date.now() <= 120000 && <p className="session-warning status-tag warning" role="status">Session ending soon. Interact to stay signed in.</p>}
  </header>;
}
