// node scripts/browser/shot.mjs <outdir> [url] : quick look at the running game in installed Chrome.
import { chromium } from 'playwright-core';
const [out, url = 'http://localhost:5173/?debug'] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const errs = []; p.on('console', (m) => ['error', 'warning'].includes(m.type()) && errs.push(m.text())); p.on('pageerror', (e) => errs.push(String(e.stack)));
await p.goto(url); await p.waitForFunction(() => !document.getElementById('go').disabled, null, { timeout: 60000 });
await p.screenshot({ path: `${out}/1-start.png` }); await p.click('#go'); await p.waitForTimeout(900); await p.screenshot({ path: `${out}/2-open.png` });
await p.click('#fight'); await p.waitForTimeout(4200); await p.screenshot({ path: `${out}/3-fight.png` });
await p.evaluate(() => { const { game } = window.__dume, n = game.sim.npcs[0]; game.sim.detach(n, 'elbowL'); game.pick(n.id); }); await p.waitForTimeout(900); await p.screenshot({ path: `${out}/4-arm.png` });
await p.evaluate(() => { const { game, stage } = window.__dume; stage.dist = 1.5; game.paused = true; }); await p.waitForTimeout(3500); await p.screenshot({ path: `${out}/5-close.png` });
await p.evaluate(() => { const { game, stage } = window.__dume; game.reset(['mara','vic']); stage.dist = 5.3; });
for (const [n, w, h] of [['phone', 844, 390], ['portrait', 390, 844]]) { await p.setViewportSize({ width: w, height: h }); await p.click('#fight'); await p.waitForTimeout(3500); await p.screenshot({ path: `${out}/6-${n}.png` }); }
console.log(await p.evaluate(() => JSON.stringify([window.__dume.stage.stats(), document.createElement('canvas').getContext('webgl2').getExtension('WEBGL_debug_renderer_info') ? (() => { const g = document.createElement('canvas').getContext('webgl2'); return g.getParameter(37446); })() : '']))); console.log(errs.slice(0, 12).join('\n') || 'no console errors'); await b.close();
