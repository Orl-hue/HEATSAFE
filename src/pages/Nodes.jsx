import React, { useEffect, useState } from 'react';
import { Icon } from '../lib/icons.jsx';
import { useHeatsafe } from '../hooks/useHeatsafeState.jsx';
import { useToast } from '../hooks/useToast.jsx';

import { timeAgo } from '../lib/helpers.js';
import { samplingStatus } from '../lib/operationsUi.mjs';

export default function Nodes({ initialSearch }) {
  const { nodes, refresh, settings } = useHeatsafe();
  const showToast = useToast();
  const [query, setQuery] = useState(initialSearch || '');
  const [status, setStatus] = useState('');

  useEffect(() => {
    if (initialSearch) setQuery(initialSearch);
  }, [initialSearch]);

  const q = query.toLowerCase();
  const rows = nodes.filter(n =>
    (n.id.toLowerCase().includes(q) || n.name.toLowerCase().includes(q)) &&
    (!status || n.status === status)
  );

  return (
    <div className="page active">
      <div className="page-head">
        <div><h1>Sensor nodes</h1><p>{nodes.length} registered ESP32 + BME280 rooftop nodes</p></div>
      </div>
      <div className="toolbar">
        <div className="tb-input">
          <Icon name="search" style={{ width: 13, height: 13, verticalAlign: -2, marginRight: 6, color: 'var(--text-faint)' }} />
          <input
            aria-label="Search nodes by ID or location"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by node ID or location"
            style={{ background: 'none', border: 'none', color: 'var(--text)', outline: 'none', fontSize: 12.5, width: 'calc(100% - 30px)' }}
          />
        </div>
        <select aria-label="Filter nodes by status" className="tb-select" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option value="online">Online</option>
          <option value="low-battery">Low battery</option>
          <option value="offline">Offline</option>
        </select>
        <button className="tb-btn ghost" onClick={async () => {
          const ok = await refresh();
          showToast(ok ? 'Node list refreshed' : 'Unable to reach server — showing last known data');
        }}>
          <Icon name="refresh" />Refresh
        </button>
      </div>
      <div className="card table-wrap" style={{ padding: 0 }}>
        <table>
          <thead>
            <tr>
              <th>Node ID</th><th>Location</th><th>Temp</th><th>Humidity</th><th>Pressure</th>
              <th>Battery</th><th>Solar</th><th>Last alarm command</th><th>Last seen</th><th>Status</th><th>Device sampling</th>
            </tr>
          </thead>
          <tbody>
            {rows.length ? rows.map(n => (
              <tr key={n.id}>
                <td className="strong mono">{n.id}</td>
                <td>{n.name}</td>
                <td>{n.temp} °C</td>
                <td>{n.hum} %</td>
                <td>{Number.isFinite(n.pres) ? `${n.pres} hPa` : 'Unknown'}</td>
                <td>{Number.isFinite(n.batt) ? `${n.batt} %` : 'Unknown'}</td>
                <td>{typeof n.solar === 'boolean' ? (n.solar ? 'Yes' : 'No') : 'Unknown'}</td>
                <td>
                  {n.buzzer ? (
                    <span className="badge b-extreme">LED + buzzer</span>
                  ) : n.led ? (
                    <span className="badge b-danger">LED</span>
                  ) : (
                    <span style={{ color: 'var(--text-faint)' }}>Idle</span>
                  )}
                </td>
                <td>{timeAgo(n.lastSeen)}</td>
                <td><span className={`badge ${n.status === 'online' ? 'b-success' : n.status === 'low-battery' ? 'b-warning' : 'b-danger'}`}>{n.status}</span></td>
                <td>{samplingStatus(n, settings.samplingInterval)}</td>
              </tr>
            )) : (
              <tr><td colSpan={11} style={{ textAlign: 'center', color: 'var(--text-faint)', padding: 24 }}>No nodes match your filters.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
