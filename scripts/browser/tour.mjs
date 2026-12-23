// Pictures of the moments that matter: grab, crate, reset, crowd. node scripts/browser/tour.mjs <outdir>
import { at, launch, log, open } from '../../tests/browser/lib.mjs';
const out = process.argv[2], b = await launch(), p = await open(await b.newContext({ viewport: { width: 1280, height: 720 } })); await p.click('#go'); await log(p); const shot = (n) => p.screenshot({ path: `${out}/t-${n}.png` });
await p.evaluate(() => window.__dume.game.reset(['mara', 'vic', 'len', 'vic'], 41)); await p.click('#fight'); await p.waitForTimeout(3000); await shot('crowd');
const s = await at(p, 2, 'chest'); await p.mouse.move(s.x, s.y); await p.mouse.down(); await p.mouse.move(s.x + 40, s.y - 160, { steps: 12 }); await p.waitForTimeout(700); await shot('held'); await p.mouse.move(s.x - 300, s.y - 200, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(350); await shot('thrown');
await p.evaluate(() => { const { game } = window.__dume; game.picked = [game.sim.npcs[0].id]; }); await p.click('[data-drop=crate]'); await p.waitForTimeout(750); await shot('crate'); await p.waitForTimeout(1200); await shot('after');
await p.evaluate(() => { const { game } = window.__dume; game.reset(['len', 'mara'], 6); game.pick(game.sim.npcs[0].id); setTimeout(() => game.sim.detach(game.sim.npcs[0], 'kneeR'), 300); }); await p.waitForTimeout(5500); await shot('crawl'); await b.close();
