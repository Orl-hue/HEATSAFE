// All API requests use fixtures; no live writes, credentials or emails.
const { chromium } = require('../.tmp-ui-tools/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createInitialState } = require('../shared/initialState.cjs');
const { createInitialConfig } = require('../shared/initialConfig');
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5179';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference', serviceWorkers: 'block' });
    let authenticated = true;
    const state = createInitialState();
    const now = Date.now();
    state.nodes = [{ id: 'HS-01', name: 'Motion test site', status: 'offline', lastSeen: new Date(now).toISOString(), temp: 33, hum: 62, hi: 37, batt: null, cat: 'caution' }];
    state.history = { ...state.history, sampledAt: Array.from({ length: 8 }, (_, i) => now - (7 - i) * 60000), temperature: [30, 31, 32, 31, 32, 33, 32, 33], humidity: [60, 62, 63, 64, 65, 64, 63, 62], heatIndex: [34, 35, 36, 35, 36, 37, 36, 37] };
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.hostname === 'api.open-meteo.com') return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ current: { temperature_2m: 29.1, relative_humidity_2m: 72, apparent_temperature: 34.2 } }) });
      if (url.origin !== new URL(base).origin) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      assert.equal(route.request().method(), 'GET', 'Motion never submits writes');
      if (url.pathname === '/api/me') return route.fulfill({ json: { authenticated, username: 'motion-fixture', role: 'administrator' } });
      if (url.pathname === '/api/state') return route.fulfill({ json: state });
      if (url.pathname === '/api/settings') return route.fulfill({ json: createInitialConfig() });
      if (url.pathname === '/api/users') return route.fulfill({ json: { users: [] } });
      if (url.pathname === '/api/incidents') return route.fulfill({ json: { incidents: [] } });
      if (url.pathname === '/api/audit') return route.fulfill({ json: { events: [] } });
      return route.fulfill({ json: {} });
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.panelEntrances = [];
      document.addEventListener('animationstart', event => {
        if (event.animationName.startsWith('system-')) window.panelEntrances.push({ name: event.animationName, classes: String(event.target.className) });
      });
    });
    const settled = selector => page.waitForFunction(selector => document.querySelector(selector)?.dataset.systemMotion === 'settled', selector);
    const noOverflow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const chartAnimation = () => page.evaluate(async () => {
      const { Chart } = await import('/node_modules/.vite/deps/chart__js.js');
      return [...document.querySelectorAll('canvas')].map(canvas => Chart.getChart(canvas)?.options.animation === false);
    });
    fs.mkdirSync('.tmp-ui-results', { recursive: true });
    await page.goto(`${base}/admin/dashboard`);
    await settled('.page-head');
    assert.ok(await page.evaluate(() => panelEntrances.some(item => item.classes.includes('page-head'))));
    assert.ok(await page.evaluate(() => panelEntrances.some(item => item.classes.includes('card'))));
    assert.deepEqual(errors, []);
    assert.ok(await page.locator('canvas').count(), await page.locator('.hist-empty').allTextContents().then(text => text.join(' ')));
    assert.ok((await chartAnimation()).every(disabled => !disabled), 'Chart entrance is animated');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForTimeout(100);
    assert.ok((await chartAnimation()).every(Boolean), 'Canvas respects preference changes');
    assert.equal(await page.locator('.page-head').evaluate(el => getComputedStyle(el).animationName), 'none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.waitForTimeout(100);
    assert.ok((await chartAnimation()).every(disabled => !disabled));

    const nav = page.locator('#primary-navigation');
    for (const label of ['Live monitoring', 'Heat map', 'Safety forecast', 'Historical analytics', 'Sensor nodes', 'Alerts', 'Reports', 'Settings', 'Administration']) {
      await nav.getByRole('button', { name: label, exact: true }).click();
      await settled('.page-head');
      await noOverflow();
    }
    await nav.getByRole('button', { name: 'Settings', exact: true }).click();
    const threshold = page.locator('#danger-threshold');
    await threshold.fill('44');
    await threshold.focus();
    assert.equal(await threshold.inputValue(), '44');
    assert.equal(await threshold.evaluate(el => getComputedStyle(el.closest('.card')).animationName), 'none', 'Focus cancels form entrance');
    assert.equal(await threshold.evaluate(el => el === document.activeElement), true);
    await page.locator('.switch').first().click();
    assert.notEqual(await page.locator('.switch .knob').first().evaluate(el => getComputedStyle(el).transitionDuration), '0s');
    // Revert the draft so navigating stays read-only.
    await threshold.fill(String(state.settings.dangerThreshold));
    await page.locator('.switch').first().click();
    const save = page.getByRole('button', { name: 'Save changes', exact: true });
    await save.hover();
    await page.waitForTimeout(250);
    assert.notEqual(await save.evaluate(el => getComputedStyle(el).transform), 'none');
    for (const theme of ['dark', 'light']) {
      await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
      await page.screenshot({ path: `.tmp-ui-results/system-motion-${theme}.png` });
    }
    await nav.getByRole('button', { name: 'Sensor nodes', exact: true }).click();
    await settled('.page-head');
    await page.locator('.page .card').first().scrollIntoViewIfNeeded();
    await settled('.page .card');
    const entrances = await page.evaluate(() => panelEntrances.length);
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await page.locator('.toast.show').waitFor();
    assert.equal(await page.evaluate(() => panelEntrances.length), entrances, 'Refresh does not replay panel entrances');
    await page.waitForTimeout(2650);
    assert.equal(await page.locator('.toast').getAttribute('aria-hidden'), 'true');
    assert.equal(await page.locator('.toast span').textContent(), 'Node list refreshed', 'Text remains during the fade out');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await page.getByRole('button', { name: 'Refresh', exact: true }).evaluate(el => getComputedStyle(el).transitionDuration), '0s');

    // Public panels reveal once, with fixed anchor positions and usable controls.
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.goto(base);
      await settled('.hs-toolbar');
      await page.locator('.hs-chart-card').first().scrollIntoViewIfNeeded();
      await settled('.hs-chart-card');
      assert.equal(await page.locator('.hs-chart-card').first().evaluate(el => getComputedStyle(el).translate), 'none', 'Public anchors stay fixed');
      const count = await page.evaluate(() => panelEntrances.filter(item => item.classes.includes('hs-chart-card')).length);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.locator('.hs-chart-card').first().scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      assert.equal(await page.evaluate(() => panelEntrances.filter(item => item.classes.includes('hs-chart-card')).length), count);
      await page.getByRole('button', { name: 'View readings', exact: true }).click();
      await page.locator('#hs-history-table').scrollIntoViewIfNeeded();
      await settled('#hs-history-table');
      await noOverflow();
      await page.screenshot({ path: `.tmp-ui-results/system-motion-public-${width}.png` });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      assert.equal(await page.getByRole('button', { name: 'Hide readings', exact: true }).evaluate(el => getComputedStyle(el).transitionDuration), '0s');
      await page.emulateMedia({ media: 'print', reducedMotion: 'no-preference' });
      assert.equal(await page.locator('.hs-chart-card').first().evaluate(el => getComputedStyle(el).animationName), 'none');
      await page.emulateMedia({ media: 'screen' });
    }
    // Sign-in entrances never steal focus or clear typed credentials.
    authenticated = false;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${base}/admin`);
    await page.locator('.login-card').waitFor();
    const username = page.getByLabel('Username', { exact: true });
    await username.fill('motion-draft');
    await username.focus();
    await settled('.login-card');
    assert.equal(await username.inputValue(), 'motion-draft');
    assert.equal(await username.evaluate(el => el === document.activeElement), true);
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await noOverflow();
    }
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
    await page.locator('.login-error').waitFor();
    await settled('.login-error');
    assert.deepEqual(errors, []);
    console.log('PASS: all admin pages, public scroll reveals, one-time entrances, stable anchors, form focus/draft preservation, hover/toggle/toast motion, responsive layouts, canvas/CSS reduced-motion changes and print. All APIs mocked.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
