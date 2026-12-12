// Local browser verification; all API responses are fixtures, never real writes.
const { chromium } = require('../.tmp-ui-tools/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5173';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  let assertions = 0;
  const check = (value, message) => { assert.ok(value, message); assertions++; };
  try {
    fs.mkdirSync('.tmp-ui-results', { recursive: true });
    for (const width of [1440, 1024, 768, 540, 390, 320]) {
      const context = await browser.newContext({ viewport: { width, height: 1000 }, reducedMotion: 'reduce', hasTouch: width < 640, isMobile: width < 640 });
      const errors = [];
      const externalWeatherRequests = [];
      let mode = 'live';
      let heat = 39.4;
      await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.hostname === 'api.open-meteo.com') externalWeatherRequests.push(url.hostname);
        if (url.origin !== new URL(base).origin) return route.abort();
        if (!url.pathname.startsWith('/api/')) return route.continue();
        check(route.request().method() === 'GET', 'viewer must never write data');
        if (mode === 'error') return route.fulfill({ status: 503, body: '{}' });
        const now = Date.now();
        const observedAt = new Date(now - (mode === 'stale' ? 3600000 : 5000)).toISOString();
        const location = { name: "St. Mary's campus station", status: 'current', observedAt, validUntil: new Date(now + (mode === 'stale' ? -1000 : 120000)).toISOString(), temperature: 32.6, humidity: 71, heatIndex: heat };
        const readings = Array.from({ length: 80 }, (_, i) => ({ observedAt: new Date(now - (79 - i) * 600000).toISOString(), temperature: 32 + Math.sin(i / 6), humidity: 70 - Math.sin(i / 6) * 4, heatIndex: heat + Math.sin(i / 6) * 2 }));
        const body = url.pathname === '/api/public/dashboard' ? { samplingIntervalSeconds: 30, locations: mode === 'empty' ? [] : [location, { ...location, name: 'Second station', temperature: 28 }] } : url.pathname === '/api/public/history' ? { readings: mode === 'empty' ? [] : readings } : url.pathname === '/api/me' ? { authenticated: false } : {};
        await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
      });
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(base);
      await page.getByRole('heading', { name: 'Campus heat conditions.' }).waitFor();
      const locationSelect = page.locator('#hs-location');
      const selectBox = await locationSelect.boundingBox();
      const locationBox = await page.locator('.hs-location').boundingBox();
      check(selectBox.width >= 120 && selectBox.x >= locationBox.x && selectBox.x + selectBox.width <= locationBox.x + locationBox.width + 1, `location selector fits its toolbar at ${width}px`);
      check(await locationSelect.evaluate(el => getComputedStyle(el).appearance === 'none' && getComputedStyle(el).backgroundImage !== 'none'), 'location selector has a custom dropdown affordance');
      check(await page.locator('.hs-intro .hs-eyebrow').innerText() === "ST. MARY'S CAMPUS · TAGUM CITY", 'public dashboard identifies its campus and location');
      check(await page.locator('.hs-location-tag').innerText() === 'SCHOOL CAMPUS', 'public location tag is school-focused');
      check(!(await page.locator('.hs-public').innerText()).toLowerCase().includes('cdrrmo'), 'public dashboard does not present CDRRMO as its focus');
      check(await page.locator('.hs-brand-name').textContent() === 'HEATSAFE', 'public wordmark is displayed as separate text beside the icon');
      check(await page.locator('.hs-brand .brand-logo').isVisible(), 'public brand icon remains visible beside the wordmark');
      check(await page.locator('.hs-weather-context, .hs-status.hs-weather').count() === 0, 'public dashboard does not display regional weather');
      check(externalWeatherRequests.length === 0, 'public dashboard requests only sensor data');
      check(await page.locator('.hs-auto-update small').textContent() === 'Checks every 30 seconds', 'public refresh matches the saved sampling interval');
      await page.locator('canvas').first().waitFor();
      check(await page.locator('.hs-reading').allTextContents().then(values => values.some(value => value.includes('39.4'))), 'fresh reading displayed');
      check(await page.locator('.hs-public').getAttribute('data-heat-band') === 'extreme-caution', 'fresh heat index selects its matching background band');
      check(await page.locator('.hs-public').evaluate(el => getComputedStyle(el).getPropertyValue('--hs-heat-glow').trim()) === '#FB923C', 'public heat band applies its warm background tint');
      check(await page.locator('.hs-heatIndex').evaluate(el => getComputedStyle(el).backdropFilter.includes('blur(30px)')), 'public metric cards use a frosted glass blur');
      check(await page.locator('.hs-public').evaluate(el => getComputedStyle(el).getPropertyValue('--hs-card-glass').includes('42%')), 'public cards remain translucent over the heat-index backdrop');
      check(await page.locator('.hs-temperature .hs-icon-tile').evaluate(el => Number.parseFloat(getComputedStyle(el).width) <= 28 && Number(getComputedStyle(el.querySelector('svg')).opacity) <= 0.8), 'metric card icons stay small and subdued');
      check(await page.locator('.hs-periods').evaluate(el => getComputedStyle(el).borderRadius === '999px' && getComputedStyle(el).backdropFilter.includes('blur(24px)')), 'time-range control uses a frosted capsule');
      check(await page.locator('.hs-periods button.active').evaluate(el => getComputedStyle(el).borderRadius === '999px'), 'selected time range uses a rounded blue pill');
      if (width >= 1024) check(await page.locator('.hs-desktop-nav a.active').evaluate(el => getComputedStyle(el).borderRadius === '14px' && getComputedStyle(el).boxShadow.includes('inset')), 'active desktop navigation uses a rounded blue glass pill');
      check(await page.locator('.hs-public').evaluate(el => getComputedStyle(el).colorScheme) === 'light', 'public view uses the fixed light color scheme');
      const heatSceneColor = await page.locator('.hs-public').evaluate(el => getComputedStyle(el).backgroundColor);
      check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no page overflow at ${width}`);
      if (width < 640) {
        const quick = page.getByRole('navigation', { name: 'Quick navigation', exact: true });
        for (const height of [400, 568, 844]) for (const reducedMotion of ['reduce', 'no-preference']) {
          await page.setViewportSize({ width, height });
          await page.emulateMedia({ reducedMotion });
          for (const origin of ['Dashboard', 'History', 'About']) {
            await quick.getByRole('link', { name: origin, exact: true }).tap();
            await page.waitForTimeout(200);
            await quick.getByRole('link', { name: 'Status', exact: true }).tap();
            // Let scroll tracking settle: the first tap must keep Status selected.
            await page.waitForTimeout(200);
            check(await quick.getByRole('link', { name: 'Status', exact: true }).getAttribute('aria-current') === 'location', `Status stays selected after one tap from ${origin} at ${width}x${height}/${reducedMotion}`);
            check(new URL(page.url()).hash === '#status', 'the first Status tap navigates to its own anchor');
            const panel = await page.locator('#status').boundingBox();
            const header = await page.locator('.hs-header').boundingBox();
            const bottom = await quick.boundingBox();
            check(panel.y >= header.y + header.height && panel.y + panel.height <= bottom.y, `Status panel is fully visible after one tap at ${width}`);
          }
        }
        // A layout change above the destination must not send selection to History.
        await page.evaluate(() => {
          document.documentElement.style.overflowAnchor = 'none';
          const spacer = document.createElement('div');
          spacer.id = 'navigation-layout-fixture';
          spacer.style.height = '360px';
          document.getElementById('status').before(spacer);
        });
        await quick.getByRole('link', { name: 'Status', exact: true }).tap();
        await page.waitForTimeout(200);
        await page.evaluate(() => document.getElementById('navigation-layout-fixture').remove());
        await page.waitForTimeout(200);
        check(await quick.getByRole('link', { name: 'Status', exact: true }).getAttribute('aria-current') === 'location', 'Status selection survives content resizing');
        check(await page.locator('#status').evaluate(el => Math.abs(el.getBoundingClientRect().top - document.querySelector('.hs-header').getBoundingClientRect().bottom - 16) < 2), 'Status remains aligned below the sticky header');
        await page.mouse.wheel(0, 400);
        await page.waitForFunction(() => document.querySelector('.hs-bottom-nav a[href="#history"]')?.getAttribute('aria-current') === 'location');
        check(true, 'manual scrolling releases the clicked destination and selects History');
        await quick.getByRole('link', { name: 'Status', exact: true }).focus();
        await page.keyboard.press('Enter');
        await page.waitForTimeout(200);
        check(await quick.getByRole('link', { name: 'Status', exact: true }).getAttribute('aria-current') === 'location', 'Enter opens Status on the first activation, including an unchanged hash');
        await page.evaluate(() => document.documentElement.style.overflowAnchor = '');
        await page.setViewportSize({ width, height: 1000 });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await quick.getByRole('link', { name: 'Dashboard', exact: true }).tap();
      }
      await page.getByRole('button', { name: '1 Hour', exact: true }).click();
      check(await page.getByRole('button', { name: '1 Hour', exact: true }).getAttribute('aria-pressed') === 'true', 'period selected');
      check(await page.getByRole('button', { name: '1 Hour', exact: true }).evaluate(el => getComputedStyle(el).color) === 'rgb(37, 99, 235)', 'selected period control uses blue');
      await page.getByRole('button', { name: 'View readings', exact: true }).click();
      check(await page.locator('tbody tr').count() > 1, 'accessible history table has observations');
      check(await page.locator('.hs-table-wrap').evaluate(el => getComputedStyle(el).backdropFilter.includes('blur(30px)')), 'history table uses a frosted glass surface');
      await page.getByRole('button', { name: '7 Days', exact: true }).click();
      check(await page.locator('tbody tr').count() === 80, 'longer period includes older samples');
      await page.getByRole('button', { name: 'Hide readings', exact: true }).click();
      await page.getByRole('button', { name: '6 Hours', exact: true }).click();
      if (width < 1024) {
        await page.getByRole('button', { name: 'Open navigation' }).click();
        check(await page.getByRole('navigation', { name: 'Mobile navigation' }).isVisible(), 'menu opens');
        await page.keyboard.press('Escape');
        check(await page.getByRole('button', { name: 'Open navigation' }).getAttribute('aria-expanded') === 'false', 'Escape closes menu');
      }
      await page.getByRole('combobox', { name: 'Monitoring location' }).selectOption('1');
      await page.waitForFunction(() => document.querySelector('.hs-temperature .hs-reading')?.textContent.includes('28.0'));
      await page.getByRole('combobox', { name: 'Monitoring location' }).selectOption('0');
      await page.waitForFunction(() => document.querySelector('.hs-temperature .hs-reading')?.textContent.includes('32.6'));
      check(true, 'station selection updates measurements');
      await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
      await page.screenshot({ path: `.tmp-ui-results/public-${width}.png`, fullPage: true });
      if (width === 390) {
        const heatBox = await page.locator('.hs-heatIndex').boundingBox();
        const tempBox = await page.locator('.hs-temperature').boundingBox();
        check(heatBox.y < tempBox.y, 'mobile prioritizes heat index');
        await page.locator('canvas').first().tap({ position: { x: 150, y: 100 } });
      }
      if (width === 1440) {
        heat = 43.2;
        await page.reload();
        await page.getByRole('alert').filter({ hasText: 'High heat index' }).waitFor();
        check(true, 'danger alert is visible');
        mode = 'stale'; await page.reload();
        await page.locator('.hs-station-status .hs-mini-badge').filter({ hasText: 'UNAVAILABLE' }).waitFor();
        check((await page.locator('.hs-reading').allTextContents()).every(value => value.includes('—')), 'stale values are masked');
        check(await page.locator('.hs-public').getAttribute('data-heat-band') === 'unavailable', 'stale heat index restores the neutral background');
        check(await page.locator('.hs-public').evaluate(el => getComputedStyle(el).getPropertyValue('--hs-heat-glow').trim()) === '#CBD5E1', 'stale public readings restore the neutral scene');
        check(await page.locator('.hs-public').evaluate((el, previousColor) => getComputedStyle(el).backgroundColor !== previousColor, heatSceneColor), 'stale readings switch the public background from hot to neutral');
        mode = 'error'; await page.reload();
        await page.getByRole('alert').filter({ hasText: 'Connection interrupted' }).waitFor();
        check((await page.locator('.hs-reading').allTextContents()).every(value => value.includes('—')), 'error values are masked');
        check(await page.locator('.hs-public').getAttribute('data-heat-band') === 'unavailable', 'disconnected readings restore the neutral background');
        mode = 'live'; await page.getByRole('button', { name: 'Retry' }).evaluate(button => button.click());
        await page.locator('.hs-station-status .hs-mini-badge.connected').waitFor(); check(true, 'retry recovers');
        mode = 'empty'; await page.reload();
        await page.getByRole('heading', { name: 'No current reading' }).waitFor();
        check((await page.locator('.hs-reading').allTextContents()).every(value => value.includes('—')), 'empty system never invents measurements');
        check(await page.locator('.hs-public').getAttribute('data-heat-band') === 'unavailable', 'missing readings keep the neutral background');
      }
      check(await page.getByRole('button', { name: 'Explore demo' }).count() === 0, 'public dashboard has no demo control');
      if (width === 1440) {
        mode = 'live';
        await page.goto(`${base}/admin`);
        await page.getByRole('heading', { name: 'Administrator sign in', exact: true }).waitFor();
        check(await page.getByLabel('Username', { exact: true }).isVisible(), 'lazy administrator workspace still opens');
      }
      check(errors.length === 0, `no page errors: ${errors.join('; ')}`);
      await context.close();
    }
    console.log(`Public dashboard: ${assertions} assertions passed across six widths, three mobile heights, and both motion preferences.`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
