import React, { useEffect, useState } from 'react';
import { Icon } from '../lib/icons.jsx';
import { useToast } from '../hooks/useToast.jsx';
import { useHeatsafe } from '../hooks/useHeatsafeState.jsx';
import { useAuth } from '../hooks/useAuth.jsx';
import { useConfirm } from '../hooks/useConfirm.jsx';
import { fetchSettings, saveSettings, sendTestEmail, changePassword, AuthError } from '../lib/api.js';
import { MobileInstallPanel } from '../components/MobileFeatures.jsx';
import { useUnsavedChanges } from '../hooks/useNavigationGuard.jsx';
import { samplingStatus, formatPht } from '../lib/operationsUi.mjs';
import { DEFAULT_SAMPLING_INTERVAL_SECONDS } from '../../shared/initialState.mjs';

function monitoringDraft(dangerTh, extremeTh, predInterval, sampInterval) {
  const fields = [[dangerTh, 20, 70, 'Danger threshold'], [extremeTh, 20, 80, 'Extreme threshold'],
    [predInterval, 1, 240, 'Forecast horizon'], [sampInterval, 5, 3600, 'Sampling interval']];
  for (const [value, min, max, label] of fields) {
    if (String(value).trim() === '' || !Number.isFinite(Number(value)) || Number(value) < min || Number(value) > max)
      throw new Error(`${label} must be between ${min} and ${max}`);
  }
  if (!Number.isInteger(Number(sampInterval))) throw new Error('Sampling interval must be a whole number of seconds');
  if (Number(extremeTh) <= Number(dangerTh)) throw new Error('Extreme threshold must be higher than danger threshold');
  return { dangerThreshold: Number(dangerTh), extremeThreshold: Number(extremeTh), predictionInterval: Number(predInterval), samplingInterval: Number(sampInterval) };
}

function Switch({ on, onToggle, disabled = false, label = 'Toggle setting' }) {
  return (
    <button type="button" disabled={disabled} aria-label={label}
      className={`switch${on ? ' on' : ''}`}
      onClick={disabled ? undefined : onToggle}
      role="switch"
      aria-checked={on}
      aria-disabled={disabled}
      style={disabled ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
    >
      <span className="knob" />
    </button>
  );
}

export default function Settings() {
  const showToast = useToast();
  const confirm = useConfirm();
  const { settings, settingsStatus, refresh, saveThresholds, nodes, maintenance } = useHeatsafe();
  const { username, role, expireSession } = useAuth();
  const reportError = (error, fallback) => {
    if (error instanceof AuthError) expireSession();
    else showToast(error.message || fallback);
  };

  // Account / password change
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  // Thresholds — now backed by real state (state.settings via /api/state),
  // instead of local-only values that "Save changes" just toasted.
  const [dangerTh, setDangerTh] = useState(settings.dangerThreshold ?? 42);
  const [extremeTh, setExtremeTh] = useState(settings.extremeThreshold ?? 52);
  const [predInterval, setPredInterval] = useState(settings.predictionInterval ?? 30);
  const [sampInterval, setSampInterval] = useState(settings.samplingInterval ?? DEFAULT_SAMPLING_INTERVAL_SECONDS);
  const [savingThresholds, setSavingThresholds] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);

  // Wait for a complete server response. Clean drafts follow polling updates;
  // user edits are preserved until explicitly saved or the page is left.
  const [thresholdsHydrated, setThresholdsHydrated] = useState(false);
  const [thresholdsEdited, setThresholdsDirty] = useState(false);
  const [savedThresholds, setSavedThresholds] = useState(null);
  const thresholdsDirty = thresholdsEdited && savedThresholds !== JSON.stringify([dangerTh, extremeTh, predInterval, sampInterval].map(Number));
  useEffect(() => {
    if (settingsStatus !== 'ready' || thresholdsDirty) return;
    if (settings) {
      setDangerTh(settings.dangerThreshold);
      setExtremeTh(settings.extremeThreshold);
      setPredInterval(settings.predictionInterval);
      setSampInterval(settings.samplingInterval);
      setSavedThresholds(JSON.stringify([settings.dangerThreshold, settings.extremeThreshold, settings.predictionInterval, settings.samplingInterval].map(Number)));
      setThresholdsHydrated(true);
    }
  }, [settings, settingsStatus, thresholdsDirty]);

  // Notifications
  const [notifDanger, setNotifDanger] = useState(false);
  const [notifExtreme, setNotifExtreme] = useState(false);
  const [notifLowBattery, setNotifLowBattery] = useState(false);
  const [notifOffline, setNotifOffline] = useState(false);

  // Email recipients — a single free-form list the admin fully controls
  // (add / toggle / delete). No fixed or role-based recipients.
  const [extraEmail, setExtraEmail] = useState('');
  const [extraRecipients, setExtraRecipients] = useState([]);
  const [recipientsHydrated, setRecipientsHydrated] = useState(false);
  const [configStatus, setConfigStatus] = useState('loading');
  const [configAttempt, setConfigAttempt] = useState(0);
  const [configError, setConfigError] = useState('');
  const [savedNotifications, setSavedNotifications] = useState(null);
  const [savedRecipients, setSavedRecipients] = useState(null);
  const notificationDraft = [notifDanger, notifExtreme, notifLowBattery, notifOffline];
  const notificationsDirty = savedNotifications !== null && JSON.stringify(notificationDraft) !== savedNotifications;
  const recipientsDirty = savedRecipients !== null && JSON.stringify(extraRecipients) !== savedRecipients;
  const passwordDirty = Boolean(currentPassword || newPassword || confirmPassword);
  const draftBusy = savingThresholds || savingConfig || changingPassword;
  const reviewReason = draftBusy ? 'A save is still in progress. Wait for it to finish before logging out.'
    : passwordDirty ? 'Finish or clear the password change in Settings before logging out.'
    : extraEmail ? 'Add or clear the entered recipient email in Settings before saving and logging out.' : null;
  useUnsavedChanges(thresholdsDirty || notificationsDirty || recipientsDirty || Boolean(extraEmail) || passwordDirty || draftBusy, {
    label: [thresholdsDirty && 'Monitoring settings', notificationsDirty && 'Notification settings',
      (recipientsDirty || extraEmail) && 'Email recipients', passwordDirty && 'Password form', draftBusy && 'Save in progress'].filter(Boolean).join(', '),
    reviewReason,
    busy: draftBusy,
    save: savePendingSettings
  });

  async function savePendingSettings() {
    if (reviewReason) throw new Error(reviewReason);
    if (thresholdsDirty && (!thresholdsHydrated || settingsStatus !== 'ready')) throw new Error('Refresh the monitoring settings before saving. You are still signed in.');
    if ((notificationsDirty || recipientsDirty) && (configStatus !== 'ready' || !recipientsHydrated)) throw new Error('Refresh the email settings before saving. You are still signed in.');
    // Validate the complete draft before writing any group of settings.
    const thresholds = thresholdsDirty ? monitoringDraft(dangerTh, extremeTh, predInterval, sampInterval) : null;
    const config = {};
    if (notificationsDirty) config.notifications = { dangerAlerts: notifDanger, extremeAlerts: notifExtreme, predictionAlerts: false,
      deviceLowBatteryAlerts: notifLowBattery, deviceOfflineAlerts: notifOffline };
    const extras = extraRecipients.map(r => ({ email: r.email.trim().toLowerCase(), enabled: r.enabled }));
    if (recipientsDirty) config.recipients = { admin: false, facilities: false, nurse: false, extra: extras };
    setSavingThresholds(Boolean(thresholds));
    setSavingConfig(Object.keys(config).length > 0);
    try {
      if (thresholds) {
        await saveThresholds(thresholds);
        setSavedThresholds(JSON.stringify([thresholds.dangerThreshold, thresholds.extremeThreshold, thresholds.predictionInterval, thresholds.samplingInterval]));
        setThresholdsDirty(false);
      }
      if (Object.keys(config).length) {
        await saveSettings(config);
        if (notificationsDirty) setSavedNotifications(JSON.stringify(notificationDraft));
        if (recipientsDirty) { setExtraRecipients(extras); setSavedRecipients(JSON.stringify(extras)); }
      }
    } catch (error) {
      if (error instanceof AuthError) expireSession();
      throw error;
    } finally {
      setSavingThresholds(false);
      setSavingConfig(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (role !== 'administrator') return;
      setConfigStatus('loading');
      setConfigError('');
      try {
        const data = await fetchSettings();
        if (cancelled) return;
        if (!data.notifications || !data.recipients || !Array.isArray(data.recipients.extra) ||
          ['dangerAlerts', 'extremeAlerts', 'deviceLowBatteryAlerts', 'deviceOfflineAlerts'].some(key => typeof data.notifications[key] !== 'boolean')) throw new Error('Incomplete settings response');
        if (data.notifications) {
          const n = data.notifications;
          setNotifDanger(Boolean(n.dangerAlerts));
          setNotifExtreme(Boolean(n.extremeAlerts));
          setNotifLowBattery(Boolean(n.deviceLowBatteryAlerts));
          setNotifOffline(Boolean(n.deviceOfflineAlerts));
          setSavedNotifications(JSON.stringify([n.dangerAlerts, n.extremeAlerts, n.deviceLowBatteryAlerts, n.deviceOfflineAlerts]));
        }
        if (data.recipients) {
          const r = data.recipients;
          if (Array.isArray(r.extra)) {
            // Normalize both formats: plain strings (older saved config,
            // always treated as enabled) and the current { email, enabled }
            // shape.
            const normalized = r.extra
              .map((entry) => {
                if (typeof entry === 'string') {
                  return entry ? { email: entry, enabled: true } : null;
                }
                if (entry && typeof entry === 'object' && entry.email) {
                  return { email: entry.email, enabled: entry.enabled !== false };
                }
                return null;
              })
              .filter(Boolean);
            setExtraRecipients(normalized);
            setSavedRecipients(JSON.stringify(normalized));
          }
          setRecipientsHydrated(true);
        }
        setConfigStatus('ready');
      } catch (err) {
        if (cancelled) return;
        if (err instanceof AuthError) { expireSession(); return; }
        setConfigStatus('error');
        setConfigError(err.message);
        console.warn('Unable to load settings:', err);
      }
    })();
    return () => { cancelled = true; };
  }, [role, configAttempt, expireSession]);

  async function handleSaveThresholds() {
    if (!thresholdsHydrated || settingsStatus !== 'ready' || savingThresholds) return;
    let draft;
    try { draft = monitoringDraft(dangerTh, extremeTh, predInterval, sampInterval); }
    catch (error) { showToast(error.message); return; }
    const { dangerThreshold: danger, extremeThreshold: extreme } = draft;

    if (!await confirm({ title: 'Save monitoring settings?', message: `Danger alarm: ${danger} °C heat index\nExtreme alarm: ${extreme} °C heat index\nForecast horizon: ${predInterval} minutes\nSampling interval: ${sampInterval} seconds\n\nThe LED turns on at the danger threshold; the buzzer sounds intermittently at the extreme threshold. Devices receive new commands on their next successful report.`, confirmLabel: 'Save changes' })) return;
    setSavingThresholds(true);
    try {
      await saveThresholds(draft);
      setSavedThresholds(JSON.stringify([draft.dangerThreshold, draft.extremeThreshold, draft.predictionInterval, draft.samplingInterval]));
      setThresholdsDirty(false);
      showToast('Monitoring settings saved. Devices update on their next successful report.');
    } catch (err) {
      console.warn(err);
      reportError(err, 'Unable to save monitoring settings');
    } finally {
      setSavingThresholds(false);
    }
  }

  async function handleSaveNotifications() {
    if (configStatus !== 'ready' || savingConfig) return;
    if (!await confirm({ title: 'Save notification settings?', message: `Danger emails: ${notifDanger ? 'On' : 'Off'}\nExtreme danger emails: ${notifExtreme ? 'On' : 'Off'}\nLow battery emails: ${notifLowBattery ? 'On' : 'Off'}\nOffline node emails: ${notifOffline ? 'On' : 'Off'}\n\nDisabled notification types will not send emails. Prediction emails remain disabled.`, confirmLabel: 'Save notification settings' })) return;
    setSavingConfig(true);
    try {
      await saveSettings({ notifications: { dangerAlerts: notifDanger, extremeAlerts: notifExtreme, predictionAlerts: false,
        deviceLowBatteryAlerts: notifLowBattery, deviceOfflineAlerts: notifOffline } });
      setSavedNotifications(JSON.stringify(notificationDraft));
      showToast('Notification settings saved successfully');
    } catch (err) {
      console.warn(err);
      reportError(err, 'Unable to save notification settings');
    } finally { setSavingConfig(false); }
  }

  async function handleSendTestEmail() {
    if (configStatus !== 'ready' || sendingTest || savingConfig) return;
    if (!await confirm({ title: 'Send a test email?', message: 'This sends a real test email to the currently saved, enabled recipients. Unsaved recipient edits are not used.', confirmLabel: 'Send test email' })) return;
    setSendingTest(true);
    try {
      const result = await sendTestEmail();
      if (result.ok) {
        showToast(`SMTP accepted ${result.recipients?.length || 0} recipient(s); delivery is unconfirmed`);
      } else {
        showToast(result.reason || 'Email not sent — check SMTP configuration');
      }
    } catch (err) {
      console.warn(err);
      reportError(err, 'Unable to send test email');
    } finally {
      setSendingTest(false);
    }
  }

  async function handleChangePassword() {
    if (changingPassword) return;
    if (newPassword.length < 12 || newPassword.length > 128) {
      showToast('New password must contain 12 to 128 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast('New password and confirmation do not match');
      return;
    }
    if (!await confirm({ title: 'Change your password?', message: 'Your password will be replaced and your existing sessions revoked. You will need to sign in again with the new password.', confirmLabel: 'Update password' })) return;
    setChangingPassword(true);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      expireSession('Password updated. Sign in again with your new password.');
    } catch (err) {
      reportError(err, 'Unable to update password');
    } finally {
      setChangingPassword(false);
    }
  }

  function addExtraRecipient() {
    if (configStatus !== 'ready') return;
    const email = extraEmail.trim().toLowerCase();
    if (!email) {
      showToast('Enter an email address to add');
      return;
    }
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showToast('Enter a valid email address');
      return;
    }
    if (extraRecipients.some((r) => r.email.toLowerCase() === email)) {
      showToast('That recipient is already added');
      return;
    }
    if (extraRecipients.length >= 50) { showToast('You can save at most 50 recipients'); return; }
    // New recipients start enabled, same default state a freshly-checked
    // fixed recipient would have.
    setExtraRecipients((prev) => [...prev, { email, enabled: true }]);
    setExtraEmail('');
  }

  function toggleExtraRecipient(email) {
    setExtraRecipients((prev) =>
      prev.map((r) => (r.email === email ? { ...r, enabled: !r.enabled } : r))
    );
  }

  async function removeExtraRecipient(email) {
    if (configStatus !== 'ready' || savingConfig) return;
    if (!await confirm({ title: 'Remove email recipient?', message: `Remove ${email} from this draft recipient list?\n\nThe saved recipient list will not change until you select Save recipients and confirm.`, confirmLabel: 'Remove recipient', danger: true })) return;
    setExtraRecipients((prev) => prev.filter((r) => r.email !== email));
  }

  async function handleSaveRecipients() {
    if (configStatus !== 'ready' || !recipientsHydrated || savingConfig) return;
    if (extraEmail.trim()) { showToast('Select Add for the entered email address before saving recipients'); return; }
    const extras = extraRecipients.map((r) => ({
      email: r.email.trim().toLowerCase(),
      enabled: r.enabled,
    }));
    if (!await confirm({ title: 'Save email recipients?', message: `Replace the saved recipient list with ${extras.length} recipient(s), ${extras.filter(r => r.enabled).length} enabled? Removed or disabled recipients will no longer receive alerts.\n\n${extras.map(r => `${r.email} (${r.enabled ? 'enabled' : 'disabled'})`).join('\n') || 'No recipients — alert emails will have no recipients.'}`, confirmLabel: 'Save recipients', danger: !extras.some(r => r.enabled) })) return;
    setSavingConfig(true);
    try {
      // Explicitly clear any legacy admin/facilities/nurse keys an older
      // save might have left in config.json — resolveRecipients() no
      // longer reads them, but zeroing them out here keeps config.json
      // itself honest about there being no fixed recipients anymore,
      // rather than leaving stale (possibly real) addresses sitting
      // inertly on disk.
      await saveSettings({ recipients: { admin: false, facilities: false, nurse: false, extra: extras } });
      setExtraRecipients(extras);
      setSavedRecipients(JSON.stringify(extras));
      showToast('Email recipients saved successfully');
    } catch (err) {
      console.warn(err);
      reportError(err, 'Unable to save email recipients');
    } finally { setSavingConfig(false); }
  }

  return (
    <div className="page active">
      <div className="page-head">
        <div><h1>Settings</h1><p>Configure thresholds, notifications, recipients, and account security</p></div>
      </div>
      <MobileInstallPanel />
      {role !== 'administrator' && <p>Only administrators may change system settings. Your account security controls are below.</p>}
      {role === 'administrator' && configStatus !== 'ready' && <div className="card" role={configStatus === 'error' ? 'alert' : 'status'}>
        {configStatus === 'error' ? `Unable to load email settings. ${configError} Controls are disabled to protect saved recipients and preferences.` : 'Loading saved email settings…'}
        {configStatus === 'error' && <button className="tb-btn ghost" onClick={() => setConfigAttempt(value => value + 1)}>Retry email settings</button>}
      </div>}
      <div className="grid grid-2" hidden={role !== 'administrator'} inert={role !== 'administrator'} style={role !== 'administrator' ? { display: 'none' } : undefined}>
        <div className="card settings-group">
          <h3>Thresholds</h3>
          {(!thresholdsHydrated || settingsStatus !== 'ready') && <p role="status">
            {settingsStatus === 'error' ? 'Unable to refresh saved thresholds. Displayed values may be outdated; saving is disabled.' : 'Loading saved thresholds…'}
            {settingsStatus === 'error' && <button className="tb-btn ghost" onClick={refresh}>Retry thresholds</button>}
          </p>}
          <fieldset className="settings-fields" hidden={!thresholdsHydrated} disabled={settingsStatus !== 'ready' || savingThresholds}>
          <div className="settings-card-body">
            <div className="field">
              <label htmlFor="danger-threshold">Danger alarm — heat index <span className="range-val">{dangerTh} °C</span></label>
              <p className="field-hint">Alarm thresholds use heat index. At the danger threshold the LED turns on; at the extreme threshold the buzzer also sounds intermittently. Commands update on each device's next successful report. PAGASA risk categories stay fixed.</p>
              <input id="danger-threshold" type="range" min="20" max="70" step="0.1" value={dangerTh} onChange={(e) => { setThresholdsDirty(true); setDangerTh(e.target.value); }} />
              <input aria-label="Danger threshold in degrees Celsius" type="number" min="20" max="70" step="any" value={dangerTh} onChange={(e) => { setThresholdsDirty(true); setDangerTh(e.target.value); }} />
            </div>
            <div className="field">
              <label htmlFor="extreme-threshold">Extreme alarm — heat index <span className="range-val">{extremeTh} °C</span></label>
              <input id="extreme-threshold" type="range" min="20" max="80" step="0.1" value={extremeTh} onChange={(e) => { setThresholdsDirty(true); setExtremeTh(e.target.value); }} />
              <input aria-label="Extreme threshold in degrees Celsius" type="number" min="20" max="80" step="any" value={extremeTh} onChange={(e) => { setThresholdsDirty(true); setExtremeTh(e.target.value); }} />
            </div>
            <div className="field">
              <label htmlFor="prediction-interval">Forecast horizon (minutes ahead)</label>
              <input id="prediction-interval" type="number" min="1" max="240" step="any" value={predInterval} onChange={(e) => { setThresholdsDirty(true); setPredInterval(e.target.value); }} />
              <p className="field-hint">How far ahead the forecast estimates conditions. Forecasts recalculate when readings arrive.</p>
            </div>
            <div className="field">
              <label htmlFor="sampling-interval">Sampling interval (seconds)</label>
              <input id="sampling-interval" type="number" min="5" max="3600" step="1" value={sampInterval} onChange={(e) => { setThresholdsDirty(true); setSampInterval(e.target.value); }} />
              <p className="stat-sub">Updated firmware receives this interval on its next successful report. Sensor nodes shows the last device-reported interval; offline and older devices cannot confirm this change.</p>
            </div>
          </div>
          <div className="settings-footer">
            {thresholdsDirty && <span role="status">Unsaved monitoring changes</span>}
            <button className="tb-btn" onClick={handleSaveThresholds} disabled={!thresholdsHydrated || settingsStatus !== 'ready' || savingThresholds}>
              <Icon name="check" />{savingThresholds ? 'Saving…' : 'Save changes'}
            </button>
          </div>
          </fieldset>
          <details className="device-setting-status">
            <summary>Saved settings and device confirmation</summary>
            <p>Saved danger: {settings.dangerThreshold} °C heat index; extreme: {settings.extremeThreshold} °C heat index. Forecast: {settings.predictionInterval} minutes ahead. Sampling: {settings.samplingInterval} seconds.</p>
            {!nodes.length && <p>No device has reported yet.</p>}
            {nodes.map(node => <p key={node.id}><strong>{node.name} ({node.id})</strong><br />{samplingStatus(node, settings.samplingInterval)}<br />Last report: {formatPht(node.lastSeen)}. {Number.isInteger(node.appliedSamplingIntervalSeconds) ? 'Sampling confirmation was reported at this time.' : 'Device has not confirmed a sampling interval.'}</p>)}
            <p>Alarm commands use the saved thresholds on each report. Sampling confirmation does not verify physical LED or buzzer operation.</p>
          </details>
        </div>

        <div className="card settings-group">
          <h3>Email recipients</h3>
          <fieldset className="settings-fields" hidden={!recipientsHydrated} disabled={configStatus !== 'ready' || savingConfig}>
          <div className="settings-card-body">
            <div className="recipient-add">
              <input
                aria-label="New notification recipient email"
                type="email"
                placeholder="name@institution.edu"
                value={extraEmail}
                onChange={(e) => setExtraEmail(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addExtraRecipient(); } }}
              />
              <button className="tb-btn" type="button" onClick={addExtraRecipient}><Icon name="plus" />Add</button>
            </div>
            {/* Every recipient is added by hand and fully controlled here
                — toggle on/off without deleting, or remove entirely. No
                fixed or role-based recipients. */}
            {extraRecipients.length === 0 && (
              <p style={{ fontSize: 12, color: 'var(--text-faint)', margin: '4px 0 12px' }}>
                No recipients yet — add an address above.
              </p>
            )}
            <div className="toggle-list">
              {extraRecipients.map((r) => (
                <div className="switch-row" key={r.email}>
                  <span>{r.email}</span>
                  <div className="recipient-row-actions">
                    <Switch label={`Enable recipient ${r.email}`} on={r.enabled} onToggle={() => toggleExtraRecipient(r.email)} />
                    <button
                      type="button"
                      className="recipient-remove-btn"
                      aria-label={`Remove ${r.email}`}
                      title={`Remove ${r.email}`}
                      onClick={() => removeExtraRecipient(r.email)}
                    >
                      <Icon name="x" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="settings-footer">
            {recipientsDirty && <span role="status">Unsaved recipient changes</span>}
            <button className="tb-btn" onClick={handleSaveRecipients}><Icon name="check" />Save recipients</button>
          </div>
          </fieldset>
        </div>

        <div className="card settings-group">
          <h3>Notifications</h3>
          <p role="status" className="stat-sub">{maintenance?.schedulerRecent ? 'Background scheduler recently checked in.' : 'Background scheduler is unconfirmed or overdue. Timely offline emails cannot be confirmed.'} Last scheduled check: {formatPht(maintenance?.schedulerLastSeenAt)}. Last maintenance check: {formatPht(maintenance?.lastCheckAt)}.</p>
          <fieldset className="settings-fields" hidden={!recipientsHydrated} disabled={configStatus !== 'ready' || savingConfig}>
          <div className="settings-card-body">
            <div className="toggle-list">
              <div className="switch-row"><span>Danger alerts</span><Switch label="Danger email alerts" on={notifDanger} onToggle={() => setNotifDanger(v => !v)} /></div>
              <div className="switch-row"><span>Extreme danger alerts</span><Switch label="Extreme danger email alerts" on={notifExtreme} onToggle={() => setNotifExtreme(v => !v)} /></div>
              <p className="stat-sub">Prediction emails are unavailable until forecast validation is complete.</p>
              <div className="switch-row"><span>Low battery maintenance emails</span><Switch label="Low battery maintenance emails" on={notifLowBattery} onToggle={() => setNotifLowBattery(v => !v)} /></div>
              <div className="switch-row"><span>Offline node maintenance emails</span><Switch label="Offline node maintenance emails" on={notifOffline} onToggle={() => setNotifOffline(v => !v)} /></div>
            </div>
            <p className="stat-sub">Maintenance emails are off by default. Battery warning: 20% or below, reset above 25%. Offline: no fresh contact for at least 3 minutes or 3 sampling intervals. One notice is queued per episode. Delivery depends on a running background scheduler and the email service; dashboard polling alone cannot guarantee timely offline notices.</p>
          </div>
          <div className="settings-footer">
            {notificationsDirty && <span role="status">Unsaved notification changes</span>}
            <button className="tb-btn" onClick={handleSaveNotifications}><Icon name="check" />Save notification settings</button>
            <button className="tb-btn ghost" onClick={handleSendTestEmail} disabled={sendingTest || configStatus !== 'ready'}>
              <Icon name="mail" />{sendingTest ? 'Sending…' : 'Send test email'}
            </button>
          </div>
          </fieldset>
        </div>
      </div>

      {/* Kept out of the 2-column grid on purpose — with 4 environmental
          settings cards already filling that grid evenly, a 5th card
          would strand itself alone in a half-empty row. Account security
          is also a distinct concern from thresholds/notifications, so
          giving it its own section (same pattern Dashboard uses for
          "Network status") reads more intentional than padding the grid. */}
      <div className="section-title"><Icon name="user" />Account security</div>
      <div className="card settings-group" style={{ maxWidth: 420 }}>
        <fieldset className="settings-fields" disabled={changingPassword}>
        <div className="settings-card-body">
          <div className="field">
            <label htmlFor="signed-in-user">Signed in as</label>
            <input id="signed-in-user" type="text" value={username || ''} disabled />
          </div>
          <div className="field">
            <label htmlFor="current-password">Current password</label>
            <input id="current-password" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="new-password">New password</label>
            <input id="new-password" type="password" autoComplete="new-password" maxLength={128} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="confirm-password">Confirm new password</label>
            <input id="confirm-password" type="password" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
          </div>
        </div>
        <div className="settings-footer">
          <button className="tb-btn" onClick={handleChangePassword} disabled={changingPassword || !currentPassword || !newPassword || !confirmPassword}>
            <Icon name="check" />{changingPassword ? 'Updating…' : 'Update password'}
          </button>
        </div>
        </fieldset>
      </div>
    </div>
  );
}
