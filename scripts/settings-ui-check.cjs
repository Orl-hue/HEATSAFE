// Read-only browser regression: every API request is intercepted, writes blocked.
const { chromium } = require('../.tmp-ui-tools/node_modules/playwright');
const assert = require('node:assert/strict');
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:3000';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const context = await browser.newContext();
    let releaseState;
    const gate = new Promise(resolve => { releaseState = resolve; });
    let failConfig = true;
    let omitConnection = false;
    let requests = 0;
    let writes = 0;
    const settings = { dangerThreshold: 45, extremeThreshold: 55, predictionInterval: 60, samplingInterval: 120 };
    const now = new Date().toISOString();
    const node = { id: 'UI-ONLY', name: 'Read-only fixture', status: 'online', cat: 'caution', lastSeen: now, temp: 30, hum: 70, hi: 35, batt: 20 };
    const errors = [];
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(base).origin) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      if (route.request().method() !== 'GET') { writes++; return route.abort(); }
      let body = {};
      if (url.pathname === '/api/me') body = { authenticated: true, username: 'read-only-fixture', role: 'administrator' };
      if (url.pathname === '/api/state') {
        await gate;
        requests++;
        body = { settings, live: { temperature: 30, humidity: 70, heatIndex: 35, battery: 20 },
          nodes: [node, { ...node, id: 'STALE-ONLY', status: 'offline', batt: 100 }],
          ...(omitConnection ? {} : { connection: { status: 'online', lastTelemetryAt: now } }),
          prediction: { available: false, status: 'collecting' }, history: { sampledAt: [], temperature: [], humidity: [], heatIndex: [] }, alerts: [] };
      }
      if (url.pathname === '/api/settings') {
        if (failConfig) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Mocked settings failure' }) });
        body = { notifications: { dangerAlerts: false, extremeAlerts: false }, recipients: { extra: [] } };
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base);
    const nav = page.getByRole('navigation', { name: 'Primary navigation' });
    await nav.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByText('Loading saved thresholds…', { exact: true }).waitFor();
    assert.equal(await page.locator('#danger-threshold').isVisible(), false);
    assert.equal(await page.getByRole('button', { name: 'Save changes', exact: true, includeHidden: true }).isDisabled(), true);
    await page.getByRole('button', { name: 'Retry email settings', exact: true }).waitFor();
    assert.equal(await page.getByRole('switch', { name: 'Danger email alerts', exact: true, includeHidden: true }).isDisabled(), true);
    releaseState();
    await page.getByText('Fresh telemetry available', { exact: true }).waitFor();
    await page.locator('#danger-threshold').waitFor();
    assert.equal(await page.locator('#danger-threshold').inputValue(), '45');
    assert.equal(await page.locator('#sampling-interval').inputValue(), '120');
    failConfig = false;
    await page.getByRole('button', { name: 'Retry email settings', exact: true }).click();
    const dangerSwitch = page.getByRole('switch', { name: 'Danger email alerts', exact: true });
    await dangerSwitch.waitFor();
    assert.equal(await dangerSwitch.getAttribute('aria-checked'), 'false');
    assert.equal(await dangerSwitch.isEnabled(), true);
    // Clean controls track a newly loaded server configuration, including values
    // outside the old UI-only range, without clamping them to a default.
    settings.samplingInterval = 600;
    await page.waitForFunction(() => document.getElementById('sampling-interval')?.value === '600');
    await page.locator('#danger-threshold').focus();
    await page.keyboard.press('End');
    assert.equal(await page.locator('#danger-threshold').inputValue(), '70');
    const priorRequests = requests;
    settings.dangerThreshold = 46;
    while (requests <= priorRequests) await page.waitForTimeout(100);
    await page.waitForTimeout(100);
    assert.equal(await page.locator('#danger-threshold').inputValue(), '70', 'polls must not overwrite an unsaved edit');
    await nav.getByRole('button', { name: 'Dashboard', exact: true }).click();
    const battery = page.getByText('Avg battery (fresh nodes)', { exact: true }).locator('..');
    assert.match(await battery.textContent(), /20%/);
    assert.match(await battery.textContent(), /1\/2 with fresh battery readings/);
    omitConnection = true;
    await page.getByText('Telemetry offline', { exact: true }).waitFor();
    assert.equal(await battery.getByText('Unknown', { exact: true }).count(), 1);
    assert.equal(writes, 0);
    assert.deepEqual(errors, []);
    console.log('Passed 14 settings/default-state browser assertions; all API writes blocked.');
    await context.close();
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
