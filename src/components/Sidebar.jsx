import React from 'react';
import { useAuth } from '../hooks/useAuth.jsx';
import { Icon } from '../lib/icons.jsx';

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

export default function Sidebar({ currentPage, onNavigate, collapsed, onToggleCollapse }) {
  const { role } = useAuth();
  return (
    <aside className={`sidebar${collapsed ? ' collapsed' : ''}`}>
      <button type="button" className="brand" aria-label="HEATSAFE dashboard" onClick={() => onNavigate('dashboard')}>
        <div className="brand-mark">
          <svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 2v4M12 18v4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M2 12h4M18 12h4M4.9 19.1l2.8-2.8M16.3 7.7l2.8-2.8" />
            <circle cx="12" cy="12" r="4" />
          </svg>
        </div>
        <div className="brand-text">
          <div className="t1">HEATSAFE</div>
          <div className="t2">Early Warning Grid</div>
        </div>
      </button>
      <nav className="navgroup" aria-label="Primary navigation">
        {NAV.filter(n => n.id !== 'administration' || role === 'administrator').map(n => (
          <button type="button"
            key={n.id}
            className={`navitem${currentPage === n.id ? ' active' : ''}`}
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
            style={{ transition: 'transform .2s', transform: collapsed ? 'rotate(180deg)' : 'rotate(0deg)' }}>
            <path d="M15 18l-6-6 6-6" />
          </svg>
          <span className="navlabel">{collapsed ? 'Expand' : 'Collapse'}</span>
        </button>
      </div>
    </aside>
  );
}
