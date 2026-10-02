import React, { useEffect, useRef, useState } from 'react';
import { operationsRequest } from '../lib/api.js';
import { useAuth } from '../hooks/useAuth.jsx';
import { useConfirm } from '../hooks/useConfirm.jsx';
import { useUnsavedChanges } from '../hooks/useNavigationGuard.jsx';
import { filterIncidents, formatPht, summarizeIncidents } from '../lib/operationsUi.mjs';

export default function IncidentQueue() {
  const { role } = useAuth();
  const confirm = useConfirm();
  const canAct = role === 'administrator';
  const refreshSeconds = import.meta.env.PROD ? 60 : 10;
  const [entries, setEntries] = useState([]);
  const [notes, setNotes] = useState({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('active');
  const [query, setQuery] = useState('');
  const [lastChecked, setLastChecked] = useState(null);
  const version = useRef(0);
  useUnsavedChanges(Object.values(notes).some(Boolean) || busy, {
    label: 'Incident action notes',
    busy,
    reviewReason: busy ? 'Wait for the incident update to finish before logging out.' : 'Record or clear the incident action notes before logging out.'
  });
  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    const refresh = async () => {
      if (inFlight || document.visibilityState === 'hidden') return;
      inFlight = true;
      const requestVersion = version.current;
      try {
        const result = await operationsRequest('incidents');
        if (!cancelled && requestVersion === version.current) { setEntries(result.incidents); setError(''); setLastChecked(new Date().toISOString()); }
      } catch (err) { if (!cancelled && requestVersion === version.current) setError(`Updates unavailable: ${err.message}. Displayed incidents may be outdated. Use the approved backup contact channel.`); }
      finally { inFlight = false; if (!cancelled) setLoading(false); }
    };
    refresh();
    const timer = setInterval(refresh, refreshSeconds * 1000);
    document.addEventListener('visibilitychange', refresh);
    return () => { cancelled = true; clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, []);
  async function act(id, action) {
    if (busy || !canAct) return;
    if (action === 'resolved' && !await confirm({ title: 'Resolve incident?', message: `Record: ${id}\nAction note: ${notes[id] || ''}\n\nConfirm that you reviewed the below-danger observation and your action note. Resolution does not certify the site safe.`, confirmLabel: 'Resolve incident', danger: true })) return;
    version.current++;
    setBusy(true);
    try {
      const result = await operationsRequest('incidents', { id, action, note: notes[id] || '' });
      version.current++;
      setEntries(result.incidents); setNotes(previous => ({ ...previous, [id]: '' })); setError(''); setNotice(`Incident ${action}. Your action has been recorded.`);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  const counts = summarizeIncidents(entries);
  const visible = filterIncidents(entries, filter, query);
  return <section className="incident-workspace" aria-labelledby="incident-heading" aria-busy={loading || busy}>
    <div className="metric-strip">{[['open', 'Awaiting acknowledgement'], ['overdue', 'Acknowledgement overdue'], ['acknowledged', 'Under review'], ['resolved', 'Resolved records']].map(([key, label]) => <div className={`metric-tile ${key === 'overdue' && counts[key] ? 'attention' : ''}`} key={key}><span>{label}</span><strong>{loading ? '—' : counts[key]}</strong></div>)}</div>
    <div className="card ops-panel">
      <div className="panel-heading"><div><h2 id="incident-heading">Duty officer incident queue</h2><p>Prioritize overdue and extreme incidents. Updates every {refreshSeconds} seconds while this page is visible.</p></div><span className="status-tag">{canAct ? 'Response access' : 'Read-only access'}</span></div>
      <p className="inline-notice">Escalation records a contact outcome; it does not contact another person. Follow the approved duty procedure.</p>
      <div className="ops-toolbar"><label className="ops-field">Find an incident<input type="search" placeholder="Node, site or incident ID" value={query} onChange={event => setQuery(event.target.value)} /></label><label className="ops-field">Show<select aria-label="Incident status" value={filter} onChange={event => setFilter(event.target.value)}><option value="active">Active incidents</option><option value="overdue">Overdue acknowledgement</option><option value="open">Awaiting acknowledgement</option><option value="acknowledged">Under review</option><option value="resolved">Resolved records</option><option value="all">All incidents</option></select></label></div>
      {error && <p className="feedback error" role="alert">{error}</p>}
      {notice && <p className="feedback success" role="status">{notice}</p>}
      <p className="result-meta">{loading ? 'Loading incident records…' : `${visible.length} matching records`} · Last checked: {formatPht(lastChecked)}</p>
      {!loading && !error && !visible.length && <div className="empty-state"><h3>No matching incidents</h3><p>{entries.length ? 'Change the filters or search terms to see other records.' : 'No incidents have been recorded since this workflow was enabled. This is not a statement that all sites are safe.'}</p></div>}
      {visible.map(entry => <article key={entry.id} className={`incident-card ${entry.overdue ? 'is-overdue' : ''}`}>
        <div className="panel-heading"><div><h3>{entry.nodeName || entry.nodeId}</h3><p className="mono">{entry.nodeId}</p></div><div className="badge-group"><span className={`badge ${entry.level === 'extreme' ? 'b-extreme' : 'b-danger'}`}>{entry.level === 'extreme' ? 'Extreme danger' : 'Danger'}</span><span className="status-tag">{entry.status}</span>{entry.overdue && <span className="status-tag warning">Acknowledgement overdue</span>}</div></div>
        <dl className="incident-times"><div><dt>Opened</dt><dd>{formatPht(entry.openedAt)}</dd></div><div><dt>Acknowledge by</dt><dd>{formatPht(entry.acknowledgeBy)}</dd></div></dl>
        {entry.acknowledgedAt && <p className="action-record"><strong>Acknowledged · {entry.acknowledgedBy}</strong><span>{entry.acknowledgement}</span></p>}
        {entry.escalatedAt && <p className="action-record"><strong>Escalation · {entry.escalatedBy}</strong><span>{entry.escalation}</span></p>}
        {entry.clearedAt && <p className="inline-notice">Below-danger observation: {formatPht(entry.clearedAt)}. Present site safety still needs review.</p>}
        {entry.resolvedAt && <p className="action-record"><strong>Resolved · {entry.resolvedBy} · {formatPht(entry.resolvedAt)}</strong><span>{entry.resolution}</span></p>}
        {canAct && entry.status !== 'resolved' && <div className="incident-actions">
          <label className="ops-field" htmlFor={`note-${entry.id}`}>Action / contact outcome<textarea id={`note-${entry.id}`} rows={2} maxLength={1000} aria-describedby={`help-${entry.id}`} value={notes[entry.id] || ''} onChange={event => setNotes(previous => ({ ...previous, [entry.id]: event.target.value }))} /></label>
          <p id={`help-${entry.id}`} className="field-help">A note is required. Avoid medical or unnecessary personal information. Resolution requires acknowledgement and a below-danger observation.</p>
          <div className="button-row">
            {entry.status === 'open' && <button className="tb-btn" disabled={busy || !notes[entry.id]?.trim()} onClick={() => act(entry.id, 'acknowledged')}>Acknowledge</button>}
            <button className="tb-btn ghost" disabled={busy || !notes[entry.id]?.trim()} onClick={() => act(entry.id, 'escalated')}>Record escalation</button>
            <button className="tb-btn ghost" disabled={busy || !notes[entry.id]?.trim() || !entry.clearedAt || !entry.acknowledgedAt} onClick={() => act(entry.id, 'resolved')}>Resolve incident</button>
          </div>
        </div>}
        <details className="record-details"><summary>Record identifier</summary><span className="mono">{entry.id}</span></details>
      </article>)}
    </div>
  </section>;
}
