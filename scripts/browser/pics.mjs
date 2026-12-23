// Pictures to share, from any copy of the game. Usage: DUME_URL=... node scripts/browser/pics.mjs <outdir>
import { chromium } from 'playwright-core';
const out = process.argv[2], b = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const p = await b.newPage({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 2 }); await p.goto((process.env.DUME_URL ?? 'http://127.0.0.1:5173/') + '?debug'); await p.waitForFunction(() => !document.getElementById('go').disabled, null, { timeout: 60000 }); await p.click('#go');
await p.evaluate(() => { const { stage } = window.__dume; stage.setQuality('high'); stage.adaptive.enabled = false; window.__cam = null; const f = stage.frameCamera; stage.frameCamera = (s, dt) => { const c = window.__cam; if (!c) return f.call(stage, s, dt); stage.yaw = c[0]; stage.pitch = c[1]; const t = typeof c[3] === 'string' ? stage.views.get(window.__dume.game.sim.npcs[+c[4]].id).partGroup(c[3]).position : { x: c[3][0], y: c[3][1], z: c[3][2] }; stage.target.set(t.x, t.y - (c[5] ?? 0), t.z); stage.place3(c[2]); }; });
await p.addStyleTag({ content: '#hud,.tag,.hint{visibility:hidden!important} .caption,#caption{visibility:visible!important}' });
for (const id of ['boone', 'dusty', 'roz']) {
  await p.evaluate((id) => { const { game } = window.__dume; game.paused = false; game.reset([id], 3); }, id); await p.waitForTimeout(1200);
  await p.evaluate(() => { const n = window.__dume.game.sim.npcs[0]; window.__cam = [n.yaw + 0.35, 0.06, 1.75, 'head', 0, 0.3]; }); await p.waitForTimeout(1500); await p.screenshot({ path: `${out}/${id}.png` });
}
await p.evaluate(() => { window.__cam = [Math.PI - 0.55, 0.3, 8.2, [0.3, 1.2, 1.6]]; const { game } = window.__dume; game.reset(['boone', 'roz', 'dusty', 'vic'], 6); const n = game.sim.npcs; game.sim.startFight(n[0], n[1]); game.sim.startFight(n[2], n[3]); });
for (let i = 1; i <= 3; i++) { await p.waitForTimeout(2300); await p.screenshot({ path: `${out}/fight${i}.png` }); }
await p.evaluate(() => { const { game } = window.__dume; game.reset(['dusty', 'roz'], 4); game.dog(); }); await p.waitForFunction(() => window.__dume.game.sim.dog?.state === 'latch', null, { timeout: 15000 }).catch(() => {});
await p.evaluate(() => { const d = window.__dume.stage.dog.at; window.__cam = [2.6, 0.24, 4.2, [d.x, 0.7, d.z]]; }); for (let i = 1; i <= 2; i++) { await p.waitForTimeout(500); await p.screenshot({ path: `${out}/dog${i}.png` }); }
await p.evaluate(() => { const { game } = window.__dume; game.reset(['boone', 'dusty'], 4); window.__cam = [0.3, 0.3, 11, [0, 1.3, -3]]; const S = game.sim, [a, c] = S.npcs, P = a.profile; S.remove(a); const r = S.spawn(P, { x: 3, y: 2.2, z: -8.1 }); S.startFight(c, r); }); await p.waitForTimeout(2500); await p.screenshot({ path: `${out}/plant.png` });
await b.close();
