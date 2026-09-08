import React from 'react';
import { Icon } from '../lib/icons.jsx';

export default function StatCard({ icon, label, value, unit, sub, trend, trendVal, color, tint }) {
  return (
    <div
      className="card stat-card"
      style={tint ? { background: color + '14', border: `0.5px solid ${color}33` } : undefined}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
        <div className="stat-icon" style={{ background: color + '22', color, marginBottom: 0 }}>
          <Icon name={icon} />
        </div>
        <div className="card-title" style={Object.assign({ marginBottom: 0 }, tint ? { color } : undefined)}>{label}</div>
      </div>
      <div className="stat-val" style={tint ? { color } : undefined}>
        <span>{value ?? '—'}</span>
        <span style={{ fontSize: 13, color: tint ? color : 'var(--text-faint)', fontWeight: 500 }}> {unit || ''}</span>
      </div>
      <div className="stat-sub">{sub || ''}</div>
      {trend && (
        <div className={`trend ${trend === 'flat' ? '' : trend}`}>
          <Icon name={trend === 'up' ? 'trendup' : trend === 'down' ? 'trenddown' : 'check'} />
          {trendVal}
        </div>
      )}
    </div>
  );
}
