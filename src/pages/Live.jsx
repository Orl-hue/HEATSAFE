import React from 'react';
import { Icon } from '../lib/icons.jsx';
import { useHeatsafe } from '../hooks/useHeatsafeState.jsx';
import { timeAgo } from '../lib/helpers.js';

export default function Live() {
  const { nodes, connection } = useHeatsafe();

  return (
    <div className="page active">
      <div className="page-head">
        <div><h1>Live monitoring</h1><p>Real-time telemetry across all rooftop nodes</p></div>
        <div className="status-chip">{connection.status === 'online' ? 'Telemetry connected' : 'Telemetry offline'}</div>
      </div>
      <div className="grid grid-3">
        {!nodes.length && <div className="card empty-state"><h2>Waiting for sensor readings</h2><p>No nodes have reported. Check the configured device connection; there are no live readings to assess.</p></div>}
        {nodes.map(n => (
          <div className="card" key={n.id}>
            <div className="card-title">{n.name} <span className="mono" style={{ color: 'var(--text-faint)' }}>{n.id}</span></div>
            <div className="stat-sub">Last received: {timeAgo(n.lastSeen)}{n.status === 'offline' ? ' · historical reading' : ''}</div>
            <div className="live-row"><span className="lbl"><Icon name="thermo" />Temperature</span><span className="val">{n.temp} °C</span></div>
            <div className="live-row"><span className="lbl"><Icon name="droplet" />Humidity</span><span className="val">{n.hum} %</span></div>
            <div className="live-row"><span className="lbl"><Icon name="gauge" />Pressure</span><span className="val">{Number.isFinite(n.pres) ? `${n.pres} hPa` : 'Unknown'}</span></div>
            <div className="live-row"><span className="lbl"><Icon name="battery" />Battery</span><span className="val">{Number.isFinite(n.batt) ? `${n.batt} %` : 'Unknown'}</span></div>
            <div className="live-row"><span className="lbl"><Icon name="sun" />Solar</span><span className="val">{typeof n.solar === 'boolean' ? (n.solar ? 'Charging' : 'Idle') : 'Unknown'}</span></div>
            <div className="live-row">
              <span className="lbl"><Icon name={n.status === 'offline' ? 'wifioff' : 'wifi'} />Status</span>
              <span className={`badge ${n.status === 'online' ? 'b-success' : n.status === 'low-battery' ? 'b-warning' : 'b-danger'}`}>{n.status}</span>
            </div>
            {/* Local edge alarm state — mirrors exactly what the physical
                node's LED and buzzer are doing right now, since both are
                driven server-side (see lib/telemetry.js) and read back by
                the firmware on every telemetry POST response. */}
            <div className="live-row">
              <span className="lbl"><Icon name="alert" />Last alarm command</span>
              <span className="val" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span title="LED indicator" style={{
                  width: 9, height: 9, borderRadius: '50%',
                  background: n.led ? '#F97316' : 'var(--card-2)',
                  boxShadow: n.led ? '0 0 6px #F97316' : 'none'
                }} />
                <span title="Buzzer" style={{
                  width: 9, height: 9, borderRadius: '50%',
                  background: n.buzzer ? '#DC2626' : 'var(--card-2)',
                  boxShadow: n.buzzer ? '0 0 6px #DC2626' : 'none'
                }} />
                <span style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>
                  {n.status === 'offline' ? 'Unknown — node offline' : n.buzzer ? 'LED + buzzer' : n.led ? 'LED only' : 'Idle'}
                </span>
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
