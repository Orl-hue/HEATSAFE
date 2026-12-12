// Every API response is mocked and external requests are blocked, including in
// the offline-worker scenario. No login, notification or telemetry writes.
const { chromium } = require('../.tmp-ui-tools/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createInitialState } = require('../shared/initialState.cjs');
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:3000';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    fs.mkdirSync('.tmp-ui-results', { recursive: true });
    for (const role of ['administrator', 'viewer']) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
      let authenticated = true, stateStatus = 200, writes = 0;
      const errors = [];
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== new URL(base).origin) return route.abort();
        if (!url.pathname.startsWith('/api/')) return route.continue();
        if (route.request().method() !== 'GET') { writes++; return route.abort(); }
        const body = url.pathname === '/api/me' ? { authenticated, username: authenticated ? 'mobile-fixture' : null, role }
          : url.pathname === '/api/state' ? createInitialState() : {};
        return route.fulfill({ status: url.pathname === '/api/state' ? stateStatus : 200, json: body });
      });
      const page = await context.newPage();
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(`${base}/admin`);
      const quick = page.getByRole('navigation', { name: 'Mobile quick navigation' });
      if (role === 'viewer') {
        await page.getByRole('heading', { name: 'Administrator sign in', exact: true }).waitFor();
        assert.equal(await quick.count(), 0);
        assert.equal(writes, 0); await context.close(); continue;
      }
      await quick.waitFor();
      for (const theme of ['light']) {
        await page.evaluate(theme => document.documentElement.setAttribute('data-theme', theme), theme);
        for (const width of [320, 390, 720]) {
          await page.setViewportSize({ width, height: 844 });
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          assert.ok(await quick.isVisible());
          const logo = await page.locator('.navbar-brand-mobile .brand-logo').boundingBox();
          const wordmark = await page.locator('.navbar-brand-wordmark').boundingBox();
          const header = await page.locator('.navbar').boundingBox();
          assert.ok(logo.x - header.x < 48, `mobile logo and wordmark stay on the left at ${width}px`);
          assert.ok(wordmark.x >= logo.x + logo.width, `mobile wordmark follows logo at ${width}px`);
          assert.ok(Math.abs(logo.y + logo.height / 2 - wordmark.y - wordmark.height / 2) < 2, `mobile logo and wordmark vertically aligned at ${width}px`);
          for (const button of await quick.getByRole('button').all()) assert.ok((await button.boundingBox()).height >= 44);
          await quick.getByRole('button', { name: 'Live', exact: true }).click();
          await page.getByRole('heading', { name: 'Live monitoring', exact: true }).waitFor();
          assert.equal(await quick.getByRole('button', { name: 'Live', exact: true }).getAttribute('aria-current'), 'page');
        }
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: `.tmp-ui-results/mobile-live-${role}.png`, fullPage: true });
      await quick.getByRole('button', { name: 'Show all pages' }).click();
      assert.equal(await page.locator('#primary-navigation [aria-current="page"]').evaluate(el => document.activeElement === el), true);
      const primary = page.locator('#primary-navigation');
      assert.equal(await primary.getByRole('button', { name: 'Administration', exact: true }).count(), role === 'administrator' ? 1 : 0);
      await page.getByRole('button', { name: 'Refresh monitoring data', exact: true }).click();
      await page.getByRole('status').filter({ hasText: 'Dashboard refreshed.' }).waitFor();
      stateStatus = 503;
      await page.getByRole('button', { name: 'Refresh monitoring data', exact: true }).click();
      await page.getByRole('status').filter({ hasText: 'Unable to refresh.' }).waitFor();
      stateStatus = 200;
      await page.evaluate(() => { Object.defineProperty(navigator, 'onLine', { configurable: true, value: false }); window.dispatchEvent(new Event('offline')); });
      await page.getByRole('status').filter({ hasText: 'Device offline.' }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Refresh monitoring data', exact: true }).isDisabled(), true);
      await page.evaluate(() => { Object.defineProperty(navigator, 'onLine', { configurable: true, value: true }); window.dispatchEvent(new Event('online')); });
      await quick.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.getByRole('heading', { name: 'HEATSAFE on your phone', exact: true }).waitFor();
      assert.equal(await page.getByLabel('Current password', { exact: true }).evaluate(el => getComputedStyle(el).fontSize), '16px');
      assert.equal(await page.getByRole('button', { name: 'Install HEATSAFE', exact: true }).count(), 0);
      // Browser install APIs are simulated; never requests an actual OS install.
      for (const outcome of ['dismissed', 'accepted']) {
        await page.evaluate(outcome => {
          const e = new Event('beforeinstallprompt', { cancelable: true });
          e.prompt = async () => {}; e.userChoice = Promise.resolve({ outcome }); window.dispatchEvent(e);
        }, outcome);
        await page.getByRole('button', { name: 'Install HEATSAFE', exact: true }).click();
        await page.getByRole('status').filter({ hasText: outcome === 'accepted' ? 'Installation requested.' : 'Installation cancelled.' }).waitFor();
      }
      await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
      await page.getByText('HEATSAFE is installed on this device. Open it from your home screen or app launcher.', { exact: true }).waitFor();
      await page.setViewportSize({ width: 1440, height: 950 });
      assert.equal(await quick.isVisible(), false);
      authenticated = false;
      await page.reload();
      await page.getByRole('heading', { name: 'Administrator sign in', exact: true }).waitFor();
      assert.equal(await quick.count(), 0);
      assert.equal(writes, 0); assert.deepEqual(errors, []);
      await context.close();
    }
    // Real service worker lifecycle, but still no real authenticated API access.
    const context = await browser.newContext();
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(base).origin) return route.abort();
      if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { authenticated: false } });
      return route.continue();
    });
    const page = await context.newPage();
    await page.goto(`${base}/admin`);
    await page.getByRole('heading', { name: 'Administrator sign in', exact: true }).waitFor();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    const cdp = await context.newCDPSession(page);
    const manifest = await cdp.send('Page.getAppManifest');
    assert.deepEqual(manifest.errors, []);
    const data = JSON.parse(manifest.data);
    assert.equal(data.display, 'standalone');
    const installability = await cdp.send('Page.getInstallabilityErrors');
    // Playwright contexts are private profiles: OS installation is deliberately
    // unavailable here. Manifest/icon/worker-related failures are not exempted.
    assert.deepEqual(installability.installabilityErrors.filter(error => error.errorId !== 'in-incognito'), [], 'Chromium technical installability checks');
    for (const icon of data.icons) assert.equal(await page.evaluate(async src => { const img = new Image(); img.src = src; await img.decode(); return img.naturalWidth; }, icon.src), parseInt(icon.sizes));
    const stored = await page.evaluate(async () => { const cache = await caches.open('heatsafe-offline-v1'); return (await cache.keys()).map(r => new URL(r.url).pathname).sort(); });
    assert.deepEqual(stored, ['/offline.css', '/offline.html']);
    await context.setOffline(true);
    await page.reload();
    await page.getByRole('heading', { name: 'HEATSAFE is unavailable', exact: true }).waitFor();
    assert.equal(await page.getByRole('navigation').count(), 0);
    await context.setOffline(false);
    await page.getByRole('link', { name: 'Try connecting again' }).click();
    await page.getByRole('heading', { name: 'A clearer view of the heat.', exact: true }).waitFor();
    await context.close();
    console.log('Mobile checks passed: quick navigation, roles, touch targets, light appearance at 320/390/720px, refresh/error/offline, install states, manifest/icon decoding, generic offline-only cache and reconnect. APIs mocked; no OS install or live writes.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
