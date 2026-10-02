import React from 'react';
import { useAuth } from '../hooks/useAuth.jsx';
import { Icon } from '../lib/icons.jsx';
import BrandLogo from './BrandLogo.jsx';
import { focusNavigationButton } from '../lib/navigation.js';

export const NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
  { id: 'live', label: 'Live monitoring', icon: 'live' },
  { id: 'map', label: 'Heat map', icon: 'map' },
  { id: 'ai', label: 'Safety forecast', icon: 'brain' },
  { id: 'analytics', label: 'Historical analytics', icon: 'chart' },
  { id: 'nodes', label: 'Sensor nodes', icon: 'nodes' },
  { id: 'alerts', label: 'Alerts', icon: 'bell' },
  { id: 'reports', label: 'Reports', icon: 'report' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
  { id: 'administration', label: 'Administration', icon: 'user' }
];

export default function Sidebar({ currentPage, onNavigate, collapsed, onToggleCollapse, allPagesOpen, onCloseAllPages }) {
  const { role } = useAuth();
  return (
    <aside className={`sidebar${collapsed ? ' collapsed' : ''}`}>
      <button type="button" className="brand" aria-label="HEATSAFE dashboard" onClick={() => onNavigate('dashboard')}>
        <span className="workspace-brand">
          <BrandLogo compact decorative />
          <span className="workspace-wordmark">HEAT<span>SAFE</span><small>ENVIRONMENTAL INTELLIGENCE</small></span>
        </span>
      </button>
      <nav id="primary-navigation" className={`navgroup${allPagesOpen ? ' all-pages-open' : ''}`} aria-label="Primary navigation"
        onKeyDown={event => {
          if (event.key === 'Escape' && allPagesOpen) { event.preventDefault(); onCloseAllPages(); }
          else focusNavigationButton(event);
        }}>
        {NAV.filter(n => n.id !== 'administration' || role === 'administrator').map(n => (
          <button type="button"
            key={n.id}
            className={`navitem${currentPage === n.id ? ' active' : ''}`}
            data-nav-icon={n.icon}
            title={n.label}
            aria-label={n.label}
            aria-current={currentPage === n.id ? 'page' : undefined}
            onClick={() => onNavigate(n.id)}
          >
            <Icon name={n.icon} />
            <span className="navlabel">{n.label}</span>
          </button>
        ))}
      </nav>
      <div className="sidebar-footer">
        <button type="button" className="collapse-btn" onClick={onToggleCollapse} aria-expanded={!collapsed} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
            className="collapse-chevron">
            <path d="M15 18l-6-6 6-6" />
          </svg>
          <span className="navlabel">{collapsed ? 'Expand' : 'Collapse'}</span>
        </button>
      </div>
    </aside>
  );
}
