// Stills of the new fighters in a real fight, at desktop and phone sizes. node scripts/browser/roster.mjs <outdir>
import { chromium } from 'playwright-core';
const out = process.argv[2], b = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });
for (const [name, w, h, ids] of [['desk', 1280, 720, ['boone', 'roz']], ['phone', 667, 375, ['dusty', 'boone']], ['tall', 390, 844, ['roz', 'dusty']]]) {
  const p = await b.newPage({ viewport: { width: w, height: h }, hasTouch: name !== 'desk', isMobile: false }); p.on('pageerror', (e) => console.log(name, e.message));
  await p.goto('http://127.0.0.1:5173/?debug'); await p.waitForFunction(() => !document.getElementById('go').disabled, null, { timeout: 60000 }); await p.click('#go');
  await p.evaluate((ids) => { const { game } = window.__dume; game.reset(ids, 8); game.fight(); }, ids); await p.waitForTimeout(5000); await p.screenshot({ path: `${out}/r-${name}.png` }); await p.close();
}
await b.close();
