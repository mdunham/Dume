// Hit rate and tip distance for chosen moves, thrown at an idle opponent. node scripts/reach.ts stab,hook [tries]
import RAPIER from '@dimforge/rapier3d-compat';
import { ROSTER } from '../src/content/profiles.ts';
import { dist } from '../src/sim/math.ts';
import { MOVES } from '../src/sim/moves.ts';
import { Sim } from '../src/sim/sim.ts';
await RAPIER.init(); const T = Number(process.argv[3] ?? 6);
for (const id of process.argv[2]!.split(',')) {
  let hits = 0, best: number[] = [];
  for (let i = 0; i < T; i++) {
    const s = new Sim(40 + i), a = s.spawn(ROSTER[i % ROSTER.length]!, { x: 0, y: 0, z: 0 }, 0)!, b = s.spawn(ROSTER[(i + 1) % ROSTER.length]!, { x: 0, y: 0, z: 1.05 }, Math.PI)!;
    for (let k = 0; k < 30; k++) s.step(); if (id === 'stab') a.takeGrip(s.addProp('knife', a.rag.pos('foreArmR')), 'R');
    a.rival = b.id; a.set('approach'); a.cooldown = 9; for (let k = 0; k < 20; k++) s.step(); const m = MOVES[id]!; a.beginMove(m); let d = 9, hit = false;
    for (let k = 0; k < 60 && !hit; k++) { s.step(); if (a.state === 'strike') { const t = a.strikeTip(m); d = Math.min(d, dist(t.at, b.rag.pos('chest')), dist(t.at, b.rag.pos('head'))); } hit = a.moveHit; }
    if (hit) hits++; best.push(d); s.dispose();
  }
  console.log(id, `${hits}/${T}`, 'closest', best.map((x) => x.toFixed(2)).join(' '));
}
