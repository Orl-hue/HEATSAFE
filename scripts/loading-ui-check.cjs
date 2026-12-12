// Login and all API responses are mocked; no credentials or writes reach the server.
const { chromium } = require('../.tmp-ui-tools/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createInitialState } = require('../shared/initialState.cjs');
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:3000';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    fs.mkdirSync('.tmp-ui-results', { recursive: true });
    // Hold both startup stages so a fast local server cannot hide regressions.
    const startup = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'no-preference' });
    let releaseWorkspace, releaseSession;
    const workspaceGate = new Promise(resolve => { releaseWorkspace = resolve; });
    const sessionGate = new Promise(resolve => { releaseSession = resolve; });
    await startup.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(base).origin) return route.abort();
      if (/\/src\/AdminApp\.jsx$|\/assets\/AdminApp-[^/]+\.js$/.test(url.pathname)) await workspaceGate;
      if (url.pathname === '/api/me') {
        await sessionGate;
        return route.fulfill({ contentType: 'application/json', body: '{"authenticated":false}' });
      }
      if (url.pathname.startsWith('/api/')) return route.abort();
      return route.continue();
    });
    const startupPage = await startup.newPage();
    await startupPage.goto(`${base}/admin`, { waitUntil: 'domcontentloaded' });
    await startupPage.getByRole('heading', { name: 'Opening your workspace…', exact: true }).waitFor();
    assert.equal(await startupPage.locator('html').getAttribute('data-theme'), 'light');
    assert.equal(await startupPage.locator('.loading-brand').innerText(), 'HEATSAFE');
    const loadingSurface = startupPage.locator('.loading-content');
    assert.equal(await loadingSurface.evaluate(el => getComputedStyle(el).borderStyle), 'none');
    assert.equal(await loadingSurface.evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');
    assert.equal(await loadingSurface.evaluate(el => getComputedStyle(el).boxShadow), 'none');
    assert.equal(await loadingSurface.evaluate(el => getComputedStyle(el).backdropFilter), 'none');
    assert.ok(await loadingSurface.evaluate(el => el.getAnimations().some(animation => ['pending', 'running'].includes(animation.playState))), 'loading content fades and scales in');
    assert.equal(await startupPage.locator('.loading-spinner').count(), 0);
    releaseWorkspace();
    await startupPage.getByRole('heading', { name: 'Checking your session…', exact: true }).waitFor();
    assert.equal(await startupPage.locator('.loading-brand').isVisible(), true);
    assert.equal(await startupPage.getByRole('status').evaluate(el => el.closest('[aria-busy="true"]') === null), true);
    assert.equal(await startupPage.getByRole('navigation', { name: 'Primary navigation' }).count(), 0);
    releaseSession();
    await startupPage.getByRole('heading', { name: 'Administrator sign in', exact: true }).waitFor();
    await startup.close();

    for (const scenario of ['success', 'error', 'timeout', 'expired']) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
      let authenticated = false;
      let validLogin = false;
      let mode = scenario;
      let release;
      const gate = new Promise(resolve => { release = resolve; });
      const writes = [];
      const errors = [];
      await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== new URL(base).origin) return route.abort();
        if (!url.pathname.startsWith('/api/')) return route.continue();
        const isWrite = route.request().method() !== 'GET';
        if (isWrite) writes.push(url.pathname);
        let body = {}, status = 200;
        if (url.pathname === '/api/me') body = { authenticated, ...(authenticated ? { username: 'loading-fixture', role: 'administrator' } : {}) };
        if (url.pathname === '/api/login') {
          if (!validLogin) { status = 401; body = { error: 'Mocked invalid credentials' }; }
          else { authenticated = true; body = { ok: true, username: 'loading-fixture', role: 'administrator' }; }
        }
        if (url.pathname === '/api/logout') { authenticated = false; body = { ok: true }; }
        if (url.pathname === '/api/state') {
          if (mode === 'success' || mode === 'timeout') await gate;
          if (mode === 'error') { status = 503; body = { error: 'Mocked offline server' }; }
          else if (mode === 'expired') { status = 401; body = { error: 'Session expired' }; }
          else body = createInitialState();
        }
        await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
      });
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(`${base}/admin`);
      await page.getByRole('heading', { name: 'Administrator sign in', exact: true }).waitFor();
      await page.getByLabel('Username', { exact: true }).fill('loading-fixture');
      await page.getByLabel('Password', { exact: true }).fill('mock-only-password');
      await page.getByRole('button', { name: 'Sign In', exact: true }).click();
      await page.getByRole('alert').filter({ hasText: 'Mocked invalid credentials' }).waitFor();
      assert.equal(await page.getByRole('heading', { name: 'Opening your dashboard…', exact: true }).count(), 0);
      validLogin = true;
      await page.getByRole('button', { name: 'Sign In', exact: true }).click();
      const loader = page.getByRole('heading', { name: 'Opening your dashboard…', exact: true });
      const nav = page.getByRole('navigation', { name: 'Primary navigation' });
      if (scenario === 'expired') {
        await page.getByRole('heading', { name: 'Administrator sign in', exact: true }).waitFor();
        assert.equal(await nav.count(), 0);
        assert.equal(await loader.count(), 0);
        assert.ok(!writes.includes('/api/logout'), 'server expiry clears local access without revoking other sessions');
      } else if (scenario === 'success') {
        await loader.waitFor();
        assert.equal(await page.locator('html').getAttribute('data-theme'), 'light', 'fixed light appearance is ready before the dashboard mounts');
        assert.equal(await nav.count(), 0);
        assert.equal(await page.locator('.loading-brand .brand-logo').isVisible(), true);
        assert.equal(await page.locator('.loading-wordmark').innerText(), 'HEATSAFE');
        assert.equal(await page.locator('.loading-spinner').count(), 0);
        const orbitStyle = await page.locator('.loading-orbit').evaluate(el => {
          const style = getComputedStyle(el);
          return { animationName: style.animationName, animationTimingFunction: style.animationTimingFunction };
        });
        assert.deepEqual(orbitStyle.animationName.split(',').map(name => name.trim()), ['loading-orbit-spin', 'loading-orbit-pulse']);
        assert.deepEqual(orbitStyle.animationTimingFunction.split(',').map(timing => timing.trim()), ['linear', 'ease-in-out']);
        const orbitBounds = await page.locator('.loading-orbit').boundingBox();
        const lockupBounds = await page.locator('.loading-brand').boundingBox();
        const screenBounds = await page.locator('.loading-screen').boundingBox();
        assert.ok(lockupBounds.x > orbitBounds.x && lockupBounds.y > orbitBounds.y);
        assert.ok(lockupBounds.x + lockupBounds.width < orbitBounds.x + orbitBounds.width);
        assert.ok(lockupBounds.y + lockupBounds.height < orbitBounds.y + orbitBounds.height);
        assert.ok(Math.abs(orbitBounds.x + orbitBounds.width / 2 - screenBounds.x - screenBounds.width / 2) < 1);
        assert.ok(Math.abs(orbitBounds.y + orbitBounds.height / 2 - screenBounds.y - screenBounds.height / 2) < 1);
        assert.equal(await page.getByRole('main').getAttribute('aria-busy'), 'true');
        for (const theme of ['light']) {
          await page.evaluate(theme => document.documentElement.setAttribute('data-theme', theme), theme);
          for (const width of [1440, 390, 320]) {
            await page.setViewportSize({ width, height: 950 });
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
            assert.equal(await loader.isVisible(), true);
          }
          await page.setViewportSize({ width: 1440, height: 950 });
          await page.screenshot({ path: `.tmp-ui-results/loading-${theme}-desktop.png`, fullPage: true });
        }
        await page.setViewportSize({ width: 320, height: 568 });
        await page.locator('.loading-content').evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
        const beforeHint = await page.locator('.loading-brand').boundingBox();
        await page.getByRole('status').filter({ hasText: 'This is taking longer than usual.' }).waitFor({ timeout: 7000 });
        const afterHint = await page.locator('.loading-brand').boundingBox();
        assert.deepEqual(afterHint, beforeHint, 'slow-loading feedback does not move the logo');
        assert.ok((await page.getByRole('status').textContent()).includes('This is taking longer than usual.'));
        await page.setViewportSize({ width: 667, height: 320 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        const logo = await page.locator('.loading-brand').boundingBox();
        assert.ok(logo.y >= 0, 'logo remains reachable in short landscape viewports');
        await page.setViewportSize({ width: 390, height: 844 });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        assert.equal(await page.locator('.loading-brand .brand-logo').evaluate(el => getComputedStyle(el).animationName), 'none');
        assert.equal(await page.locator('.loading-mark').evaluate(el => getComputedStyle(el, '::after').animationName), 'none');
        assert.equal(await page.locator('.loading-screen').evaluate(el => getComputedStyle(el, '::after').animationName), 'none');
        assert.equal(await page.locator('.loading-orbit').evaluate(el => getComputedStyle(el).animationName), 'none');
        assert.equal(await page.locator('.loading-wordmark').evaluate(el => getComputedStyle(el).animationName), 'none');
        await page.screenshot({ path: '.tmp-ui-results/post-login-loading-mobile.png', fullPage: true });
        release();
        await page.locator('#primary-navigation').waitFor({ state: 'attached' });
        await page.getByRole('heading', { name: 'Waiting for sensor telemetry', exact: true }).waitFor();
        assert.equal(await loader.count(), 0, 'no sensor is not a dashboard-loading failure');
        // Background polls must preserve the page, rather than showing the splash again.
        await page.getByRole('navigation', { name: 'Mobile quick navigation' }).getByRole('button', { name: 'Live', exact: true }).click();
        mode = 'error';
        await page.waitForResponse(r => new URL(r.url()).pathname === '/api/state' && r.status() === 503);
        assert.equal(await page.getByRole('heading', { name: 'Live monitoring', exact: true }).isVisible(), true);
        assert.equal(await loader.count(), 0);
      } else {
        if (scenario === 'timeout') await loader.waitFor();
        const warning = page.getByRole('alert').filter({ hasText: 'Monitoring data could not be loaded' });
        await warning.waitFor({ timeout: 20000 });
        assert.equal(await nav.isVisible(), true);
        assert.equal(await loader.count(), 0);
        mode = 'recovered';
        release();
        await warning.waitFor({ state: 'hidden', timeout: 15000 });
        assert.equal(await loader.count(), 0);
      }
      assert.deepEqual(errors, []);
      assert.ok(writes.every(path => ['/api/login', '/api/logout'].includes(path)));
      await context.close();
    }
    console.log('Loading checks passed: workspace/session startup, fixed light appearance, live announcements, stable slow-loading feedback, successful/failed login, delayed data, empty sensors, background refresh, server errors, 10-second timeout, recovery, expired session, reduced motion and desktop/mobile/landscape layouts. All APIs mocked.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
