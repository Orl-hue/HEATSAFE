// Every API is intercepted. No real account changes, logout, email or writes.
const { chromium } = require('../.tmp-ui-tools/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createInitialState } = require('../shared/initialState.cjs');
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:3000';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const state = createInitialState();
    let config = { notifications: { dangerAlerts: true, extremeAlerts: true, deviceLowBatteryAlerts: false, deviceOfflineAlerts: false }, recipients: { extra: [{ email: 'fixture@example.invalid', enabled: true }] } };
    const users = [{ username: 'fixture-admin', role: 'administrator', active: true }, { username: 'fixture-staff', role: 'viewer', active: true }];
    const at = new Date().toISOString();
    const incidents = [{ id: 'fixture-incident', nodeId: 'UI-ONLY', nodeName: 'Fixture incident only', level: 'danger', status: 'acknowledged', openedAt: at, acknowledgeBy: at, acknowledgedAt: at, clearedAt: at }];
    const writes = [];
    const errors = [];
    let failLogout = true;
    let failSettings = false;
    let authenticated = true;
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(base).origin) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const write = route.request().method() !== 'GET';
      const payload = write ? route.request().postDataJSON() : null;
      if (write) writes.push({ path: url.pathname, payload });
      let body = { ok: true };
      let status = 200;
      if (url.pathname === '/api/me') body = { authenticated, username: 'fixture-admin', role: 'administrator' };
      if (url.pathname === '/api/state') {
        if (write) state.settings = payload.settings;
        body = state;
      }
      if (url.pathname === '/api/settings') {
        if (write && failSettings) { status = 503; body = { error: 'Mocked settings failure' }; }
        else { if (write) config = { ...config, ...payload }; body = write ? { ok: true, config } : config; }
      }
      if (url.pathname === '/api/users') body = { users };
      if (url.pathname === '/api/audit') body = { events: [] };
      if (url.pathname === '/api/incidents') {
        if (write) incidents[0].status = payload.action;
        body = { incidents };
      }
      if (url.pathname === '/api/test-email') body = { ok: true, recipients: ['fixture@example.invalid'] };
      if (url.pathname === '/api/logout' && write) {
        if (failLogout) { status = 503; body = { error: 'Mocked logout failure' }; }
        else authenticated = false;
      }
      return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${base}/admin`);
    const nav = page.getByRole('navigation', { name: 'Primary navigation' });
    await nav.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.locator('#danger-threshold').waitFor();
    await page.getByRole('switch', { name: 'Danger email alerts', exact: true }).waitFor();
    const dialog = page.getByRole('dialog');
    async function cancelAction(button, title, escape = false) {
      const before = writes.length;
      await button.click();
      await page.getByRole('dialog', { name: title, exact: true }).waitFor();
      assert.equal(writes.length, before, 'opening a dialog cannot send a request');
      assert.equal(await dialog.getByRole('button', { name: 'Cancel', exact: true }).evaluate(el => el === document.activeElement), true);
      if (escape) await page.keyboard.press('Escape');
      else await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      assert.equal(writes.length, before, 'cancelling cannot send a request');
      assert.equal(await button.evaluate(el => el === document.activeElement), true, 'focus returns to the trigger');
    }
    async function approveAction(button, title, label, endpoint) {
      const before = writes.length;
      await button.click();
      await page.getByRole('dialog', { name: title, exact: true }).waitFor();
      assert.equal(writes.length, before);
      const response = page.waitForResponse(response => new URL(response.url()).pathname === endpoint && response.request().method() === 'POST');
      await dialog.getByRole('button', { name: label, exact: true }).evaluate(el => { el.click(); el.click(); });
      await response;
      await dialog.waitFor({ state: 'hidden' });
      assert.equal(writes.length, before + 1, 'one approval creates exactly one request');
      assert.equal(writes.at(-1).path, endpoint);
    }
    const saveThresholds = page.getByRole('button', { name: 'Save changes', exact: true });
    await page.locator('#sampling-interval').fill('3600');
    await cancelAction(saveThresholds, 'Save monitoring settings?', true);
    assert.equal(await page.locator('#sampling-interval').inputValue(), '3600');
    assert.equal(state.settings.samplingInterval, 30);
    // Focus trap and safe Enter default, plus narrow light-mode layouts.
    await saveThresholds.click();
    for (const theme of ['light']) {
      await page.evaluate(theme => document.documentElement.setAttribute('data-theme', theme), theme);
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 950 });
        assert.ok(await dialog.evaluate(el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; }));
      }
    }
    await dialog.getByRole('button', { name: 'Cancel' }).focus();
    await page.keyboard.press('Shift+Tab');
    assert.equal(await dialog.getByRole('button', { name: 'Save changes', exact: true }).evaluate(el => el === document.activeElement), true);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(writes.length, 0);
    await approveAction(saveThresholds, 'Save monitoring settings?', 'Save changes', '/api/state');
    assert.equal(state.settings.samplingInterval, 3600);
    const saveNotifications = page.getByRole('button', { name: 'Save notification settings', exact: true });
    await cancelAction(saveNotifications, 'Save notification settings?');
    await approveAction(saveNotifications, 'Save notification settings?', 'Save notification settings', '/api/settings');
    const remove = page.getByRole('button', { name: 'Remove fixture@example.invalid', exact: true });
    await cancelAction(remove, 'Remove email recipient?');
    const beforeRemoval = writes.length;
    await remove.click();
    await dialog.getByRole('button', { name: 'Remove recipient', exact: true }).click();
    assert.equal(await remove.count(), 0);
    assert.equal(writes.length, beforeRemoval, 'removal remains draft-only until Save recipients');
    assert.equal(config.recipients.extra.length, 1);
    const saveRecipients = page.getByRole('button', { name: 'Save recipients', exact: true });
    await cancelAction(saveRecipients, 'Save email recipients?');
    await approveAction(saveRecipients, 'Save email recipients?', 'Save recipients', '/api/settings');
    assert.deepEqual(config.recipients.extra, []);
    failSettings = true;
    await approveAction(saveRecipients, 'Save email recipients?', 'Save recipients', '/api/settings');
    await page.getByRole('status').filter({ hasText: 'Mocked settings failure' }).waitFor();
    assert.equal(await saveRecipients.isEnabled(), true);
    failSettings = false;
    const testEmail = page.getByRole('button', { name: 'Send test email', exact: true });
    await cancelAction(testEmail, 'Send a test email?');
    await approveAction(testEmail, 'Send a test email?', 'Send test email', '/api/test-email');
    await page.locator('#current-password').fill('fixture-current-only');
    await page.locator('#new-password').fill('fixture-new-password');
    await page.locator('#confirm-password').fill('fixture-new-password');
    const password = page.getByRole('button', { name: 'Update password', exact: true });
    await cancelAction(password, 'Change your password?');
    await password.click();
    assert.doesNotMatch(await dialog.textContent(), /fixture-current-only|fixture-new-password/);
    await page.keyboard.press('Escape');
    await approveAction(password, 'Change your password?', 'Update password', '/api/account/password');
    await page.getByRole('heading', { name: 'Administrator sign in', exact: true }).waitFor();
    await page.goto(`${base}/admin/administration`);
    await page.getByRole('heading', { name: 'Administration', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Edit fixture-staff', exact: true }).click();
    await page.getByLabel('Account enabled', { exact: true }).uncheck();
    const saveAccount = page.getByRole('button', { name: 'Save account changes', exact: true });
    await cancelAction(saveAccount, 'Save staff access changes?');
    await approveAction(saveAccount, 'Save staff access changes?', 'Save account changes', '/api/users');
    assert.equal(writes.at(-1).payload.active, false);
    await page.getByLabel('Username', { exact: true }).fill('new-fixture');
    await page.getByLabel('Initial password', { exact: true }).fill('fixture-new-staff-password');
    const createAccount = page.getByRole('button', { name: 'Create staff account', exact: true });
    await cancelAction(createAccount, 'Create staff account?');
    await approveAction(createAccount, 'Create staff account?', 'Create staff account', '/api/users');
    await cancelAction(page.getByRole('button', { name: 'Download encrypted backup', exact: true }), 'Download encrypted backup?');
    const downloaded = page.waitForEvent('download');
    await approveAction(page.getByRole('button', { name: 'Download encrypted backup', exact: true }), 'Download encrypted backup?', 'Download backup', '/api/backup');
    assert.match((await downloaded).suggestedFilename(), /\.backup\.json$/);
    await page.getByRole('navigation', { name: 'Mobile quick navigation' }).getByRole('button', { name: 'Alerts', exact: true }).click();
    await page.getByLabel('Action / contact outcome', { exact: true }).fill('Mocked review only; no real incident or contact.');
    const resolve = page.getByRole('button', { name: 'Resolve incident', exact: true });
    await cancelAction(resolve, 'Resolve incident?');
    assert.equal(incidents[0].status, 'acknowledged');
    await approveAction(resolve, 'Resolve incident?', 'Resolve incident', '/api/incidents');
    assert.equal(incidents[0].status, 'resolved');
    const logoutItem = page.getByRole('button', { name: 'Log out', exact: true });
    const actionsToggle = page.locator('#navbar-actions-toggle');
    const logout = {
      click: async () => {
        if (!await logoutItem.isVisible()) await actionsToggle.click();
        await logoutItem.click();
      },
      isEnabled: async () => {
        if (!await logoutItem.isVisible()) await actionsToggle.click();
        return logoutItem.isEnabled();
      },
      evaluate: async fn => {
        return actionsToggle.evaluate(fn);
      }
    };
    await cancelAction(logout, 'Log out?', true);
    await logout.click();
    await dialog.waitFor();
    assert.equal(await dialog.locator('.confirmation-symbol').count(), 1);
    assert.equal(await dialog.locator('.confirmation-notice').count(), 0, 'clean logout must not warn about nonexistent drafts');
    assert.equal(await dialog.getByRole('button', { name: 'Cancel', exact: true }).evaluate(el => el === document.activeElement), true);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await dialog.evaluate(el => getComputedStyle(el).animationName), 'none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    fs.mkdirSync('.tmp-ui-results', { recursive: true });
    for (const theme of ['light']) {
      await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 950 });
        assert.ok(await dialog.evaluate(el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && el.scrollWidth <= el.clientWidth; }));
        await page.screenshot({ path: `.tmp-ui-results/logout-confirmation-${theme}-${width}.png` });
      }
    }
    await page.keyboard.press('Escape');
    await approveAction(logout, 'Log out?', 'Log out', '/api/logout');
    await page.getByRole('status').filter({ hasText: 'Mocked logout failure' }).waitFor();
    assert.equal(await logout.isEnabled(), true, 'failed logout keeps session UI and permits retry');
    failLogout = false;
    await approveAction(logout, 'Log out?', 'Log out', '/api/logout');
    await page.getByRole('heading', { name: 'Administrator sign in', exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log('Confirmation checks passed: cancel/Escape/Enter, focus trap/restore, three light-mode viewport sizes, settings/removal/accounts/password/test-email/backup/logout, duplicate approval and server errors. All APIs mocked.');
    await context.close();
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
