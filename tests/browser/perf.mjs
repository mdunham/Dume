// Repeatable four-fighter brawl with prop hits and a detach, on a phone-sized screen. CPU throttling is a stand-in, not a phone.
import { writeFileSync } from 'node:fs';
import { launch, open } from './lib.mjs';
const b = await launch(), ctx = await b.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2.625, hasTouch: true, isMobile: true }), p = await open(ctx), cdp = await ctx.newCDPSession(p); await p.tap('#go');
const gpu = await p.evaluate(() => { const g = window.__dume.stage.renderer.getContext(), e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; });
const rows = [`GPU: ${gpu}`, `Tier: ${await p.evaluate(() => window.__dume.stage.tierId)}, 844x390 CSS px`, 'cpu  scale gore | frame p50  p95  max  >33ms | main-thread p50  p95 | tick p50  p95 | draws  ktris | lost ticks'];
for (const [cpu, i, gore] of [[1, 0, 3], [1, 2, 3], [1, 0, 0], [4, 0, 3], [4, 2, 3], [4, 2, 0]]) {
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  const r = await p.evaluate(async ([i, gore]) => {
    const { game, stage } = window.__dume; stage.gore.level = game.sound.gore = gore; game.reset(['mara', 'vic', 'len', 'mara'], 77); stage.adaptive.enabled = false; stage.adaptive.i = i; stage.applyScale(); const n = game.sim.npcs; game.sim.startFight(n[0], n[1]); game.sim.startFight(n[2], n[3]); const nap = (ms) => new Promise((r) => setTimeout(r, ms)); await nap(700);
    const f = game.perf; f.frame.length = f.step.length = f.cpu.length = 0; f.dropped = 0; let d = [], t = [], on = true; const s = () => { const x = stage.stats(); d.push(x.calls); t.push(x.tris); if (on) requestAnimationFrame(s); }; s();
    for (let k = 0; k < 4; k++) { game.picked = [n[k].id]; game.drop(k % 2 ? 'can' : 'crate'); if (k === 1) game.sim.detach(n[2], 'elbowR'); if (k === 2) game.sim.detach(n[1], 'kneeL'); await nap(1700); } on = false;
    const q = (a, x) => { const z = [...a].sort((m, n) => m - n); return z[Math.min(z.length - 1, Math.floor(z.length * x))]; }; return { f: [q(f.frame, 0.5), q(f.frame, 0.95), q(f.frame, 1)], over: f.frame.filter((x) => x > 33.5).length, n: f.frame.length, c: [q(f.cpu, 0.5), q(f.cpu, 0.95)], s: [q(f.step, 0.5), q(f.step, 0.95)], d: q(d, 0.5), t: q(t, 0.5) / 1000, lost: f.dropped };
  }, [i, gore]);
  const x = (v, w = 5) => v.toFixed(1).padStart(w); rows.push(`${cpu}x   ${[1, 0.87, 0.75][i].toFixed(2)}  ${gore}    | ${r.f.map((v) => x(v)).join(' ')}  ${r.over}/${r.n} | ${r.c.map((v) => x(v)).join(' ')} | ${r.s.map((v) => x(v)).join(' ')} | ${r.d}  ${x(r.t)} | ${r.lost}`);
}
const out = rows.join('\n'); console.log(out); writeFileSync('reports/browser-perf.txt', out + '\n'); await b.close();
