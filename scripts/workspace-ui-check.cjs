// Browser checks use only fixtures; never send credentials or real API writes.
const { chromium } = require('../.tmp-ui-tools/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createInitialState } = require('../shared/initialState.cjs');
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5173';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    fs.mkdirSync('.tmp-ui-results', { recursive: true });
    const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
    let mode = 'empty';
    const errors = [];
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(base).origin) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      if (url.pathname === '/api/session/activity') return route.fulfill({ json: { idleExpiresAt: Date.now() + 1800000 } });
      assert.equal(route.request().method(), 'GET', 'UI review must not modify real data');
      if (url.pathname === '/api/me') return route.fulfill({ json: { authenticated: true, username: 'ui-review', role: 'administrator', idleExpiresAt: Date.now() + 1800000 } });
      if (url.pathname === '/api/state') {
        if (mode === 'error') return route.fulfill({ status: 503, json: {} });
        const state = createInitialState();
        if (mode === 'heat-danger' || mode === 'heat-stale') {
          const lastSeen = new Date(Date.now() - (mode === 'heat-stale' ? 3600000 : 5000)).toISOString();
          state.connection = { ...state.connection, status: 'online' };
          state.live = { ...state.live, heatIndex: mode === 'heat-danger' ? 43 : 55 };
          state.nodes = [{ id: 'HS-UI', name: 'Fixture sensor', status: 'online', lastSeen }];
        }
        if (mode === 'map') {
          state.nodes = [{
            id: 'HS-MAP', name: 'Relocated sensor', status: 'online',
            coordinateSystem: 'WGS84', lat: 7.4512, lng: 125.8123,
          }];
        }
        if (mode === 'history') {
          state.history.sampledAt = [new Date(Date.now() - 120000).toISOString(), new Date(Date.now() - 60000).toISOString()];
          state.history.heatIndex = [45, 47]; state.history.temperature = [30, 32]; state.history.humidity = [80, 90];
        }
        return route.fulfill({ json: state });
      }
      return route.fulfill({ json: {} });
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    const navigate = async name => {
      if (await page.locator('#all-pages-toggle').isVisible() && await page.locator('#all-pages-toggle').getAttribute('aria-expanded') !== 'true') await page.locator('#all-pages-toggle').click();
      await page.getByRole('navigation', { name: 'Primary navigation', exact: true }).getByRole('button', { name, exact: true }).click();
    };
    await page.goto(`${base}/admin`);
    await page.locator('.app[data-heat-band="unavailable"]').waitFor();
    assert.equal(await page.locator('.dashboard-page').evaluate(el => getComputedStyle(el).opacity), '1', 'dashboard content is immediately visible with reduced motion enabled');
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
    assert.equal(await page.locator('#navbar-actions').getByText(/theme/i).count(), 0, 'quick actions have no theme switch');
    await navigate('Historical analytics');
    await page.getByRole('heading', { name: 'Historical analytics', exact: true }).waitFor();
    await page.getByText('Waiting for the first sensor reading', { exact: true }).waitFor();
    await page.locator('.operational-guidance summary').click();
    const monitoringDetails = await page.locator('.operational-guidance p').innerText();
    assert.match(monitoringDetails, /St\. Mary's College of Tagum Inc\./);
    assert.doesNotMatch(monitoringDetails, /CDRRMO|Tagum City/i);
    await page.locator('.operational-guidance summary').click();
    assert.equal(await page.locator('.app .stat-card').first().evaluate(el => getComputedStyle(el).backdropFilter), 'blur(16px)');
    await navigate('Heat map');
    await page.getByRole('heading', { name: 'Heat map', exact: true }).waitFor();
    assert.match(await page.locator('.page-head p').innerText(), /Verified locations reported by deployed sensor nodes/);
    await page.getByText('No surveyed coordinates are configured for the current sensor nodes.', { exact: false }).waitFor();
    assert.equal(await page.locator('.leaflet-container').count(), 0, 'map must not show an old campus reference when nodes lack surveyed coordinates');
    mode = 'map';
    await page.reload();
    await page.locator('.leaflet-container').waitFor();
    assert.deepEqual(await page.locator('.sensor-pin .pin-label').allTextContents(), ['HS-MAP'], 'map displays the configured sensor location without a campus reference pin');
    await navigate('Historical analytics');
    const breach = page.locator('.stat-card').filter({ hasText: 'Threshold breaches' });
    assert.match(await breach.innerText(), /—/);
    assert.equal(await page.getByText('No live telemetry — historical data only', { exact: true }).count(), 0);
    for (const width of [320, 390, 768, 1024, 1440, 1920]) {
      for (const name of ['Dashboard', 'Historical analytics', 'Sensor nodes', 'Settings']) {
        await page.setViewportSize({ width: 1440, height: 900 });
        await navigate(name);
        await page.setViewportSize({ width, height: 900 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${name}: overflow at ${width}px`);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await navigate('Historical analytics');
      if ([390, 1440].includes(width)) {
        await page.setViewportSize({ width, height: 900 });
        await page.screenshot({ path: `.tmp-ui-results/workspace-${width}-light.png`, fullPage: true });
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    assert.equal(await page.locator('.workspace-wordmark').innerText(), 'HEATSAFE');
    assert.equal(await page.locator('.workspace-wordmark').isVisible(), true);
    assert.equal(await page.locator('.workspace-brand .brand-logo-compact').isVisible(), true);
    await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).click();
    assert.equal(await page.locator('.workspace-wordmark').isVisible(), false);
    assert.equal(await page.locator('.workspace-brand .brand-logo-compact').isVisible(), true);
    await page.getByRole('button', { name: 'Expand sidebar', exact: true }).click();
    assert.equal(await page.locator('.workspace-wordmark').isVisible(), true);
    assert.equal(await page.locator('.workspace-brand .brand-logo-compact').isVisible(), true);
    mode = 'heat-danger';
    await page.reload();
    await page.locator('.app[data-heat-band="danger"]').waitFor();
    await navigate('Dashboard');
    await page.locator('.dashboard-page .hero-card').waitFor();
    assert.equal(await page.locator('.dashboard-page .stat-card .stat-icon').first().evaluate(el => getComputedStyle(el).opacity), '0.78', 'dashboard metric icons are subdued');
    assert.match(await page.locator('.dashboard-page .hero-card').evaluate(el => getComputedStyle(el).backdropFilter), /blur\(30px\)/, 'dashboard cards use the stronger frosted-glass surface');
    assert.match(await page.locator('.dashboard-page .hero-card').evaluate(el => getComputedStyle(el).getPropertyValue('--glass-surface')), /44%/, 'dashboard cards remain translucent over the heat-index backdrop');
    assert.equal(await page.locator('.app').evaluate(el => getComputedStyle(el).getPropertyValue('--heat-scene-glow').trim()), '#F87171');
    const dangerScene = await page.locator('.app').evaluate(el => getComputedStyle(el).backgroundColor);
    mode = 'heat-stale';
    await page.reload();
    await page.locator('.app[data-heat-band="unavailable"]').waitFor();
    assert.equal(await page.locator('.app').evaluate(el => getComputedStyle(el).getPropertyValue('--heat-scene-glow').trim()), '#CBD5E1');
    const neutralScene = await page.locator('.app').evaluate(el => getComputedStyle(el).backgroundColor);
    assert.notEqual(dangerScene, neutralScene, 'danger readings change the background scene from neutral');
    await page.locator('#navbar-actions-toggle').click();
    await page.getByRole('button', { name: 'Log out', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Log out?', exact: true });
    await dialog.waitFor();
    assert.equal(await dialog.getByRole('button', { name: 'Log out', exact: true }).evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(37, 99, 235)');
    assert.equal(await dialog.getByRole('button', { name: 'Cancel', exact: true }).evaluate(el => getComputedStyle(el).color), 'rgb(37, 99, 235)');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.emulateMedia({ media: 'print' });
    assert.equal(await page.locator('.app').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 255, 255)');
    await page.emulateMedia({ media: 'screen' });
    mode = 'history';
    await page.reload();
    await navigate('Historical analytics');
    const average = page.locator('.stat-card').filter({ hasText: 'Avg heat index' });
    assert.match(await average.innerText(), /46\.0/);
    await page.getByRole('tab', { name: 'Humidity', exact: true }).click();
    assert.match(await average.innerText(), /46\.0/, 'heat-index summary must not display humidity values');
    assert.match(await breach.innerText(), /2/);
    await page.getByRole('button', { name: 'Weekly', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: 'Weekly', exact: true }).getAttribute('aria-pressed'), 'true');
    mode = 'error';
    await page.reload();
    await page.getByText('Monitoring connection unavailable', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    await context.close();
    console.log('Workspace passed: six widths, fixed light appearance, heat-risk backgrounds, navigation, honest empty/error states, stable heat-index summary and sidebar controls. All APIs mocked.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
