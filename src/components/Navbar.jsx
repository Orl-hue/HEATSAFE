import React, { useEffect, useRef, useState } from 'react';
import { Icon } from '../lib/icons.jsx';
import { useClock } from '../hooks/useClock.js';
import { useHeatsafe } from '../hooks/useHeatsafeState.jsx';
import { useAuth } from '../hooks/useAuth.jsx';
import { useToast } from '../hooks/useToast.jsx';
import { useConfirm } from '../hooks/useConfirm.jsx';
import { useNavigationGuard } from '../hooks/useNavigationGuard.jsx';

export default function Navbar({ currentPage, onNavigate, theme, onToggleTheme }) {
  const { date, time } = useClock();
  const { nodes } = useHeatsafe();
  const { username, role, logout, idleExpiresAt } = useAuth();
  const showToast = useToast();
  const confirm = useConfirm();
  const { getDrafts, saveDrafts } = useNavigationGuard();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const searchRef = useRef(null);
  const inputRef = useRef(null);
  const results = nodes.filter(node => `${node.id} ${node.name} ${node.status}`.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 6);
  useEffect(() => {
    const close = event => { if (!searchRef.current?.contains(event.target)) setOpen(false); };
    const shortcut = event => {
      if (event.defaultPrevented || document.querySelector('dialog[open], [aria-modal="true"]')) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
        setOpen(true);
      }
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', shortcut);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', shortcut);
    };
  }, []);
  const selectNode = id => { setOpen(false); setQuery(''); onNavigate('nodes', { nodeSearch: id }); };
  return <header className="navbar">
    <div className="nav-clock"><span>{date}</span><strong className="mono">{time}</strong></div>
    <div className="search" ref={searchRef} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <Icon name="search" />
      <input ref={inputRef} aria-label="Search sensor nodes" aria-keyshortcuts="Control+k Meta+k" aria-expanded={open && Boolean(query.trim())} aria-controls="node-search-results"
        placeholder="Find a node or site" value={query} onFocus={() => setOpen(true)}
        onChange={event => { setQuery(event.target.value); setOpen(true); }} onKeyDown={event => {
          if (event.key === 'Escape') setOpen(false);
          if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && query.trim() && results.length) {
            event.preventDefault(); setOpen(true);
            const last = event.key === 'ArrowUp';
            requestAnimationFrame(() => {
              const buttons = searchRef.current?.querySelectorAll('.search-result');
              buttons?.[last ? buttons.length - 1 : 0]?.focus();
            });
          }
          if (event.key === 'Enter' && query.trim()) { event.preventDefault(); if (results.length) selectNode(results[0].id); else showToast('No matching sensor nodes'); }
        }} />
      {query ? <button type="button" className="search-clear" aria-label="Clear node search" onClick={() => { setQuery(''); inputRef.current?.focus(); }}><Icon name="x" /></button>
        : <kbd className="search-shortcut" title="Search nodes: Ctrl+K or Command+K" aria-hidden="true">{navigator.platform?.startsWith('Mac') ? '⌘ K' : 'Ctrl K'}</kbd>}
      <div id="node-search-results" className={`search-results${open && query.trim() ? ' show' : ''}`} onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); inputRef.current?.focus(); setOpen(false); }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          const buttons = [...event.currentTarget.querySelectorAll('.search-result')];
          const index = buttons.indexOf(event.target);
          if (index < 0) return;
          event.preventDefault();
          const next = index + (event.key === 'ArrowDown' ? 1 : -1);
          if (next < 0 || next >= buttons.length) inputRef.current?.focus();
          else buttons[next].focus();
        }
      }}>
        {!results.length && <p className="search-empty">No matching nodes. Try a site name or node ID.</p>}
        {results.map(node => <button className="search-result" key={node.id} onClick={() => selectNode(node.id)}><span className="sr-text"><span className="sr-title">{node.name}</span><span className="sr-sub">{node.id} · {node.status}</span></span></button>)}
      </div>
    </div>
    <div className="nav-right">
      <a className="tb-btn ghost" href="/">Public view</a>
      <button className="icon-btn nav-action" data-nav-icon="bell" data-tooltip="Incident queue" aria-current={currentPage === 'alerts' ? 'page' : undefined} aria-label="Open incident queue" title="Open incident queue" onClick={() => onNavigate('alerts')}><Icon name="bell" /></button>
      <button className="icon-btn nav-action theme-toggle" data-tooltip={`${theme === 'light' ? 'Dark' : 'Light'} theme`} aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`} title="Change theme" onClick={onToggleTheme}><Icon key={theme} className="theme-toggle-icon" name={theme === 'light' ? 'moon' : 'sun'} /></button>
      <button className="staff-identity" aria-current={currentPage === 'settings' ? 'page' : undefined} onClick={() => onNavigate('settings')} aria-label={`Account settings for ${username}, ${role}`}><strong>{username}</strong><span>{role}</span></button>
      <button className="icon-btn nav-action" data-nav-icon="logout" data-tooltip={loggingOut ? 'Signing out…' : 'Log out'} title="Log out of all your sessions" aria-label="Log out" aria-busy={loggingOut} disabled={loggingOut} onClick={async () => {
        if (loggingOut) return;
        const drafts = getDrafts();
        const review = drafts.find(draft => draft.reviewReason || !draft.save);
        const pendingSave = drafts.some(draft => draft.busy);
        const choice = await confirm(drafts.length ? {
          title: pendingSave ? 'An operation is still in progress' : 'Save changes before logging out?', variant: 'logout',
          message: pendingSave ? 'Wait for the current operation to finish before logging out.' : `You have unsaved changes: ${drafts.map(draft => draft.label || 'Settings').join(', ')}.`,
          detail: review?.reviewReason || 'Save your changes before signing out, or choose to log out without saving.',
          actions: pendingSave ? [{ label: 'Cancel', value: false, ghost: true }] : [
            { label: 'Cancel', value: false, ghost: true },
            { label: 'Log out without saving', value: 'discard', ghost: true },
            review ? { label: 'Review changes', value: 'review', icon: 'arrowright' }
              : { label: 'Save and log out', value: 'saved', onSelect: saveDrafts, busyLabel: 'Saving changes…', icon: 'logout' }
          ]
        } : { title: 'Log out?', message: 'This will sign you out of all your HEATSAFE sessions.', confirmLabel: 'Log out', variant: 'logout' });
        if (!choice) return;
        if (choice === 'review') { onNavigate(currentPage); return; }
        setLoggingOut(true);
        try { await logout(); showToast(choice === 'saved' ? 'Changes saved. Signed out of all HEATSAFE sessions.' : 'Signed out of all HEATSAFE sessions.'); } catch (error) { showToast(error.message); }
        finally { setLoggingOut(false); }
      }}>{loggingOut ? <span className="nav-spinner" aria-hidden="true" /> : <Icon name="logout" />}</button>
    </div>
    {Number.isFinite(idleExpiresAt) && idleExpiresAt - Date.now() <= 120000 && <p className="session-warning status-tag warning" role="status">Session ending soon. Interact to stay signed in.</p>}
  </header>;
}
