// The title screen: somebody is already fighting, clocking in gives a clean floor, and the link preview is complete.
import { check, launch, open, URL_ } from './lib.mjs';
const b = await launch(), p = await open(await b.newContext({ viewport: { width: 1280, height: 720 } }));
check('a fight is already on', await p.waitForFunction(() => window.__dume.game.sim.activeFights.length > 0, null, { timeout: 5000 }).then(() => true, () => false));
check('they talk over the title', await p.waitForFunction(() => document.getElementById('quip').classList.contains('on'), null, { timeout: 20000 }).then(() => true, () => false));
await p.mouse.click(1000, 400); check('a tap beside the button stays silent', await p.evaluate(() => !window.__dume.game.sound.playing)); await p.click('#still'); const t0 = await p.evaluate(() => window.__dume.game.sim.time); await p.waitForTimeout(500); check('the fight can be paused', await p.evaluate((t) => window.__dume.game.sim.time === t, t0)); await p.click('#still'); await p.waitForTimeout(300); check('and carries on', await p.evaluate((t) => window.__dume.game.sim.time > t, t0));
check('without a sound', await p.evaluate(() => !window.__dume.game.sound.playing)); await p.click('#go'); await p.waitForTimeout(700);
check('clocking in clears the floor', await p.evaluate(() => { const s = window.__dume.game.sim; return s.npcs.map((n) => n.profile.id).join() === 'mara,vic' && !s.activeFights.length && !s.dog; }));
await p.waitForTimeout(1500); check('and the picture comes back to the middle', await p.evaluate(() => window.__dume.stage.aside === 0));
const og = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('meta[property^="og:"],meta[name^="twitter:"]')].map((m) => [m.getAttribute('property') ?? m.name, m.content])));
check('link preview tags', ['og:title', 'og:description', 'og:url', 'og:image', 'og:image:alt', 'twitter:card', 'twitter:image'].every((k) => og[k]) && og['og:image'].startsWith('https://') && og['twitter:card'] === 'summary_large_image');
check('preview picture is the size it says', await p.evaluate(async (u) => { const i = new Image(); i.src = u; await i.decode(); return i.naturalWidth === 1200 && i.naturalHeight === 630; }, URL_ + new URL(og['og:image']).pathname.slice(1)));
const c = await b.newContext({ viewport: { width: 844, height: 390 }, reducedMotion: 'reduce' }), q = await open(c); await q.waitForTimeout(800); check('reduced motion: nobody moves until you do', await q.evaluate(() => window.__dume.game.sim.time === 0 && document.getElementById('still').hidden)); await b.close();
