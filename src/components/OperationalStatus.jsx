import React from 'react';
import { useHeatsafe } from '../hooks/useHeatsafeState.jsx';
import { formatPht } from '../lib/operationsUi.mjs';

export default function OperationalStatus({ onNavigate, children }) {
  const { connection, nodes, startupError } = useHeatsafe();
  const online = connection.status === 'online';
  const apiUnavailable = startupError || connection.lastSync === 'offline';
  const status = apiUnavailable ? 'Monitoring connection unavailable' : online ? 'Fresh telemetry available' : nodes.length ? 'No fresh sensor readings' : 'Waiting for the first sensor reading';
  return <section className="operational-strip no-print" aria-label="Operational context">
    <div className={`data-status ${online ? 'is-online' : 'is-offline'}`}>
      <span className="status-dot" aria-hidden="true" />
      <strong role="status">{status}</strong>
      {connection.lastTelemetryAt && <span>Last received: {formatPht(connection.lastTelemetryAt)}</span>}
      <button className="text-button" onClick={() => onNavigate('nodes')}>Review nodes</button>
    </div>
    <details className="operational-guidance"><summary>Monitoring details</summary><p>St. Mary's College of Tagum Inc. monitoring. {nodes.filter(node => node.status !== 'offline').length} / {nodes.length} school sensors reporting. Local sensor estimates are not an official PAGASA bulletin. Follow the school's approved campus safety procedure; prediction alerts remain disabled.</p></details>
    {children}
  </section>;
}
