// Run after npm run build. Install temporary tooling with:
// npm install --prefix .tmp-ui-tools --no-package-lock --no-audit --no-fund playwright
// UI data is intercepted: no account changes, telemetry or mail reach the live API.
const { chromium } = require('../.tmp-ui-tools/node_modules/playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:3000';
const folder = path.join(__dirname, '..', '.tmp-ui-results');
fs.mkdirSync(folder, { recursive: true });
const now = Date.now();
const iso = offset => new Date(now + offset * 60000).toISOString();
const nodes = [{ id: 'TEST-01', name: 'Test site — long site name for layout verification', lastSeen: iso(-60), status: 'offline', cat: 'offline', temp: 32, hum: 65, hi: 40, batt: 80, pres: 1008, signal: 85, solar: false, led: false, buzzer: false }];
const history = { sampledAt: Array.from({ length: 12 }, (_, i) => iso(-72 + i)), temperature: Array(12).fill(32), humidity: Array(12).fill(65), heatIndex: Array(12).fill(40), pressure: Array(12).fill(1008), signal: Array(12).fill(85), solar: Array(12).fill(0) };
const state = { live: { temperature: 32, humidity: 65, heatIndex: 40, pressure: 1008, battery: 80 }, nodes, history, alerts: [], notificationLog: [], settings: { dangerThreshold: 42, extremeThreshold: 52, predictionInterval: 30, samplingInterval: 60 }, connection: { status: 'offline', lastSync: 'Historical', lastTelemetryAt: iso(-60) }, prediction: { available: false, status: 'stale', reason: 'Waiting for fresh observations', quality: 'unavailable', observations: [] } };
const freshIncidents = () => [{ id: 'test-open', nodeId: 'TEST-01', nodeName: nodes[0].name, level: 'extreme', status: 'open', overdue: true, openedAt: iso(-20), acknowledgeBy: iso(-15) }, { id: 'test-closed', nodeId: 'TEST-02', nodeName: 'Previously reviewed test site', level: 'danger', status: 'resolved', overdue: false, openedAt: iso(-180), acknowledgeBy: iso(-175), resolvedAt: iso(-150), resolvedBy: 'test-operator', resolution: 'Test evidence only' }];

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const errors = [];
  let checks = 0;
  try {
    for (const role of ['administrator', 'viewer', 'operator']) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
      const page = await context.newPage();
      await page.addInitScript(() => {
        window.__chartLabels = [];
        const original = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function(text, ...args) {
          if (text === 'NOW' || text === 'LATEST') window.__chartLabels.push(text);
          return original.call(this, text, ...args);
        };
      });
      let incidents = freshIncidents();
      let connectionMode = 'historical';
      let savedNotifications = null;
      let historyFailure = false;
      const writes = [];
      page.on('pageerror', error => errors.push(`${role}: ${error.message}`));
      await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== new URL(base).origin) return route.abort();
        if (!url.pathname.startsWith('/api/')) return route.continue();
        const method = route.request().method();
        if (method !== 'GET') writes.push(url.pathname);
        let body;
        switch (url.pathname) {
          case '/api/me': body = { authenticated: true, username: `test-${role}`, role }; break;
          case '/api/state':
            if (connectionMode === 'failed') return route.abort('connectionfailed');
            body = connectionMode === 'fresh' ? { ...state,
              live: { ...state.live, battery: null },
              prediction: { available: true, heatIndex: 35, temperature: 30, humidity: 70, validAt: iso(30), generatedAt: iso(0), modelVersion: 'safety-trend-v2', nodeId: 'TEST-01', time: '+30 min', quality: 'low', observations: [] },
              nodes: nodes.map(node => ({ ...node, status: 'online', cat: 'caution', lastSeen: iso(0), batt: null, pres: null, solar: null, appliedSamplingIntervalSeconds: 60 })),
              connection: { status: 'online', lastTelemetryAt: iso(0) },
            } : state;
            break;
          case '/api/settings':
            if (method === 'POST') savedNotifications = route.request().postDataJSON().notifications;
            body = { notifications: savedNotifications || { dangerAlerts: false, extremeAlerts: false, deviceOfflineAlerts: false, deviceLowBatteryAlerts: false }, recipients: { extra: [] } };
            break;
          case '/api/users': body = { users: [{ username: `test-${role}`, role, active: true }] }; break;
          case '/api/audit': body = { events: [{ sequence: 1, actor: 'test-administrator', action: 'test.event', time: iso(-30), details: { message: 'Synthetic browser test only', long: 'x'.repeat(150) } }] }; break;
          case '/api/history': {
            if (historyFailure) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'MySQL history is not enabled (test fixture).' }) });
            const forecast = url.searchParams.get('kind') === 'forecasts';
            const more = url.searchParams.has('cursor');
            const start = url.searchParams.get('from');
            body = { kind: forecast ? 'forecasts' : 'readings', from: start, to: url.searchParams.get('to'), nodeId: null, generatedAt: iso(0), nextCursor: more || forecast ? null : 'test-next-page',
              rows: [{ id: more ? '2' : '1', nodeId: 'TEST-01', temperature: 30, humidity: 70, heatIndex: 35, riskCategory: 'extreme-caution', receivedAt: start, measuredAt: null,
                issuedAt: start, targetAt: new Date(Date.parse(start) + 1800000).toISOString(), modelVersion: 'safety-trend-v2', validationStatus: 'unvalidated', provenance: 'Synthetic browser fixture' }] };
            break;
          }
          case '/api/incidents':
            if (method === 'POST') { const payload = route.request().postDataJSON(); incidents = incidents.map(entry => entry.id === payload.id ? { ...entry, status: 'acknowledged', overdue: false, acknowledgedBy: `test-${role}`, acknowledgedAt: iso(0), acknowledgement: payload.note } : entry); }
            body = { incidents }; break;
          default: body = { ok: true };
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      });
      await page.goto(base);
      const nav = page.getByRole('navigation', { name: 'Primary navigation' });
      await nav.waitFor();
      await page.getByText('Historical reading — not current conditions', { exact: true }).waitFor();
      assert.equal(await page.getByText('Historical reading — not current conditions', { exact: true }).count(), 1);
      assert.equal(await nav.getByRole('button', { name: 'Administration', exact: true }).count(), role === 'administrator' ? 1 : 0);
      checks += 2;
      const pages = role === 'administrator' ? ['Dashboard', 'Live monitoring', 'Heat map', 'Safety forecast', 'Historical analytics', 'Sensor nodes', 'Alerts', 'Reports', 'Settings', 'Administration'] : ['Alerts', 'Settings'];
      for (const width of role === 'administrator' ? [1440, 390, 320] : [390]) {
        await page.setViewportSize({ width, height: 1000 });
        for (const label of pages) {
          await nav.getByRole('button', { name: label, exact: true }).click();
          await page.waitForTimeout(200);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
          if (overflow) {
            await page.screenshot({ path: path.join(folder, 'overflow.png'), fullPage: true });
            console.log(await page.evaluate(() => [...document.querySelectorAll('main *,.navbar *')].filter(element => element.getBoundingClientRect().right > innerWidth + 1).slice(0, 12).map(element => ({ tag: element.tagName, class: element.className, right: element.getBoundingClientRect().right }))));
          }
          assert.equal(overflow, false, `${role} / ${label} overflows at ${width}px`);
          assert.equal(await page.getByRole('main').count(), 1);
          checks += 2;
          if (['Dashboard', 'Alerts', 'Administration'].includes(label) && [1440,390].includes(width)) await page.screenshot({ path: path.join(folder, `${role}-${label.toLowerCase()}-${width}.png`), fullPage: true });
        }
      }
      await nav.getByRole('button', { name: 'Alerts', exact: true }).click();
      await page.getByText('1 matching records', { exact: false }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Acknowledge', exact: true }).count(), role === 'viewer' ? 0 : 1);
      checks++;
      if (role !== 'viewer') {
        assert.equal(await page.getByRole('button', { name: 'Acknowledge', exact: true }).isDisabled(), true);
        await page.getByLabel('Action / contact outcome', { exact: true }).fill('Synthetic UI acknowledgement; no real contact');
        await page.getByRole('button', { name: 'Acknowledge', exact: true }).click();
        await page.getByRole('status').filter({ hasText: 'Incident acknowledged' }).waitFor();
        assert.deepEqual(writes, ['/api/incidents']);
        checks += 2;
      }
      await page.getByLabel('Incident status', { exact: true }).selectOption('resolved');
      await page.getByRole('heading', { name: 'Previously reviewed test site' }).waitFor();
      checks++;
      await nav.getByRole('button', { name: 'Dashboard', exact: true }).focus();
      await page.keyboard.press('Enter');
      await page.getByRole('heading', { name: 'Monitoring overview' }).waitFor();
      checks++;
      await page.locator('#navbar-actions-toggle').click();
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
      assert.equal(await page.locator('#navbar-actions').getByText(/theme/i).count(), 0);
      checks++;
      if (role === 'administrator') await page.screenshot({ path: path.join(folder, 'administrator-dashboard-light.png'), fullPage: true });
      assert.equal(await page.evaluate(() => window.__chartLabels.includes('NOW')), false, 'historical endpoint must not claim NOW');
      assert.equal(await page.evaluate(() => window.__chartLabels.includes('LATEST')), true);
      checks += 2;
      // Reproduce a real polling transition, not just a pre-offline fixture.
      connectionMode = 'fresh';
      await page.getByText('Live telemetry connected', { exact: true }).waitFor();
      assert.equal(await page.getByText('Unknown', { exact: true }).count(), 1, 'missing battery is not NaN or zero');
      await nav.getByRole('button', { name: 'Live monitoring', exact: true }).click();
      await page.locator('.live-row .badge').filter({ hasText: /^online$/ }).waitFor();
      assert.equal(await page.getByText('Unknown', { exact: true }).count(), 2, 'missing battery and solar stay unknown');
      assert.equal(await page.getByText('Pressure', { exact: true }).count(), 0, 'out-of-scope pressure is not shown');
      connectionMode = 'failed';
      await page.getByText('Telemetry offline', { exact: true }).waitFor();
      assert.equal(await page.locator('.live-row .badge').textContent(), 'offline');
      assert.match(await page.locator('.stat-sub').first().textContent(), /historical reading/);
      connectionMode = 'fresh';
      await page.locator('.live-row .badge').filter({ hasText: /^online$/ }).waitFor();
      checks += 6;
      await nav.getByRole('button', { name: 'Sensor nodes', exact: true }).click();
      await page.getByText('Confirmed 60s', { exact: true }).waitFor();
      assert.equal(await page.getByRole('columnheader', { name: 'Pressure', exact: true }).count(), 0);
      checks += 2;
      await nav.getByRole('button', { name: 'Safety forecast', exact: true }).click();
      await page.getByText('Predicted PAGASA band', { exact: true }).waitFor();
      assert.equal(await page.getByText('Extreme caution', { exact: true }).count(), 1, '35 C forecast uses thesis band');
      assert.match(await page.locator('.page').textContent(), /not the thesis Random Forest model/);
      checks += 2;
      if (role === 'administrator') {
        await nav.getByRole('button', { name: 'Settings', exact: true }).click();
        for (const name of ['Low battery maintenance emails', 'Offline node maintenance emails']) {
          const control = page.getByRole('switch', { name, exact: true });
          assert.equal(await control.getAttribute('aria-checked'), 'false');
          await control.click();
          checks++;
        }
        await page.getByRole('button', { name: 'Save notification settings', exact: true }).click();
        await page.getByRole('dialog', { name: 'Save notification settings?' }).getByRole('button', { name: 'Save notification settings', exact: true }).click();
        await page.getByRole('status').filter({ hasText: 'Notification settings saved successfully' }).waitFor();
        assert.equal(savedNotifications.deviceOfflineAlerts, true);
        assert.equal(savedNotifications.deviceLowBatteryAlerts, true);
        assert.equal(savedNotifications.predictionAlerts, false);
        checks += 3;
      }
      await nav.getByRole('button', { name: 'Reports', exact: true }).click();
      await page.getByRole('button', { name: 'Historical records', exact: true }).click();
      await page.getByRole('heading', { name: 'Historical reports', exact: true }).waitFor();
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.waitForTimeout(250);
        const overflow = await page.evaluate(() => [...document.querySelectorAll('body *')].filter(element => element.getBoundingClientRect().right > window.innerWidth + 1).map(element => `${element.tagName}.${element.className}`).slice(0, 10));
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `history form overflow at ${width}: ${overflow.join(', ')}`);
        checks++;
      }
      await page.getByRole('button', { name: 'Load historical records', exact: true }).click();
      await page.getByText('Partial result: more records exist. Exports include loaded records only.', { exact: true }).waitFor();
      assert.equal(await page.getByRole('region', { name: 'Historical report records' }).locator('tbody tr').count(), 1);
      const downloadPromise = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Export loaded CSV', exact: true }).click();
      const download = await downloadPromise;
      assert.match(download.suggestedFilename(), /-partial-/);
      assert.match(fs.readFileSync(await download.path(), 'utf8'), /Partial: loaded records only/);
      await page.getByRole('button', { name: 'Load next page', exact: true }).click();
      await page.getByText('All matching records in the selected range are loaded.', { exact: true }).waitFor();
      assert.equal(await page.getByRole('region', { name: 'Historical report records' }).locator('tbody tr').count(), 2);
      await page.getByLabel('Record type', { exact: true }).selectOption('forecasts');
      assert.equal(await page.getByRole('region', { name: 'Historical report records' }).count(), 0, 'changed filters must clear the prior export');
      await page.getByRole('button', { name: 'Load historical records', exact: true }).click();
      await page.getByRole('cell', { name: 'unvalidated', exact: true }).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'forecast report is contained');
      historyFailure = true;
      await page.getByRole('button', { name: 'Load historical records', exact: true }).click();
      await page.getByRole('alert').filter({ hasText: 'MySQL history is not enabled' }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Export loaded CSV', exact: true }).count(), 0, 'failed new query must not export the previous range');
      checks += 7;
      await context.close();
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ passed: true, assertions: checks, viewports: [1440, 390, 320], roles: ['administrator', 'viewer', 'operator'], browser: 'Chrome', api: 'intercepted synthetic fixtures; no live API writes', screenshots: folder }, null, 2));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
