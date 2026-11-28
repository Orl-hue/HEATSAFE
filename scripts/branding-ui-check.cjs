// Read-only regression: no login, telemetry, settings or mail writes reach the API.
const { chromium } = require('../.tmp-ui-tools/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createInitialState } = require('../shared/initialState.cjs');
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:3000';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    fs.mkdirSync('.tmp-ui-results', { recursive: true });
    const context = await browser.newContext();
    let authenticated = false;
    let writes = 0;
    const errors = [];
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(base).origin) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      if (route.request().method() !== 'GET') { writes++; return route.abort(); }
      const body = url.pathname === '/api/me'
        ? { authenticated, ...(authenticated ? { username: 'branding-fixture', role: 'administrator' } : {}) }
        : url.pathname === '/api/state' ? createInitialState() : {};
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${base}/admin`);
    await page.getByRole('heading', { name: 'Administrator sign in', exact: true }).waitFor();
    for (const theme of ['light', 'dark']) {
      await page.evaluate(theme => document.documentElement.setAttribute('data-theme', theme), theme);
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 950 });
        const logo = page.getByRole('link', { name: 'HEATSAFE public dashboard', exact: true });
        assert.equal(await logo.isVisible(), true);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.equal(await page.locator('.login-wordmark').isVisible(), true);
        assert.equal(await page.locator('.login-brand-name').innerText(), 'HEATSAFE');
        assert.equal(await page.getByRole('button', { name: 'Sign In', exact: true }).isVisible(), true);
      }
      await page.screenshot({ path: `.tmp-ui-results/branding-login-${theme}.png`, fullPage: true });
    }
    authenticated = true;
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.reload();
    await page.getByRole('heading', { name: 'Waiting for sensor telemetry', exact: true }).waitFor();
    const logo = page.locator('.workspace-brand .brand-logo-compact');
    assert.equal(await logo.getAttribute('src'), '/app-icon-512.png');
    assert.equal(await logo.isVisible(), true);
    const manifest = JSON.parse(fs.readFileSync(require('node:path').join(__dirname, '..', 'public', 'manifest.json'), 'utf8'));
    assert.equal(manifest.theme_color, '#0033A0');
    for (const size of [192, 512]) {
      const icon = fs.readFileSync(require('node:path').join(__dirname, '..', 'public', `app-icon-${size}.png`));
      assert.equal(icon.readUInt32BE(16), size, `PWA icon width is ${size}px`);
      assert.equal(icon.readUInt32BE(20), size, `PWA icon height is ${size}px`);
      assert.equal(icon[25], 6, `PWA icon uses RGBA transparency at ${size}px`);
    }
    const alpha = await page.evaluate(async () => {
      const image = new Image();
      image.src = '/app-icon-512.png';
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      return {
        outsideShield: context.getImageData(0, 0, 1, 1).data[3],
        insideShield: context.getImageData(100, 140, 1, 1).data[3]
      };
    });
    assert.equal(alpha.outsideShield, 0);
    assert.equal(alpha.insideShield, 255);
    for (const theme of ['dark', 'light']) {
      if (theme === 'light') {
        await page.locator('#navbar-actions-toggle').click();
        await page.getByRole('button', { name: 'Switch to light theme' }).click();
      }
      await page.setViewportSize({ width: 1440, height: 950 });
      await page.waitForFunction(() => Math.abs(document.querySelector('.sidebar').getBoundingClientRect().width - 240) < 1);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const brand = page.getByRole('button', { name: 'HEATSAFE dashboard', exact: true });
      const sidebarBrand = page.locator('.sidebar .workspace-brand');
      assert.equal(await brand.locator('.workspace-wordmark').innerText(), 'HEATSAFE');
      assert.equal(await brand.locator('.workspace-wordmark').isVisible(), true);
      assert.equal(await brand.locator('.brand-logo-compact').isVisible(), true);
      await page.screenshot({ path: `.tmp-ui-results/branding-dashboard-${theme}.png`, fullPage: true });
      await page.getByRole('button', { name: 'Collapse sidebar' }).click();
      await page.waitForFunction(() => Math.abs(document.querySelector('.sidebar').getBoundingClientRect().width - 76) < 1);
      assert.equal(await brand.locator('.workspace-wordmark').isVisible(), false);
      assert.equal(await brand.locator('.brand-logo-compact').isVisible(), true);
      await page.screenshot({ path: `.tmp-ui-results/branding-collapsed-${theme}.png`, fullPage: true });
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 950 });
        const mobileBrand = page.locator('.navbar-brand-mobile');
        assert.equal(await sidebarBrand.isVisible(), false);
        assert.equal(await mobileBrand.isVisible(), true);
        assert.equal(await mobileBrand.locator('.navbar-brand-wordmark').innerText(), 'HEATSAFE');
        assert.equal(await mobileBrand.locator('.brand-logo-compact').isVisible(), true);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
      await page.screenshot({ path: `.tmp-ui-results/branding-mobile-${theme}.png`, fullPage: true });
      await page.setViewportSize({ width: 1440, height: 950 });
      await page.getByRole('button', { name: 'Expand sidebar' }).click();
      await page.getByRole('navigation').getByRole('button', { name: 'Live monitoring', exact: true }).click();
      await brand.focus();
      await page.keyboard.press('Enter');
      await page.getByRole('heading', { name: 'Waiting for sensor telemetry', exact: true }).waitFor();
    }
    assert.equal(writes, 0);
    assert.deepEqual(errors, []);
    console.log('Branding checks passed: separate HEATSAFE wordmark, transparent PWA icons, login, sidebar, collapse, keyboard navigation, two themes and 1440/390/320px layouts. No live API writes.');
    await context.close();
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
