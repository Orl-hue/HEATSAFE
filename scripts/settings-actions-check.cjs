// Browser regression: all API calls use isolated in-memory fixtures. No live writes or emails.
const { chromium } = require('../.tmp-ui-tools/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5178';
const { createInitialState } = require('../shared/initialState.cjs');
const { createInitialConfig } = require('../shared/initialConfig');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const context = await browser.newContext();
    let state = createInitialState();
    let config = createInitialConfig();
    config.notifications.dangerAlerts = false;
    config.notifications.extremeAlerts = false;
    let failSave = false, failEmail = false, wrongPassword = true;
    let holdNextPoll = false, pendingPoll = null;
    let settingsWrites = 0, testEmails = 0;
    const errors = [];
    await context.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== new URL(base).origin) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const respond = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      const post = req.method() === 'POST';
      const payload = post ? req.postDataJSON() : null;
      if (url.pathname === '/api/me') return respond({ authenticated: true, username: 'settings-test', role: 'administrator' });
      if (url.pathname === '/api/state') {
        if (post) {
          settingsWrites++;
          if (failSave) return respond({ error: 'Monitoring settings temporarily unavailable' }, 503);
          state.settings = { ...state.settings, ...payload.settings };
          return respond(state);
        }
        if (holdNextPoll) {
          holdNextPoll = false;
          const old = structuredClone(state);
          await new Promise(resolve => { pendingPoll = resolve; });
          return respond(old);
        }
        return respond(state);
      }
      if (url.pathname === '/api/settings') {
        if (post) {
          for (const key of Object.keys(payload)) config[key] = { ...config[key], ...payload[key] };
          return respond({ ok: true, config });
        }
        return respond(config);
      }
      if (url.pathname === '/api/test-email') {
        testEmails++;
        return failEmail ? respond({ reason: 'Email service unavailable' }, 503) : respond({ ok: false, reason: 'SMTP is not configured' });
      }
      if (url.pathname === '/api/account/password') return wrongPassword ? respond({ error: 'Current password is incorrect' }, 401) : respond({ ok: true });
      return respond({});
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    const openSettings = async () => {
      await page.goto(new URL('/admin', base).href);
      await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('button', { name: 'Settings', exact: true }).click();
      await page.getByRole('spinbutton', { name: 'Danger threshold in degrees Celsius', exact: true }).waitFor();
    };
    const danger = page.getByRole('spinbutton', { name: 'Danger threshold in degrees Celsius', exact: true });
    const extreme = page.getByRole('spinbutton', { name: 'Extreme threshold in degrees Celsius', exact: true });
    const save = page.getByRole('button', { name: 'Save changes', exact: true });
    const approve = async name => page.getByRole('dialog').getByRole('button', { name, exact: true }).click();
    const toast = async text => page.locator('.toast.show').getByText(text, { exact: true }).waitFor();
    await openSettings();

    await danger.fill('55');
    await extreme.fill('50');
    await save.click();
    await toast('Extreme threshold must be higher than danger threshold');
    assert.equal(settingsWrites, 0);
    await danger.fill('35.5');
    await extreme.fill('40.5');
    await page.locator('#sampling-interval').fill('60.5');
    await save.click();
    await toast('Sampling interval must be a whole number of seconds');
    await page.locator('#sampling-interval').fill('120');
    await page.locator('#prediction-interval').fill('45');
    await save.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(settingsWrites, 0);

    failSave = true;
    await save.click(); await approve('Save changes');
    await toast('Monitoring settings temporarily unavailable');
    assert.equal(await danger.inputValue(), '35.5', 'failed saves preserve the draft');
    assert.equal(state.settings.dangerThreshold, 42);
    failSave = false;

    // A GET started before saving must not revert the confirmed settings.
    holdNextPoll = true;
    const deadline = Date.now() + 12000;
    while (!pendingPoll && Date.now() < deadline) await page.waitForTimeout(100);
    assert.ok(pendingPoll, 'capture an in-flight poll');
    await save.click(); await approve('Save changes');
    await toast('Monitoring settings saved. Devices update on their next successful report.');
    const staleReturned = page.waitForResponse(res => new URL(res.url()).pathname === '/api/state' && res.request().method() === 'GET');
    pendingPoll();
    await staleReturned;
    await page.waitForTimeout(250);
    assert.equal(await danger.inputValue(), '35.5', 'stale poll cannot roll back a successful save');
    assert.equal(await extreme.inputValue(), '40.5');
    await openSettings();
    assert.equal(await danger.inputValue(), '35.5', 'saved values survive page reload');
    assert.equal(await page.locator('#sampling-interval').inputValue(), '120');
    assert.equal(await page.locator('#prediction-interval').inputValue(), '45');

    const email = page.getByRole('textbox', { name: 'New notification recipient email' });
    await email.fill('OPS@example.invalid');
    await page.getByRole('button', { name: 'Save recipients', exact: true }).click();
    await toast('Select Add for the entered email address before saving recipients');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('button', { name: 'Save recipients', exact: true }).click(); await approve('Save recipients');
    await toast('Email recipients saved successfully');
    assert.deepEqual(config.recipients.extra, [{ email: 'ops@example.invalid', enabled: true }]);
    await page.getByRole('switch', { name: 'Enable recipient ops@example.invalid' }).click();
    await page.getByRole('button', { name: 'Save recipients', exact: true }).click(); await approve('Save recipients');
    await toast('Email recipients saved successfully');
    assert.equal(config.recipients.extra[0].enabled, false);
    await page.getByRole('button', { name: 'Remove ops@example.invalid' }).click(); await approve('Remove recipient');
    assert.equal(config.recipients.extra.length, 1, 'removing changes only the draft until saved');
    await page.getByRole('button', { name: 'Save recipients', exact: true }).click(); await approve('Save recipients');
    await toast('Email recipients saved successfully');
    assert.deepEqual(config.recipients.extra, []);

    for (const label of ['Danger email alerts', 'Extreme danger email alerts', 'Low battery maintenance emails', 'Offline node maintenance emails']) {
      await page.getByRole('switch', { name: label, exact: true }).click();
    }
    await page.getByRole('button', { name: 'Save notification settings', exact: true }).click(); await approve('Save notification settings');
    await toast('Notification settings saved successfully');
    for (const flag of ['dangerAlerts', 'extremeAlerts', 'deviceLowBatteryAlerts', 'deviceOfflineAlerts']) assert.equal(config.notifications[flag], true);
    assert.equal(config.notifications.predictionAlerts, false);
    await page.getByRole('button', { name: 'Send test email', exact: true }).click(); await approve('Send test email');
    await toast('SMTP is not configured');
    failEmail = true;
    await page.getByRole('button', { name: 'Send test email', exact: true }).click(); await approve('Send test email');
    await toast('Email service unavailable');
    assert.equal(testEmails, 2, 'email calls were mocked, never sent');

    await page.locator('#current-password').fill('wrong-old-password');
    await page.locator('#new-password').fill('new-secure-password');
    await page.locator('#confirm-password').fill('different-password');
    await page.getByRole('button', { name: 'Update password', exact: true }).click();
    await toast('New password and confirmation do not match');
    await page.locator('#confirm-password').fill('new-secure-password');
    await page.getByRole('button', { name: 'Update password', exact: true }).click(); await approve('Update password');
    await toast('Current password is incorrect');
    assert.equal(await danger.count(), 1, 'incorrect current password does not log the user out');
    fs.mkdirSync('.tmp-ui-results', { recursive: true });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: '.tmp-ui-results/settings-tested.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await danger.scrollIntoViewIfNeeded();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'Settings must fit a phone screen');
    const numberStyle = await danger.evaluate(el => ({ background: getComputedStyle(el).backgroundColor, width: el.getBoundingClientRect().width }));
    assert.ok(numberStyle.background.startsWith('color(srgb ') && numberStyle.background.endsWith('/ 0.78)'), 'numeric inputs use the fixed light glass surface');
    assert.ok(numberStyle.width > 200 && numberStyle.width < 390);
    await page.screenshot({ path: '.tmp-ui-results/settings-mobile-tested.png' });
    await page.setViewportSize({ width: 1280, height: 720 });
    wrongPassword = false;
    await page.getByRole('button', { name: 'Update password', exact: true }).click(); await approve('Update password');
    await page.getByRole('heading', { name: 'Administrator sign in', exact: true }).waitFor();
    await page.getByText('Password updated. Sign in again with your new password.', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log('PASS: thresholds persist; stale polls, invalid input, failed saves, notifications, recipients, email outcomes, and password/session controls verified. No live writes or emails.');
    await context.close();
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
