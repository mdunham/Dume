// Recorded voices: they load, they play, they stop when a line is cut, and nobody mumbles.
import { check, finish, launch, log, open } from './lib.mjs';
const b = await launch(), p = await open(await b.newContext({ viewport: { width: 1280, height: 720 } })), wait = (f, a, ms = 20000) => p.waitForFunction(f, a, { timeout: ms }).then(() => true, () => false);
await p.click('#go'); await log(p); await p.evaluate(() => { const s = window.__dume.game.sound; window.mumbled = []; const old = s.speak.bind(s); s.speak = (c, ...r) => { window.mumbled.push([c.profileId, c.text]); old(c, ...r); }; });
const all = ['mara', 'vic', 'len', 'boone', 'dusty', 'roz']; check('all six voices load', await wait((ids) => ids.every((i) => window.__dume.game.sound.hasTape(i)), all));
for (const pair of [['mara', 'vic'], ['len', 'boone'], ['dusty', 'roz']]) {
  const n0 = await p.evaluate((ids) => { const { game } = window.__dume; window.mumbled.length = 0; window.caps.length = 0; game.reset(ids, 4); game.fight(); return game.sound.spoke; }, pair);
  check(`${pair.join(' and ')} talk in recorded voices`, await wait((n) => window.__dume.game.sound.spoke >= n + 3, n0)); check('  and nobody mumbles', (await p.evaluate(() => window.mumbled.length)) === 0, await p.evaluate(() => JSON.stringify(window.mumbled.slice(0, 3))));
}
// Every clip has to decode, not just the ones that came up.
const bad = await p.evaluate(async (ids) => { const out = []; let n = 0; for (const id of ids) { const s = window.__dume.game.sound, t = s.tapes.get(id), tab = window.__dume.voices[id]; for (const [k, [at, len, sec]] of Object.entries(tab)) { n++; try { const a = await s.ctx.decodeAudioData(t.slice(at, at + len)); let peak = 0; const d = a.getChannelData(0); for (let i = 0; i < d.length; i += 3) peak = Math.max(peak, Math.abs(d[i])); if (Math.abs(a.duration - sec) > 0.3 || peak < 0.12) out.push([id, k, a.duration, sec, peak]); } catch (e) { out.push([id, k, String(e)]); } } } return { n, out }; }, all);
check('every clip decodes, is as long as it should be, and is loud enough', bad.out.length === 0, `${bad.n} clips ${JSON.stringify(bad.out.slice(0, 4))}`);
await finish(b);
