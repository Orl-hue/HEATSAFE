import React, { useEffect, useState } from 'react';
import { useAuth } from '../hooks/useAuth.jsx';
import { operationsRequest } from '../lib/api.js';
import { useConfirm } from '../hooks/useConfirm.jsx';
import { useUnsavedChanges } from '../hooks/useNavigationGuard.jsx';

const emptyForm = { username: '', role: 'administrator', active: true, password: '' };

export default function Administration() {
  const { role, username } = useAuth();
  const confirm = useConfirm();
  const [users, setUsers] = useState([]);
  const [events, setEvents] = useState([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [more, setMore] = useState(true);
  const [form, setForm] = useState(emptyForm);
  const [savedForm, setSavedForm] = useState(JSON.stringify(emptyForm));
  useUnsavedChanges(JSON.stringify(form) !== savedForm || busy, {
    label: 'Staff account form',
    busy,
    reviewReason: busy ? 'Wait for the account operation to finish before logging out.' : 'Review and save the staff account form before logging out.'
  });
  async function refresh() {
    setLoading(true);
    try {
    const [accounts, journal] = await Promise.all([operationsRequest('users'), operationsRequest('audit')]);
    setUsers(accounts.users); setEvents(journal.events);
    setMore(journal.events.length === 100); setError('');
    } finally { setLoading(false); }
  }
  useEffect(() => { if (role === 'administrator') refresh().catch(error => setError(error.message)); }, [role]);
  if (role !== 'administrator') return <div className="card">Administrator access required.</div>;
  async function save(event) {
    event.preventDefault();
    if (busy || loading) return;
    if (!await confirm({ title: editing ? 'Save staff access changes?' : 'Create staff account?', message: `Account: ${form.username}\nRole: ${form.role}\nStatus: ${form.active ? 'Enabled' : 'Disabled'}\n\n${editing ? "All of this account's sessions will be revoked. Disabling access prevents sign-in." : 'This grants access to the system with the selected role.'}`, confirmLabel: editing ? 'Save account changes' : 'Create staff account', danger: editing && !form.active })) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const payload = { username: form.username, role: form.role, active: form.active, password: form.password };
      if (!payload.password) delete payload.password;
      await operationsRequest('users', payload);
      setForm(emptyForm); setSavedForm(JSON.stringify(emptyForm));
      setEditing(false);
      if (payload.username === username) { window.location.reload(); return; }
      await refresh(); setMessage('Account saved. Existing sessions for that account were revoked.');
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  async function backup() {
    if (busy || !await confirm({ title: 'Download encrypted backup?', message: 'The download includes encrypted staff credentials and operational records. Store it securely and keep the backup key separately. It does not include the SQL historical archive.', confirmLabel: 'Download backup' })) return;
    setBusy(true);
    try {
      const data = await operationsRequest('backup', {});
      const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = `heatsafe-${Date.now()}.backup.json`;
      document.body.appendChild(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage('Encrypted backup prepared. Keep the backup key separately and verify a restore.'); await refresh();
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  return <div className="page active admin-workspace" aria-busy={busy || loading}>
    <div className="page-head"><div><h1>Administration</h1><p>Named staff accounts, audit history and encrypted backup</p></div></div>
    {message && <p className="feedback success" role="status">{message}</p>}
    {error && <p className="feedback error" role="alert">{error}</p>}
    <section className="card">
      <h2>Administrator access</h2><p>Only administrators can sign in and manage the system. Public visitors view published readings without an account. Existing viewer and operator accounts cannot sign in.</p>
      {loading && <p role="status">Loading staff and audit records…</p>}
      <div className="table-region" role="region" aria-label="Staff accounts" tabIndex={0}><table><thead><tr><th scope="col">Username</th><th scope="col">Role</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead><tbody>{users.map(user => <tr key={user.username}>
        <td>{user.username}</td><td>{user.role}</td><td>{user.active ? 'Active' : 'Disabled'}</td>
        <td><button className="tb-btn ghost" disabled={busy} aria-label={`Edit ${user.username}`} onClick={() => { const draft = { ...user, password: '' }; setForm(draft); setSavedForm(JSON.stringify(draft)); setEditing(true); document.getElementById('staff-form')?.scrollIntoView({ block: 'center' }); }}>Edit account</button></td>
      </tr>)}</tbody></table></div>
      <form id="staff-form" className="admin-form" onSubmit={save}>
        <h3>{editing ? `Edit account: ${form.username}` : 'Create a named staff account'}</h3>
        <label className="ops-field">Username <input required disabled={editing} autoComplete="off" minLength={3} maxLength={64} pattern="[a-zA-Z0-9._-]+" value={form.username} onChange={event => setForm({ ...form, username: event.target.value })} /></label>
        <label className="ops-field">Role <select value={form.role} onChange={event => setForm({ ...form, role: event.target.value })}><option value="administrator">administrator</option>{form.role !== 'administrator' && <option value={form.role} disabled>{form.role} (sign-in disabled)</option>}</select></label>
        <label className="check-field"><input type="checkbox" checked={form.active} onChange={event => setForm({ ...form, active: event.target.checked })} /> Account enabled</label>
        <label className="ops-field">{editing ? 'Replacement password (optional)' : 'Initial password'}<input required={!editing} type="password" autoComplete="new-password" minLength={12} maxLength={128} value={form.password} onChange={event => setForm({ ...form, password: event.target.value })} /></label>
        <p className="field-help">Passwords require 12–128 characters. Leave the replacement blank to keep the existing password. Saving an existing account signs out all its sessions.</p>
        <div className="button-row"><button className="tb-btn" disabled={busy || loading}>{busy ? 'Working…' : editing ? 'Save account changes' : 'Create staff account'}</button>{editing && <button className="tb-btn ghost" type="button" disabled={busy} onClick={() => { setEditing(false); setForm(emptyForm); setSavedForm(JSON.stringify(emptyForm)); }}>Cancel editing</button>}</div>
      </form>
    </section>
    <section className="card" style={{ marginTop: 18 }}><h2>Recovery</h2><p>This encrypted download contains staff accounts, settings, monitoring state and audit records. It excludes the SQL historical archive and must be stored securely with its key kept separately.</p><p>For complete database recovery, the server operator can use the PostgreSQL backup tool to export the private HEATSAFE schema, including archived readings and forecasts. Restore verification is required before relying on either backup.</p><button className="tb-btn" disabled={busy} onClick={backup}>Download encrypted backup</button></section>
    <section className="card">
      <h2>Audit journal</h2><p>Newest first, UTC. Export entries record requests, not proof that a download was saved or a print completed. Host administrators can alter local files; retain protected off-host copies.</p>
      <button className="tb-btn ghost" disabled={loading || busy} onClick={() => refresh().catch(error => setError(error.message))}>Refresh latest</button>
      <div className="table-region" role="region" aria-label="Audit journal" tabIndex={0}><table><thead><tr><th scope="col">Sequence / UTC</th><th scope="col">Actor</th><th scope="col">Action</th><th scope="col">Details</th></tr></thead><tbody>{events.map(event => <tr key={event.sequence}><td>{event.sequence}<br />{event.time}</td><td>{event.actor}</td><td>{event.action}</td><td><details><summary>View details</summary><pre className="audit-details">{JSON.stringify(event.details, null, 2)}</pre></details></td></tr>)}</tbody></table></div>
      {!loading && !error && !events.length && <p>No audit records have been returned.</p>}
      {!!events.length && more && <button className="tb-btn ghost" disabled={busy || loading} onClick={async () => {
        setBusy(true);
        try { const result = await operationsRequest(`audit?before=${events.at(-1).sequence}`); setEvents(previous => [...previous, ...result.events]); setMore(result.events.length === 100); }
        catch (error) { setError(error.message); }
        finally { setBusy(false); }
      }}>Load older events</button>}
    </section>
  </div>;
}
