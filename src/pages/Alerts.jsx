import React from 'react';
import IncidentQueue from '../components/IncidentQueue.jsx';
import { useAuth } from '../hooks/useAuth.jsx';
import { Icon } from '../lib/icons.jsx';
import { useHeatsafe } from '../hooks/useHeatsafeState.jsx';
import { alertLevelColor, alertLevelIcon } from '../lib/helpers.js';

export default function Alerts() {
  const { alerts, notificationLog = [] } = useHeatsafe();
  const { role } = useAuth();


  return (
    <div className="page active">
      <div className="page-head">
        <div><h1>Alert center</h1><p>Threshold incidents and recent observations. Prediction alerts remain disabled.</p></div>
      </div>
      <IncidentQueue />
      <details className="card record-details"><summary>Recent observations (limited history, not the incident queue)</summary>
        {alerts.length ? alerts.map((a, i) => (
          <div className="alert-item" key={i}>
            <div className="alert-ic" style={{ background: alertLevelColor(a.level) + '22', color: alertLevelColor(a.level) }}>
              <Icon name={alertLevelIcon(a.level)} />
            </div>
            <div className="alert-body">
              <div className="row1"><span className="title">{a.title}</span><span className="time">Recorded observation</span></div>
              <div className="desc">{a.desc}</div>
            </div>
          </div>
        )) : (
          <div style={{ textAlign: 'center', color: 'var(--text-faint)', padding: 24 }}>
            No alerts to show.
          </div>
        )}
      </details>

      {/* Notification log — this is what stands in for the proposal's "SMS
          Notification Logs" module now that SMS has been replaced with
          email. Every automatic threshold alert and manual test send is
          recorded here, success or failure, with the real reason when it
          fails (e.g. SMTP not configured) rather than a fabricated
          "delivered" status. */}
      {role === 'administrator' && <><div className="section-title" style={{ marginTop: 18 }}><Icon name="mail" />Email notification log</div>
      <div className="card table-wrap" style={{ padding: 0 }}>
        <table>
          <thead>
            <tr><th>Notification</th><th>Recipients</th><th>Status</th><th>Time</th></tr>
          </thead>
          <tbody>
            {notificationLog.length ? notificationLog.map((n, i) => (
              <tr key={i}>
                <td className="strong">{n.title}</td>
                <td>{n.recipients && n.recipients.length ? n.recipients.join(', ') : '—'}</td>
                <td>
                  {n.sent ? (
                    <span className="badge b-success"><Icon name="check" style={{ width: 12, height: 12 }} />SMTP accepted; delivery unconfirmed</span>
                  ) : (
                    <span className="badge b-danger" title={n.reason || ''}>Failed{n.reason ? ` — ${n.reason}` : ''}</span>
                  )}
                </td>
                <td className="mono" style={{ color: 'var(--text-faint)' }}>{new Date(n.time).toLocaleString()}</td>
              </tr>
            )) : (
              <tr><td colSpan={4} style={{ textAlign: 'center', color: 'var(--text-faint)', padding: 20 }}>
                No notifications sent yet.
              </td></tr>
            )}
          </tbody>
        </table>
      </div></>}
    </div>
  );
}
