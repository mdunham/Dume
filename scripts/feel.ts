// Headless look at pacing: how long fights last, how they end, and how much gets said. node scripts/feel.ts [seeds]
import RAPIER from '@dimforge/rapier3d-compat';
import { BANKS } from '../src/content/banks.ts';
import { ROSTER } from '../src/content/profiles.ts';
import { Director } from '../src/dialogue/director.ts';
import { DT, Sim } from '../src/sim/sim.ts';
await RAPIER.init(); const N = Number(process.argv[2] ?? 6);
for (const [a, b] of [[0, 1], [1, 2], [0, 2]] as const) {
  const T: number[] = [], ev: Record<string, number> = {}, wins: Record<string, number> = {}; let caps = 0, cut = 0, gap = 0, secs = 0;
  for (let i = 0; i < N; i++) {
    const s = new Sim(100 + i * 7), d = new Director(s, BANKS, { nickname: '', intensity: 'high' }), h = s.onEvent!; s.onEvent = (e) => { h(e); ev[e.type] = (ev[e.type] ?? 0) + 1; if (e.type === 'FIGHT_WON') wins[s.npc(e.victim)!.name] = (wins[s.npc(e.victim)!.name] ?? 0) + 1; };
    const x = s.spawn(ROSTER[a]!)!, y = s.spawn(ROSTER[b]!)!; s.addProp('crate', { x: 0.1, y: 0.28, z: -1.3 }); s.addProp('can', { x: 2.4, y: 0.15, z: 1.6 }); for (let k = 0; k < 40; k++) s.step(); s.startFight(x, y); let k = 0, last = 0; while (k++ < 60 * 70 && s.activeFights.length) { s.step(); d.update(DT); if (d.current) last = s.time; gap = Math.max(gap, s.time - last); } T.push(k / 60); secs += k / 60; caps += d.history.length; cut += d.history.filter((c) => c.cut).length; s.dispose();
  }
  console.log(ROSTER[a]!.id, 'v', ROSTER[b]!.id, 'seconds', T.map((t) => t.toFixed(0)).join(' '), 'wins', JSON.stringify(wins), `captions/min ${(caps / secs * 60).toFixed(1)} cut ${cut} longest silence ${gap.toFixed(1)}s`, JSON.stringify(Object.fromEntries(Object.entries(ev).map(([k, v]) => [k, +(v / N).toFixed(1)]))));
}
