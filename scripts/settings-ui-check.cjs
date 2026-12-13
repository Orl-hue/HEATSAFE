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
    const node = { id: 'UI-ONLY', name: 'Read-only fixture', status: 'online', cat: 'caution', lastSeen: now, temp: 36.3, hum: 71, hi: 35, batt: 20 };
    let nodeHistory = { 'UI-ONLY': { temperature: [39.8, 39, 38, 37, 36, 36.3], humidity: [null, 67, 68, 69, 70, 71] } };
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
          nodes: [node, { ...node, id: 'STALE-ONLY', status: 'offline', batt: 100 }], nodeHistory,
          ...(omitConnection ? {} : { connection: { status: 'online', lastTelemetryAt: now } }),
          prediction: { available: false, status: 'collecting' }, history: { sampledAt: [], temperature: [], humidity: [], heatIndex: [] }, alerts: [] };
      }
      if (url.pathname === '/api/settings') {
        if (failConfig) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Mocked settings failure' }) });
        body = { notifications: { dangerAlerts: false, extremeAlerts: false, deviceLowBatteryAlerts: false, deviceOfflineAlerts: false }, recipients: { extra: [] } };
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(new URL('/admin', base).href);
    const nav = page.getByRole('navigation', { name: 'Primary navigation' });
    await page.getByRole('heading', { name: 'Opening your dashboard…', exact: true }).waitFor();
    assert.equal(await nav.count(), 0, 'dashboard controls wait for the initial state response');
    assert.equal(await page.locator('#danger-threshold').count(), 0);
    releaseState();
    await nav.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Retry email settings', exact: true }).waitFor();
    assert.equal(await page.getByRole('switch', { name: 'Danger email alerts', exact: true, includeHidden: true }).isDisabled(), true);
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
    const deadline = Date.now() + 10000;
    while (requests <= priorRequests && Date.now() < deadline) await page.waitForTimeout(100);
    assert.ok(requests > priorRequests, 'server settings should be polled within 10 seconds');
    await page.waitForTimeout(100);
    assert.equal(await page.locator('#danger-threshold').inputValue(), '70', 'polls must not overwrite an unsaved edit');
    await nav.getByRole('button', { name: 'Dashboard', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Leave without saving', exact: true }).click();
    const battery = page.getByText('Avg battery (fresh nodes)', { exact: true }).locator('..');
    assert.match(await battery.textContent(), /20%/);
    assert.match(await battery.textContent(), /1\/2 with fresh battery readings/);
    const temperature = page.locator('.stat-card').filter({ has: page.getByText('Temperature', { exact: true }) });
    const humidity = page.getByText('Current humidity', { exact: true }).locator('..');
    assert.match(await temperature.locator('.stat-val').textContent(), /36\.3/);
    assert.match(await temperature.locator('.trend').textContent(), /-3\.5/);
    assert.match(await humidity.locator('.stat-val').textContent(), /71/);
    assert.equal(await humidity.locator('.humidity-bars > div').count(), 5, 'missing historical humidity must not become a bar');
    assert.equal(await humidity.locator('.humidity-bars > div').last().evaluate(el => el.style.height), '71%');
    omitConnection = true;
    await page.getByText('Telemetry offline', { exact: true }).waitFor();
    assert.equal(await battery.getByText('Unknown', { exact: true }).count(), 1);
    assert.match(await temperature.locator('.stat-val').textContent(), /—/);
    assert.equal(await temperature.locator('.trend').count(), 0);
    assert.match(await humidity.locator('.stat-val').textContent(), /—/);
    assert.equal(await humidity.locator('.humidity-bars > div').count(), 0);
    // The Live page applies the same checks to each individual node, including
    // stored charging and alarm commands that must not look active offline.
    node.solar = true;
    node.led = true;
    node.buzzer = true;
    await nav.getByRole('button', { name: 'Live monitoring', exact: true }).click();
    const liveCard = page.locator('.card').filter({ has: page.getByText('UI-ONLY', { exact: true }) });
    const liveValue = label => liveCard.locator('.live-row').filter({ has: page.getByText(label, { exact: true }) }).locator('.val');
    assert.equal(await liveValue('Air temperature').textContent(), '—');
    assert.equal(await liveValue('Humidity').textContent(), '—');
    assert.equal(await liveValue('Battery').textContent(), 'Unknown');
    assert.equal(await liveValue('Solar').textContent(), 'Unknown');
    assert.equal(await liveCard.locator('.badge').textContent(), 'offline');
    assert.equal(await liveCard.getByTitle('Last LED command').evaluate(el => el.style.boxShadow), 'none');
    assert.equal(await liveCard.getByTitle('Last buzzer command').evaluate(el => el.style.boxShadow), 'none');
    node.lastSeen = new Date().toISOString();
    omitConnection = false;
    await liveCard.locator('.badge').filter({ hasText: /^online$/ }).waitFor();
    assert.equal(await liveValue('Air temperature').textContent(), '36.3 °C');
    assert.equal(await liveValue('Humidity').textContent(), '71 %');
    assert.equal(await liveValue('Battery').textContent(), '20 %');
    assert.equal(await liveValue('Solar').textContent(), 'Charging');
    assert.match(await liveValue('Last alarm command').textContent(), /LED \+ buzzer/);
    assert.notEqual(await liveCard.getByTitle('Last LED command').evaluate(el => el.style.boxShadow), 'none');
    const offlineCard = page.locator('.card').filter({ has: page.getByText('STALE-ONLY', { exact: true }) });
    assert.equal(await offlineCard.getByText('Unknown', { exact: true }).count(), 2, 'an online neighbor cannot make offline device health current');
    node.temp = null;
    node.hum = null;
    node.led = null;
    node.buzzer = null;
    await liveCard.getByText('Unknown — not reported', { exact: true }).waitFor();
    assert.equal(await liveValue('Air temperature').textContent(), '—');
    assert.equal(await liveValue('Humidity').textContent(), '—');
    assert.equal(await liveCard.getByTitle('Last LED command').evaluate(el => el.style.boxShadow), 'none');
    omitConnection = true;
    await liveCard.locator('.badge').filter({ hasText: /^offline$/ }).waitFor();
    assert.equal(await liveValue('Solar').textContent(), 'Unknown');
    assert.equal(await liveValue('Battery').textContent(), 'Unknown');
    await nav.getByRole('button', { name: 'Dashboard', exact: true }).click();
    assert.match(await humidity.textContent(), /Waiting for fresh telemetry/);
    // Recovery with no per-node history must not reuse either cached bars or
    // the mixed-node network trend. Zero is a real humidity reading, not missing.
    omitConnection = false;
    node.temp = 30;
    node.hum = 0;
    nodeHistory = undefined;
    await page.getByText('Live telemetry connected', { exact: true }).waitFor();
    assert.match(await temperature.locator('.stat-val').textContent(), /30/);
    assert.equal(await temperature.locator('.trend').count(), 0);
    assert.match(await humidity.locator('.stat-val').textContent(), /^0\s*%/);
    assert.equal(await humidity.locator('.humidity-bars > div').count(), 1);
    assert.equal(await humidity.locator('.humidity-bars > div').first().evaluate(el => el.style.height), '0%');
    node.temp = null;
    node.hum = null;
    await humidity.getByText('Humidity not reported', { exact: true }).waitFor();
    assert.match(await temperature.locator('.stat-val').textContent(), /—/);
    assert.match(await humidity.locator('.stat-val').textContent(), /—/);
    assert.equal(await humidity.locator('.humidity-bars > div').count(), 0);
    // Even an incorrectly online API status cannot make an old receipt current.
    node.temp = 36.3;
    node.hum = 71;
    node.lastSeen = new Date(Date.now() - 86400000).toISOString();
    await humidity.getByText('Waiting for fresh telemetry', { exact: true }).waitFor();
    assert.match(await temperature.locator('.stat-val').textContent(), /—/);
    assert.equal(await humidity.locator('.humidity-bars > div').count(), 0);
    await nav.getByRole('button', { name: 'Live monitoring', exact: true }).click();
    assert.equal(await liveCard.locator('.badge').textContent(), 'offline');
    assert.equal(await liveValue('Air temperature').textContent(), '—');
    assert.equal(await liveValue('Solar').textContent(), 'Unknown');
    await page.screenshot({ path: '.tmp-ui-results/live-monitoring-stale.png', fullPage: true });
    assert.equal(writes, 0);
    assert.deepEqual(errors, []);
    console.log('Passed settings/default-state, current-metric and Live monitoring browser assertions; all API writes blocked.');
    await context.close();
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
