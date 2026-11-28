import React from 'react';
import { Icon } from '../lib/icons.jsx';
import { useHeatsafe } from '../hooks/useHeatsafeState.jsx';
import { timeAgo } from '../lib/helpers.js';
import { isFreshNode } from '../lib/operationsUi.mjs';

export default function Live() {
  const { nodes, connection, settings } = useHeatsafe();
  const now = Date.now();
  const fresh = node => connection.status === 'online' && isFreshNode(node, settings, now);

  return (
    <div className="page active">
      <div className="page-head">
        <div><h1>Live monitoring</h1><p>Real-time telemetry from the school's configured monitoring stations</p></div>
        <div className="status-chip">{nodes.some(fresh) ? 'Telemetry connected' : 'Telemetry offline'}</div>
      </div>
      <div className="grid grid-3">
        {!nodes.length && <div className="card empty-state"><h2>Waiting for sensor readings</h2><p>No nodes have reported. Check the configured device connection; there are no live readings to assess.</p></div>}
        {nodes.map(n => {
          const sourceFresh = fresh(n);
          const status = sourceFresh ? n.status : 'offline';
          const temperature = sourceFresh && Number.isFinite(n.temp) ? `${n.temp} °C` : '—';
          const humidity = sourceFresh && Number.isFinite(n.hum) && n.hum >= 0 && n.hum <= 100 ? `${n.hum} %` : '—';
          const alarmKnown = sourceFresh && typeof n.led === 'boolean' && typeof n.buzzer === 'boolean';
          const ledOn = alarmKnown && n.led;
          const buzzerOn = alarmKnown && n.buzzer;
          return (
          <div className="card" key={n.id}>
            <div className="card-title">{n.name} <span className="mono" style={{ color: 'var(--text-faint)' }}>{n.id}</span></div>
            <div className="stat-sub">Last received: {timeAgo(n.lastSeen)}{!sourceFresh ? ' · historical reading' : ''}</div>
            {!sourceFresh && <p className="stat-sub">Waiting for fresh telemetry. Current measurements and device state are unavailable.</p>}
            <div className="live-row"><span className="lbl"><Icon name="thermo" />Air temperature</span><span className="val">{temperature}</span></div>
            <div className="live-row"><span className="lbl"><Icon name="thermo" />Heat index (feels like)</span><span className="val">{sourceFresh && Number.isFinite(n.hi) ? `${n.hi} ?C` : "?"}</span></div>
            <div className="live-row"><span className="lbl"><Icon name="droplet" />Humidity</span><span className="val">{humidity}</span></div>
            <div className="live-row"><span className="lbl"><Icon name="battery" />Battery</span><span className="val">{sourceFresh && Number.isFinite(n.batt) && n.batt >= 0 && n.batt <= 100 ? `${n.batt} %` : 'Unknown'}</span></div>
            <div className="live-row"><span className="lbl"><Icon name="sun" />Solar</span><span className="val">{sourceFresh && typeof n.solar === 'boolean' ? (n.solar ? 'Charging' : 'Idle') : 'Unknown'}</span></div>
            <div className="live-row">
              <span className="lbl"><Icon name={status === 'offline' ? 'wifioff' : 'wifi'} />Status</span>
              <span className={`badge ${status === 'online' ? 'b-success' : status === 'low-battery' ? 'b-warning' : 'b-danger'}`}>{status}</span>
            </div>
            {/* A server-issued command is not proof of physical actuation.
                Unknown or stale commands must not light the indicators. */}
            <div className="live-row">
              <span className="lbl"><Icon name="alert" />Last alarm command</span>
              <span className="val" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span title="Last LED command" style={{
                  width: 9, height: 9, borderRadius: '50%',
                  background: ledOn ? '#F97316' : 'var(--card-2)',
                  boxShadow: ledOn ? '0 0 6px #F97316' : 'none'
                }} />
                <span title="Last buzzer command" style={{
                  width: 9, height: 9, borderRadius: '50%',
                  background: buzzerOn ? '#DC2626' : 'var(--card-2)',
                  boxShadow: buzzerOn ? '0 0 6px #DC2626' : 'none'
                }} />
                <span style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>
                  {!sourceFresh ? 'Unknown — node offline' : !alarmKnown ? 'Unknown — not reported' : n.buzzer ? (n.led ? 'LED + buzzer' : 'Buzzer only') : n.led ? 'LED only' : 'Idle'}
                </span>
              </span>
            </div>
          </div>
        ); })}
      </div>
    </div>
  );
}
