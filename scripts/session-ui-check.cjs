// Browser-only fixtures: no real login, logout, telemetry or other API writes.
const { chromium } = require('../.tmp-ui-tools/node_modules/playwright');
const assert = require('node:assert/strict');
const { createInitialState } = require('../shared/initialState.cjs');
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:3000';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const mode of ['idle', 'renew', 'failed-renew', 'expired']) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      let renewals = 0, polls = 0;
      const writes = [], errors = [];
      await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== new URL(base).origin) return route.abort();
        if (!url.pathname.startsWith('/api/')) return route.continue();
        if (route.request().method() !== 'GET') writes.push(url.pathname);
        let status = 200, body = {};
        if (url.pathname === '/api/me') body = { authenticated: true, username: 'session-fixture', role: 'administrator', idleExpiresAt: Date.now() + 6000 };
        if (url.pathname === '/api/state') { polls++; body = createInitialState(); }
        if (url.pathname === '/api/session/activity') {
          renewals++;
          if (mode === 'expired') status = 401;
          else if (mode === 'failed-renew') status = 503;
          else body = { idleExpiresAt: Date.now() + 120000 };
        }
        return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      });
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(`${base}/admin`);
      const nav = page.getByRole('navigation', { name: 'Mobile quick navigation' });
      await nav.waitFor();
      await page.getByRole('status').filter({ hasText: 'Session ending soon' }).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      // Synthetic events and background requests must not prolong a session.
      await page.evaluate(() => window.dispatchEvent(new Event('keydown')));
      assert.equal(renewals, 0);
      if (mode !== 'idle') {
        const renewal = page.waitForResponse(r => new URL(r.url()).pathname === '/api/session/activity');
        await nav.getByRole('button', { name: 'Live', exact: true }).click();
        await renewal;
      }
      if (mode === 'renew') {
        await page.waitForTimeout(6500);
        assert.equal(await nav.isVisible(), true);
        assert.equal(renewals, 1, 'no periodic or duplicate activity renewal');
        assert.ok(polls >= 2);
      } else {
        await page.getByRole('heading', { name: 'Administrator sign in', exact: true }).waitFor({ timeout: 10000 });
        await page.getByRole('status').filter({ hasText: 'Your session ended' }).waitFor();
        assert.equal(await nav.count(), 0);
        assert.equal(renewals, mode === 'idle' ? 0 : 1);
      }
      assert.ok(writes.every(p => p === '/api/session/activity'), 'automatic expiry must not revoke other sessions or write application data');
      assert.deepEqual(errors, []);
      await context.close();
    }
    console.log('Session browser checks passed: idle polling expires, real interaction renews, synthetic events do not, failed renewal cannot extend expiry, server 401 removes protected UI without logout writes. All APIs mocked.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
