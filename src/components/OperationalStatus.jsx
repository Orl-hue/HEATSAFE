import React from 'react';
import { useHeatsafe } from '../hooks/useHeatsafeState.jsx';
import { formatPht } from '../lib/operationsUi.mjs';

export default function OperationalStatus({ onNavigate }) {
  const { connection, nodes } = useHeatsafe();
  const online = connection.status === 'online';
  return <section className="operational-strip no-print" aria-label="Operational context">
    <div className="context-heading"><strong>Tagum City · CDRRMO workflow</strong><span className="status-tag">Acceptance pending</span></div>
    <div className={`data-status ${online ? 'is-online' : 'is-offline'}`}>
      <span className="status-dot" aria-hidden="true" />
      <strong>{online ? 'Fresh telemetry available' : 'No live telemetry — historical data only'}</strong>
      <span>{online ? `${nodes.filter(node => node.status !== 'offline').length} / ${nodes.length} nodes reporting` : 'Current node availability unconfirmed'}</span>
      <span>Last received: {formatPht(connection.lastTelemetryAt)}</span>
      <button className="text-button" onClick={() => onNavigate('nodes')}>Review nodes</button>
    </div>
    <p>Local sensor estimates, not an official PAGASA bulletin. Follow the approved duty procedure; prediction alerts remain disabled.</p>
  </section>;
}
