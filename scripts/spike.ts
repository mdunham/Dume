// Headless spike report: joint stability, peak speeds, joint error and step cost.
import RAPIER from '@dimforge/rapier3d-compat';
import { ROSTER } from '../src/content/profiles.ts';
import { Sim, SOLVER } from '../src/sim/sim.ts';
import { len, qinv, qmul } from '../src/sim/math.ts';
import { PART_IDS } from '../src/sim/rig.ts';
await RAPIER.init();
if (process.argv[3]) [SOLVER.outer, SOLVER.inner] = process.argv[3].split('x').map(Number) as [number, number];
console.log('solver', SOLVER);
const pct = (a: number[], p: number) => a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))]! : 0;

function run(name: string, seconds: number, setup: (s: Sim) => void, each?: (s: Sim, t: number) => void) {
  const sim = new Sim(7); setup(sim);
  const drift: number[] = [], ms: number[] = [], err: number[] = []; let vmax = 0, wmax = 0, hinge = 0;
  const states: Record<string, number> = {}, ev: Record<string, number> = {};
  sim.onEvent = (e) => { ev[e.type] = (ev[e.type] ?? 0) + 1; };
  for (let i = 0; i < seconds * 60; i++) {
    each?.(sim, i / 60);
    const t0 = performance.now(); sim.step(); ms.push(performance.now() - t0);
    for (const n of sim.npcs) {
      states[n.state] = (states[n.state] ?? 0) + 1;
      drift.push(n.rag.drift() * 1000);
      for (const p of PART_IDS) { vmax = Math.max(vmax, len(n.rag.parts[p].body.linvel())); wmax = Math.max(wmax, len(n.rag.parts[p].body.angvel())); }
      for (const [, j] of n.rag.joints) {
        const r = n.rag.rel(j.spec.parent, j.spec.child);
        if (j.spec.kind === 'hinge') { const a = 2 * Math.atan2(r.x, r.w), [lo, hi] = j.spec.limits[0]!; const w = Math.atan2(Math.sin(a), Math.cos(a)); hinge = Math.max(hinge, lo - w, w - hi); }
        else if (n.state === 'idle' || n.state === 'approach') { const d = qmul(qinv(r), j.target); err.push(2 * Math.asin(Math.min(1, Math.hypot(d.x, d.y, d.z))) * 57.3); }
      }
    }
  }
  const n = states, tot = Object.values(n).reduce((a, b) => a + b, 0) || 1;
  console.log(`\n${name}`);
  console.log(`  drift mm   p50 ${pct(drift, .5).toFixed(2)}  p95 ${pct(drift, .95).toFixed(2)}  max ${pct(drift, 1).toFixed(2)}  frames>20mm ${drift.filter((d) => d > 20).length}/${drift.length}`);
  console.log(`  joint err° p50 ${pct(err, .5).toFixed(1)}  p95 ${pct(err, .95).toFixed(1)}   hinge overshoot max ${(hinge * 57.3).toFixed(1)}°`);
  console.log(`  peak speed ${vmax.toFixed(1)} m/s, ${wmax.toFixed(1)} rad/s   step ms p50 ${pct(ms, .5).toFixed(2)} p95 ${pct(ms, .95).toFixed(2)} max ${pct(ms, 1).toFixed(2)}`);
  console.log('  states', Object.entries(n).map(([k, v]) => `${k} ${(100 * v / tot).toFixed(0)}%`).join(', '), '| events', JSON.stringify(ev), '| rescues', sim.recoveredFromEscape);
  for (const x of sim.npcs) console.log('   ', x.name, x.state, 'pelvis', x.rag.pos('pelvis').y.toFixed(2), '/', x.rag.rig.standHeight.toFixed(2), 'stam', x.stamina.toFixed(0));
  sim.dispose();
}
const only = process.argv[2];
const T: [string, () => void][] = [
  ['idle', () => run('One fighter standing, 10 s', 10, (s) => { s.spawn(ROSTER[0]!); })],
  ['idle3', () => run('Three fighters standing, 10 s', 10, (s) => { ROSTER.forEach((p) => s.spawn(p)); })],
  ['shove', () => run('Shoves: 60 N·s every 3 s', 15, (s) => { s.spawn(ROSTER[0]!); }, (s, t) => { if (t > 1 && Math.abs(t % 3) < 1 / 120) s.npcs[0]!.impact('chest', { x: 60, y: 0, z: 20 }, 0, 0.5, 'operator', 'hand'); })],
  ['fight2', () => run('Mara v Vic, 40 s', 40, (s) => { const a = s.spawn(ROSTER[0]!)!, b = s.spawn(ROSTER[1]!)!; s.startFight(a, b); })],
  ['fight4', () => run('Two fights with eight prop drops, 40 s', 40, (s) => { const n = [0, 1, 2, 1].map((i) => s.spawn(ROSTER[i]!)!); s.startFight(n[0]!, n[1]!); s.startFight(n[2]!, n[3]!); }, (s, t) => { if (t > 2 && t < 34 && Math.abs(t % 4) < 1 / 120) s.dropProp(t % 8 < 1 ? 'crate' : 'can', s.npcs[Math.floor(t) % s.npcs.length]!.rag.pos('chest')); })],
  ['detach', () => run('Arm and leg off mid-fight', 25, (s) => { const a = s.spawn(ROSTER[2]!)!, b = s.spawn(ROSTER[0]!)!; s.startFight(a, b); }, (s, t) => { if (Math.abs(t - 4) < 1 / 120) s.detach(s.npcs[0]!, 'shoulderR'); if (Math.abs(t - 10) < 1 / 120) s.detach(s.npcs[1]!, 'kneeL'); })],
  ['grab', () => run('Violent grab and throw', 15, (s) => { s.spawn(ROSTER[1]!); }, (s, t) => { const n = s.npcs[0]!; if (Math.abs(t % 5 - 1) < 1 / 120) s.startGrab({ npc: n, part: 'chest' }, n.rag.pos('chest')); if (s.grab) s.moveGrab({ x: Math.sin(t * 6) * 3, y: 2.5, z: Math.cos(t * 6) * 3 }); if (Math.abs(t % 5 - 3) < 1 / 120) s.releaseGrab(); })],
];
for (const [k, f] of T) if (!only || only.split(',').includes(k)) f();
