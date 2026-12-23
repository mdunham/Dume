import { chromium } from 'playwright-core';
export const URL_ = process.env.DUME_URL ?? 'http://127.0.0.1:4173/';
export const launch = () => chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=user-gesture-required'] });
export async function open(ctx, q = '?debug') {
  const p = await ctx.newPage(); p.errs = []; p.on('console', (m) => m.type() === 'error' && p.errs.push(m.text())); p.on('pageerror', (e) => p.errs.push(String(e.stack)));
  await p.goto(URL_ + q); await p.waitForFunction(() => { const g = document.getElementById('go'); return g && !g.disabled && /Clock in/.test(g.textContent); }, null, { timeout: 60000 }); return p;
}
export const log = (p) => p.evaluate(() => { const { game } = window.__dume, h = game.sim.onEvent; window.ev = []; window.caps = []; game.sim.onEvent = (e) => { window.ev.push({ ...e }); h(e); }; const c = game.dir.onCaption; game.dir.onCaption = (x) => { window.caps.push({ ...x, t: game.sim.time }); c(x); }; });
/** CSS position of a body part on screen. */
export const at = (p, i, part = 'chest') => p.evaluate(([i, part]) => { const { game, stage } = window.__dume, g = stage.views.get(game.sim.npcs[i].id).partGroup(part).position; return stage.project(g); }, [i, part]);
let bad = 0; export const check = (name, ok, note = '') => { if (!ok) { bad++; process.exitCode = 1; } console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${note !== '' ? `  [${note}]` : ''}`); };
export const finish = (b) => b.close().then(() => process.exit(bad ? 1 : 0));
