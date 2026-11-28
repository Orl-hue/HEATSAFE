// All API responses are fixtures; no production sessions or writes are used.
const { chromium } = require('../.tmp-ui-tools/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createInitialState } = require('../shared/initialState.cjs');
const { createInitialConfig } = require('../shared/initialConfig');
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5179';
const pages = [
  ['Dashboard', 'Monitoring overview'], ['Live monitoring', 'Live monitoring'],
  ['Heat map', 'Heat map'], ['Safety forecast', 'Safety forecast'],
  ['Historical analytics', 'Historical analytics'], ['Sensor nodes', 'Sensor nodes'],
  ['Alerts', 'Alert center'], ['Reports', 'Reports'], ['Settings', 'Settings'],
  ['Administration', 'Administration'],
];
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
    const state = createInitialState();
    state.nodes = [{ id: 'HS-01', name: 'Test site', status: 'offline', lastSeen: new Date().toISOString(), hi: 37.4, temp: 31.9, hum: 62, batt: 0, cat: 'caution', riskCategory: 'extreme-caution' }];
    let logoutCalls = 0;
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(base).origin) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const respond = json => route.fulfill({ json });
      if (url.pathname === '/api/logout') { logoutCalls++; return respond({ ok: true }); }
      assert.equal(route.request().method(), 'GET', 'No unexpected mutations');
      if (url.pathname === '/api/me') return respond({ authenticated: true, username: 'nav-test', role: 'administrator' });
      if (url.pathname === '/api/state') return respond(state);
      if (url.pathname === '/api/settings') return respond(createInitialConfig());
      if (url.pathname === '/api/users') return respond({ users: [] });
      if (url.pathname === '/api/audit') return respond({ events: [] });
      if (url.pathname === '/api/incidents') return respond({ incidents: [] });
      return respond({});
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${base}/admin`);
    const primary = page.locator('#primary-navigation');
    const quick = page.getByRole('navigation', { name: 'Mobile quick navigation', exact: true });
    const toggle = page.locator('#all-pages-toggle');
    const actionMenu = page.locator('#navbar-actions-toggle');
    const accountControl = page.locator('.navbar .staff-identity');
    const chooseAction = async name => {
      await actionMenu.click();
      await page.getByRole('button', { name, exact: true }).click();
    };
    await primary.waitFor({ state: 'attached' });
    // Arrow keys move focus only; activating a destination retains the normal guard.
    const dashboardButton = primary.getByRole('button', { name: 'Dashboard', exact: true });
    await dashboardButton.focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await primary.getByRole('button', { name: 'Live monitoring', exact: true }).evaluate(el => el === document.activeElement), true);
    assert.ok(page.url().endsWith('/admin/dashboard'));
    await page.keyboard.press('End');
    assert.equal(await primary.getByRole('button', { name: 'Administration', exact: true }).evaluate(el => el === document.activeElement), true);
    await page.keyboard.press('ArrowDown');
    assert.equal(await dashboardButton.evaluate(el => el === document.activeElement), true);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Home');
    assert.equal(await dashboardButton.evaluate(el => el === document.activeElement), true);
    const nodeSearch = page.getByRole('textbox', { name: 'Search sensor nodes', exact: true });
    for (const shortcut of ['Control+k', 'Meta+k']) {
      await dashboardButton.focus();
      await page.keyboard.press(shortcut);
      assert.equal(await nodeSearch.evaluate(el => el === document.activeElement), true);
      assert.equal(await nodeSearch.evaluate(el => getComputedStyle(el).outlineStyle), 'none');
      assert.notEqual(await page.locator('.navbar .search').evaluate(el => getComputedStyle(el).boxShadow), 'none');
    }
    await nodeSearch.fill('HS-01');
    await nodeSearch.press('Escape');
    assert.equal(await nodeSearch.getAttribute('aria-expanded'), 'false');
    await nodeSearch.press('ArrowDown');
    const nodeResult = page.locator('#node-search-results').getByRole('button');
    await nodeResult.waitFor({ state: 'visible' });
    await nodeResult.evaluate(el => new Promise(resolve => requestAnimationFrame(resolve)));
    assert.equal(await nodeResult.evaluate(el => el === document.activeElement), true);
    await nodeResult.press('ArrowUp');
    assert.equal(await nodeSearch.evaluate(el => el === document.activeElement), true);
    await nodeSearch.press('ArrowUp');
    await nodeResult.press('Escape');
    assert.equal(await nodeSearch.getAttribute('aria-expanded'), 'false');
    await page.getByRole('button', { name: 'Clear node search', exact: true }).click();
    assert.equal(await nodeSearch.inputValue(), '');
    assert.equal(await nodeSearch.evaluate(el => el === document.activeElement), true);
    await page.setViewportSize({ width: 1440, height: 900 });
    fs.mkdirSync('.tmp-ui-results', { recursive: true });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    for (const theme of ['dark', 'light']) {
      await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
      await dashboardButton.hover();
      await page.waitForTimeout(350);
      assert.notEqual(await dashboardButton.evaluate(el => getComputedStyle(el).transform), 'none');
      await page.screenshot({ path: `.tmp-ui-results/navigation-desktop-${theme}.png` });
    }
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await dashboardButton.evaluate(el => getComputedStyle(el).transform), 'none');
    assert.equal(await dashboardButton.locator('svg').evaluate(el => getComputedStyle(el).animationName), 'none');
    await page.evaluate(() => document.documentElement.dataset.theme = 'dark');
    for (const width of [320, 390, 480, 720, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await accountControl.isVisible(), width > 720, `admin identity visibility at ${width}px`);
      assert.equal(await actionMenu.locator('.nav-menu-icon').isVisible(), true, `hamburger visibility at ${width}px`);
      if (width <= 720) {
        const mobileBrand = await page.locator('.navbar-brand-mobile').boundingBox();
        const layout = await page.locator('.nav-right').evaluate(el => ({
          right: el.getBoundingClientRect().right,
          left: el.getBoundingClientRect().left,
          controls: ['.nav-public-link', '.nav-actions-menu'].map(selector => {
            const box = el.querySelector(selector).getBoundingClientRect();
            return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
          })
        }));
        const controls = layout.controls;
        const mobileHeader = await page.locator('.navbar').boundingBox();
        const refreshButton = await page.locator('.operational-strip .mobile-refresh button').boundingBox();
        assert.ok(mobileHeader.height <= 125, `mobile header stays compact at ${width}px`);
        assert.equal(await page.locator('.navbar .nav-clock').isVisible(), false, `desktop clock is hidden on mobile at ${width}px`);
        assert.ok(refreshButton && refreshButton.height >= 44 && refreshButton.width >= 44, `refresh remains a touch-sized control at ${width}px`);
        assert.ok(controls[0].left < controls[1].left, `header actions stay in order at ${width}px`);
        assert.ok(controls.every(box => box.left >= 0 && box.right <= width && Math.abs(box.top - controls[0].top) < 3), `Public view and quick actions share the right-aligned header row at ${width}px: ${JSON.stringify(controls)}`);
        assert.ok(Math.abs(controls[1].right - layout.right) < 2, `header actions are aligned to the right at ${width}px`);
        const brandCenter = mobileBrand.y + mobileBrand.height / 2;
        const actionsCenter = (controls[0].top + controls[0].bottom) / 2;
        assert.ok(Math.abs(brandCenter - actionsCenter) < 2 && mobileBrand.x + mobileBrand.width < layout.left, `mobile brand and header actions share one row without overlap at ${width}px: ${JSON.stringify({ mobileBrand, layout, brandCenter, actionsCenter })}`);
      }
      for (const [label, heading] of pages) {
        if (width <= 720) {
          const scrollYBeforeOpen = await page.evaluate(() => window.scrollY);
          await toggle.click();
          assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
          assert.equal(await primary.evaluate(nav => getComputedStyle(nav).position), 'fixed', `All pages opens as an overlay at ${width}px`);
          assert.equal(await page.evaluate(() => window.scrollY), scrollYBeforeOpen, `All pages does not shift the page at ${width}px`);
          const allPagesBounds = await primary.boundingBox();
          const quickNavBounds = await quick.boundingBox();
          assert.ok(quickNavBounds.height <= 68, `mobile quick navigation stays compact at ${width}px`);
          assert.ok(
            allPagesBounds.y + allPagesBounds.height <= quickNavBounds.y,
            `All pages panel sits above bottom navigation at ${width}px`
          );
          const boxes = await primary.getByRole('button').evaluateAll(buttons => buttons.map(button => {
            const r = button.getBoundingClientRect();
            return { left: r.left, right: r.right, height: r.height };
          }));
          assert.equal(boxes.length, 10);
          assert.ok(boxes.every(r => r.left >= 0 && r.right <= width && r.height >= 44), `All pages fit at ${width}`);
          assert.equal(await primary.evaluate(nav => nav.scrollWidth <= nav.clientWidth), true);
          if (width <= 359) {
            assert.equal(
              await primary.evaluate(nav => getComputedStyle(nav).gridTemplateColumns.split(' ').length),
              1,
              `All pages uses one column on narrow screens at ${width}px`
            );
          }
        }
        await primary.getByRole('button', { name: label, exact: true }).click();
        await page.getByRole('heading', { name: heading, exact: true }).waitFor();
        assert.equal(await primary.getByRole('button', { name: label, exact: true, includeHidden: true }).getAttribute('aria-current'), 'page');
        assert.equal(await primary.locator('[aria-current="page"]').count(), 1);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${label} overflow at ${width}`);
        if (width <= 720) assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      }
      if (width <= 720) {
        for (const [label, heading] of [['Home', 'Monitoring overview'], ['Live', 'Live monitoring'], ['Alerts', 'Alert center'], ['Settings', 'Settings']]) {
          const button = quick.getByRole('button', { name: label, exact: true });
          await button.click();
          await page.getByRole('heading', { name: heading, exact: true }).waitFor();
          assert.equal(await button.getAttribute('aria-current'), 'page');
          assert.ok((await button.boundingBox()).height >= 44);
        }
        await toggle.click();
        await page.keyboard.press('Escape');
        assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
        assert.equal(await toggle.evaluate(el => el === document.activeElement), true);
        await page.keyboard.press('Home');
        assert.equal(await quick.getByRole('button', { name: 'Home', exact: true }).evaluate(el => el === document.activeElement), true);
        await page.keyboard.press('ArrowLeft');
        assert.equal(await toggle.evaluate(el => el === document.activeElement), true);
      } else assert.equal(await quick.isVisible(), false);
    }
    const desktopControlPositions = await page.locator('.nav-right').evaluate(el =>
      ['.nav-public-link', '.staff-identity', '.nav-actions-menu']
        .map(selector => el.querySelector(selector).getBoundingClientRect().left)
    );
    assert.ok(
      desktopControlPositions[0] < desktopControlPositions[1] && desktopControlPositions[1] < desktopControlPositions[2],
      `desktop header order is Public view, account, quick actions: ${desktopControlPositions}`
    );
    await actionMenu.click();
    assert.equal(await actionMenu.getAttribute('aria-expanded'), 'true');
    assert.equal(await actionMenu.locator('.nav-menu-icon').isVisible(), true, 'desktop quick actions use the hamburger button');
    await page.keyboard.press('Escape');
    assert.equal(await actionMenu.getAttribute('aria-expanded'), 'false');
    assert.equal(await actionMenu.evaluate(el => el === document.activeElement), true);
    await page.setViewportSize({ width: 320, height: 900 });
    await actionMenu.click();
    const compactActionBounds = await page.locator('#navbar-actions').boundingBox();
    assert.ok(compactActionBounds.x >= 0 && compactActionBounds.x + compactActionBounds.width <= 320 && compactActionBounds.width >= 240 && compactActionBounds.width <= 280);
    await page.keyboard.press('Escape');
    assert.equal(await actionMenu.getAttribute('aria-expanded'), 'false');
    await page.setViewportSize({ width: 390, height: 900 });
    const refreshButton = page.getByRole('button', { name: 'Refresh monitoring data', exact: true });
    assert.equal(await refreshButton.evaluate(el => el.parentElement.parentElement.classList.contains('operational-strip')), true);
    await refreshButton.click();
    await page.getByRole('status').filter({ hasText: 'Dashboard refreshed.' }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const closedActionStyle = await actionMenu.evaluate(el => {
      const style = getComputedStyle(el);
      return { color: style.color, background: style.backgroundColor };
    });
    await actionMenu.hover();
    await page.waitForTimeout(220);
    assert.notEqual(await actionMenu.evaluate(el => getComputedStyle(el).transform), 'none', 'mobile quick actions button animates on hover');
    await actionMenu.click();
    assert.equal(await actionMenu.getAttribute('aria-expanded'), 'true');
    await page.waitForTimeout(220);
    const openActionStyle = await actionMenu.evaluate(el => {
      const style = getComputedStyle(el);
      return {
        color: style.color,
        background: style.backgroundColor,
        transforms: [...el.querySelectorAll('.nav-menu-icon i')].map(bar => getComputedStyle(bar).transform),
        middleOpacity: getComputedStyle(el.querySelector('.nav-menu-icon i:nth-child(2)')).opacity
      };
    });
    assert.notEqual(openActionStyle.color, closedActionStyle.color, 'expanded hamburger uses the accent color');
    assert.notEqual(openActionStyle.background, closedActionStyle.background, 'expanded hamburger uses the accent background');
    assert.notEqual(openActionStyle.transforms[0], 'none');
    assert.equal(openActionStyle.middleOpacity, '0');
    assert.notEqual(openActionStyle.transforms[2], 'none');
    assert.equal(await page.locator('#navbar-actions').evaluate(el => getComputedStyle(el).animationName), 'nav-menu-arrive');
    assert.ok(await page.locator('#navbar-actions').isVisible());
    const actionBounds = await page.locator('#navbar-actions').boundingBox();
    assert.ok(actionBounds.x >= 0 && actionBounds.x + actionBounds.width <= 390);
    assert.ok(actionBounds.width >= 240 && actionBounds.width <= 280, 'mobile quick actions open as a compact menu');
    assert.ok(Math.abs(actionBounds.x + actionBounds.width - 378) < 2, 'mobile quick actions align beneath the navbar trigger');
    await page.keyboard.press('Escape');
    assert.equal(await actionMenu.getAttribute('aria-expanded'), 'false');
    assert.equal(await actionMenu.evaluate(el => el === document.activeElement), true);
    await chooseAction('Open incident queue');
    await page.getByRole('heading', { name: 'Alert center', exact: true }).waitFor();
    await quick.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('heading', { name: 'Settings', exact: true }).waitFor();
    for (const theme of ['light', 'dark']) {
      await chooseAction(`Switch to ${theme} theme`);
      assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
    }
    const search = page.getByRole('textbox', { name: 'Search sensor nodes', exact: true });
    await search.fill('HS-01');
    await search.press('Enter');
    await page.getByRole('heading', { name: 'Sensor nodes', exact: true }).waitFor();
    assert.equal(await page.getByRole('textbox', { name: 'Search nodes by ID or location', exact: true }).inputValue(), 'HS-01');
    await search.fill('Test site');
    await page.locator('#node-search-results').getByRole('button').click();
    await page.getByRole('button', { name: 'HEATSAFE dashboard', exact: true }).click();
    await page.getByRole('heading', { name: 'Monitoring overview', exact: true }).waitFor();
    await toggle.click();
    fs.mkdirSync('.tmp-ui-results', { recursive: true });
    await page.screenshot({ path: '.tmp-ui-results/navbar-all-pages-mobile.png', fullPage: true });
    await toggle.click();
    await quick.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.waitForURL('**/admin/settings');
    for (const [label, value] of [['New notification recipient email', 'unsaved@example.invalid'], ['Current password', 'unsaved-password']]) {
      const field = page.getByLabel(label, { exact: true });
      await field.fill(value);
      await quick.getByRole('button', { name: 'Home', exact: true }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
      assert.ok(page.url().endsWith('/admin/settings'));
      assert.equal(await field.inputValue(), value);
      await field.fill('');
    }
    await page.getByRole('switch', { name: 'Danger email alerts', exact: true }).click();
    await quick.getByRole('button', { name: 'Home', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.ok(page.url().endsWith('/admin/settings'));
    await page.getByRole('switch', { name: 'Danger email alerts', exact: true }).click();
    const threshold = page.getByRole('spinbutton', { name: 'Danger threshold in degrees Celsius', exact: true });
    await threshold.fill('43');
    await quick.getByRole('button', { name: 'Live', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.ok(page.url().endsWith('/admin/settings'));
    assert.equal(await threshold.inputValue(), '43');
    await page.getByRole('link', { name: 'Public view', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.ok(page.url().endsWith('/admin/settings'));
    await page.goBack();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.waitForURL('**/admin/settings');
    assert.equal(await threshold.inputValue(), '43');
    await quick.getByRole('button', { name: 'Live', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Leave without saving', exact: true }).click();
    await page.waitForURL('**/admin/live');
    await page.goBack();
    await page.getByRole('heading', { name: 'Settings', exact: true }).waitFor();
    await page.goForward();
    await page.getByRole('heading', { name: 'Live monitoring', exact: true }).waitFor();
    await chooseAction('Switch to light theme');
    await page.reload();
    await page.getByRole('heading', { name: 'Live monitoring', exact: true }).waitFor();
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
    await chooseAction('Log out');
    await page.getByRole('dialog').waitFor();
    await page.keyboard.press('Control+k');
    assert.equal(await page.getByRole('dialog').evaluate(el => el.contains(document.activeElement)), true);
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(logoutCalls, 0);
    await chooseAction('Log out');
    await page.getByRole('dialog').getByRole('button', { name: 'Log out', exact: true }).click();
    await page.getByRole('heading', { name: 'Administrator sign in', exact: true }).waitFor();
    assert.equal(logoutCalls, 1);
    await page.goto(`${base}/admin`);
    await page.getByRole('link', { name: 'Public view', exact: true }).click();
    await page.waitForURL(`${base}/`);
    await page.getByRole('heading', { name: 'A clearer view of the heat.', exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log('PASS: all 10 pages at six widths; keyboard focus/wrapping, Ctrl/Command+K, search arrows/clear/Escape, motion and reduced motion, mobile quick links, no overflow, theme, navigation guards, logo, logout and public view. All APIs mocked.');
    await context.close();
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
