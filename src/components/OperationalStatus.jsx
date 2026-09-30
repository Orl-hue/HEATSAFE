import React from 'react';
import { useHeatsafe } from '../hooks/useHeatsafeState.jsx';
import { formatPht } from '../lib/operationsUi.mjs';

export default function OperationalStatus({ onNavigate }) {
  const { connection, nodes, startupError } = useHeatsafe();
  const online = connection.status === 'online';
  const apiUnavailable = startupError || connection.lastSync === 'offline';
  const status = apiUnavailable ? 'Monitoring connection unavailable' : online ? 'Fresh telemetry available' : nodes.length ? 'No fresh sensor readings' : 'Waiting for the first sensor reading';
  return <section className="operational-strip no-print" aria-label="Operational context">
    <div className="context-heading"><strong>Tagum City · CDRRMO workflow</strong><span className="status-tag">Acceptance pending</span></div>
    <div className={`data-status ${online ? 'is-online' : 'is-offline'}`}>
      <span className="status-dot" aria-hidden="true" />
      <strong>{status}</strong>
      {nodes.length > 0 && <span>{online ? `${nodes.filter(node => node.status !== 'offline').length} / ${nodes.length} nodes reporting` : 'Current node availability unconfirmed'}</span>}
      {connection.lastTelemetryAt && <span>Last received: {formatPht(connection.lastTelemetryAt)}</span>}
      <button className="text-button" onClick={() => onNavigate('nodes')}>Review nodes</button>
    </div>
    <details className="operational-guidance"><summary>Monitoring guidance</summary><p>Local sensor estimates, not an official PAGASA bulletin. Follow the approved duty procedure; prediction alerts remain disabled.</p></details>
  </section>;
}
