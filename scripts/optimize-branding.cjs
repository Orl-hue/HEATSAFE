// Encode delivery assets from the unchanged approved source artwork.
const fs = require('node:fs');
const { chromium } = require('../.tmp-ui-tools/node_modules/playwright');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    const input = fs.readFileSync('assets/branding/heatsafe-logo-concept-v2.png').toString('base64');
    const assets = await page.evaluate(async input => {
      const img = new Image(); img.src = `data:image/png;base64,${input}`; await img.decode();
      const canvas = document.createElement('canvas'); canvas.width = 992; canvas.height = 397;
      const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const result = { 'assets/branding/heatsafe-logo.webp': canvas.toDataURL('image/webp', .88) };
      for (const size of [192, 512]) {
        canvas.width = canvas.height = size;
        ctx.fillStyle = '#0B1220'; ctx.beginPath(); ctx.roundRect(0, 0, size, size, size * 100 / 640); ctx.fill();
        ctx.drawImage(img, 64, 128, 476, 532, size * 110 / 640, size * 84 / 640, size * 420 / 640, size * 472 / 640);
        result[`public/app-icon-${size}.png`] = canvas.toDataURL('image/png');
      }
      return result;
    }, input);
    for (const [path, data] of Object.entries(assets)) {
      fs.writeFileSync(path, Buffer.from(data.split(',')[1], 'base64'));
      console.log(`${path}: ${fs.statSync(path).size} bytes`);
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
