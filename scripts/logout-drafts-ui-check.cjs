// All endpoints are fixtures. Never signs out a real session or changes live settings.
const { chromium } = require('../.tmp-ui-tools/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createInitialState } = require('../shared/initialState.cjs');
const { createInitialConfig } = require('../shared/initialConfig');
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5179';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 950 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    const state = createInitialState();
    let config = createInitialConfig();
    let authenticated = true, failConfig = false, failLogout = false, holdConfig = false, releaseSave;
    const writes = [], completed = [], errors = [];
    await context.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== new URL(base).origin) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const post = req.method() === 'POST';
      const payload = post ? req.postDataJSON() : null;
      if (post) writes.push({ path: url.pathname, payload });
      let body = {}, status = 200;
      if (url.pathname === '/api/me') body = { authenticated, username: 'draft-fixture', role: 'administrator' };
      else if (url.pathname === '/api/state') {
        if (post) state.settings = { ...state.settings, ...payload.settings };
        body = state;
      } else if (url.pathname === '/api/settings') {
        if (post && holdConfig) {
          holdConfig = false;
          await new Promise(resolve => { releaseSave = resolve; });
        }
        if (post && failConfig) { status = 503; body = { error: 'Unable to save test settings. You are still signed in.' }; }
        else { if (post) config = { ...config, ...payload }; body = post ? { ok: true, config } : config; }
      } else if (url.pathname === '/api/logout' && post) {
        if (failLogout) { status = 503; body = { error: 'Logout unavailable' }; }
        else { authenticated = false; body = { ok: true }; }
      } else if (url.pathname === '/api/users') body = { users: [] };
      else if (url.pathname === '/api/audit') body = { events: [] };
      else if (url.pathname === '/api/incidents') body = { incidents: [{ id: 'draft-incident', nodeId: 'TEST', nodeName: 'Fixture site', status: 'open', level: 'danger', openedAt: new Date().toISOString() }] };
      else if (post) throw new Error(`Unexpected write: ${url.pathname}`);
      if (post) completed.push(url.pathname);
      return route.fulfill({ status, json: body });
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    const dialog = page.getByRole('dialog');
    const logout = page.getByRole('button', { name: 'Log out', exact: true });
    const danger = page.getByRole('spinbutton', { name: 'Danger threshold in degrees Celsius', exact: true });
    const notification = page.getByRole('switch', { name: 'Danger email alerts', exact: true });
    async function openSettings() {
      authenticated = true;
      await page.goto(`${base}/admin/settings`);
      await page.getByRole('heading', { name: 'Settings', exact: true }).waitFor();
      await page.waitForFunction(() => !document.querySelector('.settings-fields')?.disabled);
      await notification.waitFor();
      await page.waitForFunction(() => [...document.querySelectorAll('button')].some(button => button.textContent === 'Save notification settings' && !button.closest('fieldset')?.disabled));
    }
    async function openLogout() { await page.locator('#navbar-actions-toggle').click(); await logout.click(); await dialog.waitFor(); }
    async function cancel() { await dialog.getByRole('button', { name: 'Cancel', exact: true }).click(); await dialog.waitFor({ state: 'hidden' }); }
    await openSettings();
    await openLogout();
    assert.equal(await dialog.locator('.confirmation-notice').count(), 0);
    assert.equal(await dialog.getByRole('button', { name: 'Save and log out', exact: true }).count(), 0);
    await cancel();
    assert.equal(writes.length, 0);
    // Reverting a field or switch is clean, even after it was edited.
    await danger.fill('43'); await danger.fill('42');
    await notification.click(); await notification.click();
    await openLogout();
    assert.equal(await dialog.getByRole('heading', { name: 'Log out?', exact: true }).count(), 1);
    assert.equal(await dialog.locator('.confirmation-notice').count(), 0);
    await cancel();
    // Validate every draft before any setting is saved or session revoked.
    await danger.fill('90'); await notification.click();
    await openLogout();
    await dialog.getByRole('button', { name: 'Save and log out', exact: true }).click();
    await dialog.getByRole('alert').filter({ hasText: 'Danger threshold must be between' }).waitFor();
    assert.equal(writes.length, 0);
    assert.equal(authenticated, true);
    await cancel();
    await danger.fill('43');
    await page.getByLabel('New notification recipient email', { exact: true }).fill('logout-fixture@example.invalid');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await openLogout();
    assert.match(await dialog.innerText(), /Monitoring settings.*Notification settings.*Email recipients/);
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).focus();
    await page.keyboard.press('Shift+Tab');
    assert.equal(await dialog.getByRole('button', { name: 'Save and log out', exact: true }).evaluate(el => el === document.activeElement), true);
    await page.keyboard.press('Escape');
    assert.equal(writes.length, 0);
    assert.equal(await danger.inputValue(), '43');
    assert.equal(await notification.getAttribute('aria-checked'), 'false');
    // A partial save failure never logs out; retry saves only the remaining edits.
    failConfig = true;
    await openLogout();
    await dialog.getByRole('button', { name: 'Save and log out', exact: true }).click();
    await dialog.getByRole('alert').filter({ hasText: 'Unable to save test settings' }).waitFor();
    assert.deepEqual(writes.map(write => write.path), ['/api/state', '/api/settings']);
    assert.equal(authenticated, true);
    assert.equal(state.settings.dangerThreshold, 43);
    assert.equal(config.notifications.dangerAlerts, true);
    fs.mkdirSync('.tmp-ui-results', { recursive: true });
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      assert.ok(await dialog.evaluate(el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && el.scrollWidth <= el.clientWidth; }));
      await page.screenshot({ path: `.tmp-ui-results/logout-save-error-${width}.png` });
    }
    failConfig = false; holdConfig = true;
    await dialog.getByRole('button', { name: 'Save and log out', exact: true }).evaluate(el => { el.click(); el.click(); });
    await page.waitForFunction(() => document.querySelector('dialog')?.getAttribute('aria-busy') === 'true');
    await page.keyboard.press('Escape');
    assert.equal(await dialog.isVisible(), true, 'in-progress saving cannot be dismissed');
    assert.equal(writes.filter(write => write.path === '/api/logout').length, 0);
    assert.equal(writes.filter(write => write.path === '/api/settings').length, 2);
    releaseSave();
    await page.getByRole('heading', { name: 'Administrator sign in', exact: true }).waitFor();
    assert.deepEqual(writes.map(write => write.path), ['/api/state', '/api/settings', '/api/settings', '/api/logout']);
    assert.equal(completed.at(-1), '/api/logout');
    assert.equal(config.notifications.dangerAlerts, false);
    assert.deepEqual(config.recipients.extra, [{ email: 'logout-fixture@example.invalid', enabled: true }]);
    await page.getByRole('status').filter({ hasText: 'Changes saved. Signed out' }).waitFor();
    // Saved data survives sign-out; sensitive/incomplete forms require review.
    await openSettings();
    assert.equal(await danger.inputValue(), '43');
    assert.equal(await notification.getAttribute('aria-checked'), 'false');
    const password = page.getByLabel('Current password', { exact: true });
    await password.fill('fixture-never-submitted');
    const beforeReview = writes.length;
    await openLogout();
    assert.equal(await dialog.getByRole('button', { name: 'Save and log out', exact: true }).count(), 0);
    assert.doesNotMatch(await dialog.innerText(), /fixture-never-submitted/);
    await dialog.getByRole('button', { name: 'Review changes', exact: true }).click();
    assert.equal(await password.inputValue(), 'fixture-never-submitted');
    assert.equal(writes.length, beforeReview);
    await password.fill('');
    await page.getByLabel('New notification recipient email', { exact: true }).fill('unfinished@example.invalid');
    await openLogout();
    await dialog.getByRole('button', { name: 'Review changes', exact: true }).click();
    assert.equal(await page.getByLabel('New notification recipient email', { exact: true }).inputValue(), 'unfinished@example.invalid');
    await page.getByLabel('New notification recipient email', { exact: true }).fill('');
    // Logout failure after a successful save keeps the session and clean drafts.
    await notification.click(); failLogout = true;
    await openLogout();
    await dialog.getByRole('button', { name: 'Save and log out', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Logout unavailable' }).waitFor();
    assert.equal(authenticated, true);
    assert.equal(config.notifications.dangerAlerts, true);
    await openLogout();
    assert.equal(await dialog.locator('.confirmation-notice').count(), 0);
    await cancel(); failLogout = false;
    // Explicit discard never submits account edits or incident workflow actions.
    await page.goto(`${base}/admin/administration`);
    await page.getByLabel('Username', { exact: true }).fill('unsaved-staff');
    await openLogout();
    assert.match(await dialog.innerText(), /Staff account form/);
    await dialog.getByRole('button', { name: 'Review changes', exact: true }).click();
    assert.equal(await page.getByLabel('Username', { exact: true }).inputValue(), 'unsaved-staff');
    const beforeDiscard = writes.length;
    await openLogout();
    await dialog.getByRole('button', { name: 'Log out without saving', exact: true }).click();
    await page.getByRole('heading', { name: 'Administrator sign in', exact: true }).waitFor();
    assert.deepEqual(writes.slice(beforeDiscard).map(write => write.path), ['/api/logout']);
    authenticated = true;
    await page.goto(`${base}/admin/alerts`);
    await page.getByLabel('Action / contact outcome', { exact: true }).fill('Unsaved fixture incident note');
    await openLogout();
    assert.match(await dialog.innerText(), /Incident action notes/);
    await cancel();
    await page.screenshot({ path: '.tmp-ui-results/logout-incident-cancel.png' });
    assert.equal(await page.getByRole('heading', { name: 'Alert center', exact: true }).isVisible(), true, `Cancel must stay on Alerts: ${page.url()}`);
    assert.equal(await page.locator('#note-draft-incident').inputValue(), 'Unsaved fixture incident note');
    assert.equal(writes.some(write => write.path === '/api/users' || write.path === '/api/incidents' || write.path === '/api/account/password'), false);
    assert.deepEqual(errors, []);
    await context.close();
    console.log('PASS: clean/reverted drafts, cancel/Escape/focus, validation before writes, conditional warnings, settings saved before logout, partial failure/retry, duplicate prevention, pending-save lock, persisted data, success notification, password/account/incident review, explicit discard, logout failure and responsive dialogs. All APIs mocked.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
