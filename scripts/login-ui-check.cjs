// All API calls are intercepted. Never sends credentials or mutations to a real backend.
const { chromium } = require('../.tmp-ui-tools/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createInitialState } = require('../shared/initialState.cjs');
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5173';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    fs.mkdirSync('.tmp-ui-results', { recursive: true });
    const context = await browser.newContext();
    let mode = 'invalid', attempts = 0, submitted, release;
    const errors = [];
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(base).origin) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      let body = {}, status = 200;
      if (url.pathname === '/api/me') {
        if (mode === 'session-timeout') await new Promise(resolve => { release = resolve; });
        body = { authenticated: false };
      } else if (url.pathname === '/api/login') {
        attempts++;
        submitted = route.request().postDataJSON();
        if (mode === 'timeout') await new Promise(resolve => { release = resolve; });
        if (mode === 'network') return route.abort();
        if (mode === 'invalid' || mode === 'timeout') { status = 401; body = { error: 'Invalid username or password' }; }
        if (mode === 'rate') status = 429;
        if (mode === 'server') status = 503;
        if (mode === 'success') body = { username: 'login-fixture', role: 'administrator' };
        if (mode === 'unauthorized-role') body = { username: 'login-fixture', role: 'viewer' };
      } else if (url.pathname === '/api/state') body = createInitialState();
      else if (route.request().method() !== 'GET') throw new Error('Unexpected write');
      await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${base}/admin`);
    const heading = page.getByRole('heading', { name: 'Administrator sign in', exact: true });
    await heading.waitFor();
    const user = page.getByLabel('Username', { exact: true });
    const password = page.getByLabel('Password', { exact: true });
    const submit = page.getByRole('button', { name: 'Sign In', exact: true });
    const publicDashboard = page.getByRole('link', { name: 'View public dashboard', exact: true });
    assert.equal(await heading.evaluate(el => getComputedStyle(el).textAlign), 'center');
    assert.equal(await submit.evaluate(el => getComputedStyle(el).justifyContent), 'center');
    assert.match(await submit.evaluate(el => getComputedStyle(el).backgroundImage), /rgb\(29, 78, 216\).*rgb\(59, 130, 246\)/, 'sign-in action uses a blue gradient');
    assert.equal(await submit.locator('svg').count(), 0);
    assert.equal(await publicDashboard.evaluate(el => getComputedStyle(el).textAlign), 'center');
    assert.equal(await publicDashboard.locator('svg').count(), 0);
    for (const field of [user, password]) {
      await field.focus();
      assert.equal(await field.evaluate(el => getComputedStyle(el).outlineStyle), 'none');
      assert.notEqual(await field.evaluate(el => getComputedStyle(el.closest('.login-input-wrap')).boxShadow), 'none');
    }
    await submit.click();
    assert.equal(attempts, 0);
    assert.equal(await user.evaluate(el => el === document.activeElement), true);
    await user.fill('  login-fixture  ');
    await submit.click();
    assert.equal(attempts, 0);
    assert.equal(await password.evaluate(el => el === document.activeElement), true);
    await password.fill(' mock-only-password ');
    const showPassword = page.getByRole('button', { name: 'Show password' });
    const eyeIcons = page.locator('.login-password-icon');
    assert.equal(await eyeIcons.count(), 2);
    const iconCenters = await Promise.all([0, 1].map(async index => {
      const bounds = await eyeIcons.nth(index).boundingBox();
      return bounds.x + bounds.width / 2;
    }));
    assert.ok(Math.abs(iconCenters[0] - iconCenters[1]) < 0.1);
    await showPassword.click();
    assert.equal(await password.getAttribute('type'), 'text');
    assert.equal(await page.getByRole('button', { name: 'Hide password' }).getAttribute('aria-pressed'), 'true');
    assert.equal(await eyeIcons.nth(0).evaluate(el => el.classList.contains('is-active')), false);
    assert.equal(await eyeIcons.nth(1).evaluate(el => el.classList.contains('is-active')), true);
    assert.match(await eyeIcons.nth(1).evaluate(el => getComputedStyle(el).transitionProperty), /opacity/);
    await page.getByRole('button', { name: 'Hide password' }).click();
    assert.equal(await eyeIcons.nth(0).evaluate(el => el.classList.contains('is-active')), true);
    assert.equal(await eyeIcons.nth(1).evaluate(el => el.classList.contains('is-active')), false);
    for (const theme of ['light']) {
      await page.evaluate(theme => document.documentElement.setAttribute('data-theme', theme), theme);
      for (const [width, height] of [[1440, 950], [768, 1024], [390, 844], [320, 568], [740, 360]]) {
        await page.setViewportSize({ width, height });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.ok(await page.locator('.login-card').evaluate(el => el.getBoundingClientRect().top + scrollY >= 0));
        assert.ok(await password.evaluate(el => parseFloat(getComputedStyle(el).paddingRight) >= 50));
        const cardBounds = await page.locator('.login-card').boundingBox();
        for (const element of [heading, submit]) {
          const bounds = await element.boundingBox();
          assert.ok(Math.abs(bounds.x + bounds.width / 2 - cardBounds.x - cardBounds.width / 2) < 1, `${await element.innerText()} stays centered at ${width}px`);
        }
        if (await publicDashboard.isVisible()) {
          const bounds = await publicDashboard.boundingBox();
          assert.ok(Math.abs(bounds.x + bounds.width / 2 - cardBounds.x - cardBounds.width / 2) < 1, `public dashboard link stays centered at ${width}px`);
        }
        assert.ok((await page.getByRole('button', { name: 'Show password' }).boundingBox()).height >= 44);
        await submit.scrollIntoViewIfNeeded();
        assert.equal(await submit.isVisible(), true);
        await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
        await page.screenshot({ path: `.tmp-ui-results/login-${theme}-${width}.png`, fullPage: true });
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: `.tmp-ui-results/login-fixed-${theme}.png`, fullPage: true });
    }
    for (const [scenario, message] of [
      ['invalid', 'Invalid username or password'], ['rate', 'Too many sign-in attempts'],
      ['server', 'sign-in service is unavailable'], ['network', 'Cannot reach HEATSAFE'],
      ['unauthorized-role', 'Administrator access is required'],
      ['malformed', 'Unable to verify sign-in'], ['timeout', 'Sign-in timed out'],
    ]) {
      mode = scenario;
      const before = attempts;
      await submit.click();
      if (mode === 'timeout') {
        await page.getByRole('button', { name: 'Signing in' }).waitFor();
        await page.locator('form').evaluate(el => { el.requestSubmit(); el.requestSubmit(); });
        assert.equal(await user.getAttribute('readonly'), '');
        await page.emulateMedia({ reducedMotion: 'reduce' });
        assert.equal(await page.locator('.login-spinner').evaluate(el => getComputedStyle(el).animationName), 'none');
        assert.equal(await page.locator('.login-password-icon').first().evaluate(el => getComputedStyle(el).transitionDuration), '0s');
      }
      await page.getByRole('alert').filter({ hasText: message }).waitFor({ timeout: 15000 });
      assert.equal(attempts, before + 1);
      assert.deepEqual(submitted, { username: 'login-fixture', password: ' mock-only-password ' });
      assert.equal(await submit.isEnabled(), true);
      if (mode === 'timeout') release();
    }
    mode = 'success';
    await submit.click();
    await page.getByRole('heading', { name: 'Waiting for sensor telemetry', exact: true }).waitFor();
    mode = 'session-timeout';
    await page.reload();
    await page.getByRole('heading', { name: 'Checking your session' }).waitFor();
    await heading.waitFor({ timeout: 15000 });
    release();
    assert.equal(await page.title(), "Administrator sign in | HEATSAFE · St. Mary's College of Tagum Inc.");
    assert.deepEqual(errors, []);
    await context.close();
    console.log('Login checks passed: responsive light appearance, validation/focus, password toggle, duplicate prevention, API errors, timeouts/retry and successful dashboard transition. All APIs mocked.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
