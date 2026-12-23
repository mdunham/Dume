// Headless count of the rarer things: strings, rips, stabs, dog bites. node scripts/brawl.ts [seeds] [dog]
import RAPIER from '@dimforge/rapier3d-compat';
import { ROSTER } from '../src/content/profiles.ts';
import { Sim } from '../src/sim/sim.ts';
await RAPIER.init(); const N = Number(process.argv[2] ?? 6), withDog = process.argv[3] === 'dog', ev: Record<string, number> = {}, secs: number[] = [], acc: Record<string, [number, number]> = {}; let esc = 0;
for (let i = 0; i < N; i++) {
  const s = new Sim(200 + i * 13); s.onEvent = (e) => { const k = e.type === 'LIMB_LOST' ? `LIMB_LOST:${e.source}` : e.type; ev[k] = (ev[k] ?? 0) + 1; };
  const strike = s.resolveStrike.bind(s); s.resolveStrike = (w, m) => { const was = w.moveHit; strike(w, m); const a = (acc[m.id] ??= [0, 0]); if (w.moveHit && !was) a[0]++; };
  const P = ROSTER.length, a = s.spawn(ROSTER[i % P]!)!, b = s.spawn(ROSTER[(i + 1) % P]!)!; for (const n of [a, b]) { const f = n.beginMove.bind(n); n.beginMove = (m, q) => { (acc[m.id] ??= [0, 0])[1]++; f(m, q); }; }
  s.addProp('crate', { x: 0.1, y: 0.28, z: -1.3 }); s.addProp('can', { x: 2.4, y: 0.15, z: 1.6 }); s.addProp('knife', { x: -1.6, y: 0.1, z: -0.8 }); for (let k = 0; k < 40; k++) s.step(); if (withDog) s.unleash(); else s.startFight(a, b);
  let k = 0; while (k++ < 60 * (withDog ? 25 : 70) && (withDog || s.activeFights.length)) s.step(); secs.push(k / 60); esc += s.recoveredFromEscape; s.dispose();
}
console.log('seconds', secs.map((x) => x.toFixed(0)).join(' '), 'escapes', esc); console.log(Object.entries(ev).map(([k, v]) => `${k} ${(v / N).toFixed(1)}`).join('  ')); console.log(Object.entries(acc).map(([k, [h, t]]) => `${k} ${h}/${t}`).join('  '));
