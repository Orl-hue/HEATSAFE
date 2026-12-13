// No live mutations. Email and maintenance requests are explicitly blocked.
const { chromium } = require('../.tmp-ui-tools/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createInitialState } = require('../shared/initialState.cjs');
const { createInitialConfig } = require('../shared/initialConfig');
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5179';
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'UTC', reducedMotion: 'reduce', serviceWorkers: 'block' });
    const state = createInitialState();
    const now = Date.now();
    state.history = { ...state.history, sampledAt: Array.from({ length: 8 }, (_, i) => new Date(now - (7 - i) * 60000).toISOString()), temperature: [30, 31, 32, 31, 32, 33, 32, 33], humidity: [60, 62, 63, 64, 65, 64, 63, 62], heatIndex: [34, 35, 36, 35, 36, 37, 36, 37] };
    const view = name => ({ ...state, nodes: [{ id: 'HS-01', name, status: 'offline', lastSeen: new Date().toISOString(), temp: 31, hum: 65, hi: 37, batt: null }] });
    let phase = 'initial', reads = 0, exportCalls = 0, writes = 0, forbidden = 0, releaseOld, releaseExport;
    let exportMode = 'hold', historyMode = 'ok', logoutMode = 'ok';
    let releaseLogout;
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(base).origin) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const respond = json => route.fulfill({ json });
      if (/email|maintenance/.test(url.pathname)) { forbidden++; return route.abort(); }
      if (url.pathname === '/api/exports') {
        exportCalls++;
        if (exportMode === 'hold') { await new Promise(resolve => { releaseExport = resolve; }); return route.fulfill({ status: 503, json: { error: 'Mocked export rejection' } }); }
        return respond({ ok: true });
      }
      if (url.pathname === '/api/logout') {
        if (logoutMode === 'hold') await new Promise(resolve => { releaseLogout = resolve; });
        return respond({ ok: true }).catch(() => {});
      }
      if (url.pathname === '/api/state' && route.request().method() === 'POST') {
        writes++;
        state.settings = { ...state.settings, ...route.request().postDataJSON().settings };
        return respond(view('Saved thresholds'));
      }
      assert.equal(route.request().method(), 'GET', `Unexpected mutation: ${url.pathname}`);
      if (url.pathname === '/api/me') return respond({ authenticated: true, username: 'reliability-fixture', role: 'administrator' });
      if (url.pathname === '/api/state') {
        if (phase === 'race') {
          reads++;
          if (reads === 1) { await new Promise(resolve => { releaseOld = resolve; }); return respond(view('Older response')); }
          return respond(view('Newer response'));
        }
        return respond(view('Initial response'));
      }
      if (url.pathname === '/api/settings') return respond(createInitialConfig());
      if (url.pathname === '/api/users') return respond({ users: [] });
      if (url.pathname === '/api/audit') return respond({ events: [] });
      if (url.pathname === '/api/incidents') return respond({ incidents: [] });
      if (url.pathname === '/api/history') {
        if (historyMode === 'expired') return route.fulfill({ status: 401, json: { error: 'Session expired' } });
        if (historyMode === 'hold') return new Promise(() => {});
        return respond({ rows: [], kind: 'readings', nextCursor: null, from: new Date(now - 86400000).toISOString(), to: new Date(now).toISOString(), generatedAt: new Date(now).toISOString() });
      }
      if (url.pathname === '/api/public/dashboard') return respond({ locations: [{ name: 'Public fixture', status: 'unavailable' }] });
      if (url.pathname === '/api/public/history') return respond({ readings: state.history.sampledAt.map((observedAt, i) => ({ observedAt, temperature: state.history.temperature[i], humidity: state.history.humidity[i], heatIndex: state.history.heatIndex[i] })) });
      return respond({});
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${base}/admin/nodes`);
    await page.getByRole('heading', { name: 'Sensor nodes', exact: true }).waitFor();
    await page.evaluate(() => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }));
    phase = 'race';
    const refresh = page.getByRole('button', { name: 'Refresh', exact: true });
    await refresh.click();
    await page.waitForTimeout(100);
    await refresh.click();
    await page.getByRole('cell', { name: 'Newer response', exact: true }).waitFor();
    releaseOld();
    await page.waitForTimeout(200);
    assert.equal(await page.getByRole('cell', { name: 'Older response', exact: true }).count(), 0);
    phase = 'initial';
    const nav = page.locator('#primary-navigation');
    const open = label => nav.getByRole('button', { name: label, exact: true }).click();
    await open('Reports');
    await page.locator('.report-card').nth(2).dblclick();
    await page.waitForTimeout(100);
    assert.equal(exportCalls, 1);
    assert.equal(await page.locator('.report-card:disabled').count(), 3);
    releaseExport();
    await page.getByRole('status').filter({ hasText: 'Export blocked: Mocked export rejection' }).waitFor();
    assert.equal(await page.locator('.report-card:disabled').count(), 0);
    exportMode = 'ok';
    await page.evaluate(() => { window.printCalls = 0; window.print = () => { window.printCalls++; }; });
    await page.locator('.report-card').first().click();
    await page.waitForFunction(() => window.printCalls === 1);

    await open('Settings');
    const threshold = page.getByRole('spinbutton', { name: 'Danger threshold in degrees Celsius', exact: true });
    await threshold.fill('43');
    await open('Live monitoring');
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(await threshold.inputValue(), '43');
    await page.getByRole('link', { name: 'Public view', exact: true }).click();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.goBack();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.waitForURL('**/admin/settings');
    assert.equal(await threshold.inputValue(), '43');
    await open('Live monitoring');
    await dialog.getByRole('button', { name: 'Save and leave', exact: true }).click();
    await page.waitForURL('**/admin/live');
    assert.equal(writes, 1);
    assert.equal(state.settings.dangerThreshold, 43);
    await page.goBack();
    await page.waitForURL('**/admin/settings');
    await threshold.fill('44');
    await open('Reports');
    await dialog.getByRole('button', { name: 'Leave without saving', exact: true }).click();
    await page.waitForURL('**/admin/reports');
    assert.equal(writes, 1);

    await open('Dashboard');
    await page.locator('canvas[aria-label*="PHT"]').waitFor();
    await page.locator('.chart-readings summary').click();
    assert.ok(await page.getByRole('region', { name: 'Network trend readings', exact: true }).isVisible());
    assert.ok(await page.locator('.chart-readings tbody tr').count() >= 2);
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`${base}/admin/reports?view=history`);
    await page.getByRole('heading', { name: 'Historical reports', exact: true }).waitFor();
    assert.ok(page.url().includes('view=history'));
    historyMode = 'expired';
    await page.getByRole('button', { name: 'Load historical records', exact: true }).click();
    await page.getByRole('heading', { name: 'Administrator sign in', exact: true }).waitFor();
    assert.equal(await page.locator('.app').count(), 0);

    // Fake clock verifies bounded historical and logout requests without waiting.
    await page.goto(`${base}/admin/reports?view=history`);
    await page.getByRole('heading', { name: 'Historical reports', exact: true }).waitFor();
    await page.clock.install();
    historyMode = 'hold';
    await page.getByRole('button', { name: 'Load historical records', exact: true }).click();
    await page.clock.fastForward(16000);
    await page.getByRole('alert').filter({ hasText: 'Request timed out' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Load historical records', exact: true }).isEnabled(), true);
    logoutMode = 'hold';
    await page.locator('#navbar-actions-toggle').click();
    await page.getByRole('button', { name: 'Log out', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Log out', exact: true }).click();
    await page.waitForTimeout(100);
    await page.clock.fastForward(11000);
    await page.getByRole('status').filter({ hasText: 'Request timed out' }).waitFor();
    assert.equal(await page.locator('.app').count(), 1);
    await page.locator('#navbar-actions-toggle').click();
    assert.equal(await page.getByRole('button', { name: 'Log out', exact: true }).isEnabled(), true);
    releaseLogout();
    await page.clock.resume();
    await page.goto(base);
    await page.getByRole('navigation', { name: 'Primary navigation', exact: true }).getByRole('link', { name: 'Status', exact: true }).click();
    assert.ok(page.url().endsWith('#status'), page.url());
    await page.getByRole('button', { name: '7 Days', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Partial history for 7 Days' }).waitFor();
    assert.equal(await page.getByRole('link', { name: 'Archive reports', exact: true }).getAttribute('href'), '/admin/reports?view=history');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
    await page.getByRole('navigation', { name: 'Mobile navigation', exact: true }).getByRole('link', { name: 'Status', exact: true }).click();
    await page.waitForTimeout(200);
    assert.equal(await page.locator('.hs-bottom-nav a[href="#status"]').getAttribute('aria-current'), 'location');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    fs.mkdirSync('.tmp-ui-results', { recursive: true });
    await page.screenshot({ path: '.tmp-ui-results/reliability-public.png' });
    assert.equal(forbidden, 0, 'No email or maintenance endpoint was tested');
    assert.deepEqual(errors, []);
    console.log('PASS: stale response protection, export locking/retry/print, themed save/discard/Cancel and browser history, chart data accessibility, PHT, mobile reflow, history deep links, immediate 401 sign-out, request timeouts/retry, public Status menus and history coverage. No email tests or live writes.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
