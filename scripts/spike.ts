// Headless spike report: joint stability, peak speeds, joint error and step cost.
import RAPIER from '@dimforge/rapier3d-compat';
import { ROSTER } from '../src/content/profiles.ts';
import { Sim, SOLVER } from '../src/sim/sim.ts';
import { len, qinv, qmul } from '../src/sim/math.ts';
import { PART_IDS } from '../src/sim/rig.ts';
await RAPIER.init();
if (process.argv[3]) [SOLVER.outer, SOLVER.inner, SOLVER.substeps] = process.argv[3].split('x').map(Number) as [number, number, number];
console.log('solver', SOLVER);
const pct = (a: number[], p: number) => a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))]! : 0;

function run(name: string, seconds: number, setup: (s: Sim) => void, each?: (s: Sim, t: number) => void) {
  const sim = new Sim(7); setup(sim); let peak = 0;
  const drift: number[] = [], ms: number[] = [], err: number[] = []; let vmax = 0, wmax = 0, hinge = 0, ball = 0, run20 = 0, worstRun = 0, worst = ''; const over: number[] = [];
  const states: Record<string, number> = {}, ev: Record<string, number> = {};
  sim.onEvent = (e) => { ev[e.type] = (ev[e.type] ?? 0) + 1; };
  for (let i = 0; i < seconds * 60; i++) {
    each?.(sim, i / 60);
    const t0 = performance.now(); sim.step(); ms.push(performance.now() - t0);
    for (const n of sim.npcs) {
      states[n.state] = (states[n.state] ?? 0) + 1;
      drift.push(n.rag.drift() * 1000);
      for (const p of PART_IDS) { vmax = Math.max(vmax, len(n.rag.parts[p].body.linvel())); wmax = Math.max(wmax, len(n.rag.parts[p].body.angvel())); }
      const x = n.rag.limitExcess(); hinge = Math.max(hinge, x.hinge); ball = Math.max(ball, x.ball); over.push(Math.max(x.hinge, x.ball) * 57.3);
      const d = n.rag.drift() * 1000; if (d >= Math.max(...drift.slice(-1), 0) && d > 20 && d >= peak) { peak = d; worst = `${n.name} ${n.state} at ${(i / 60).toFixed(2)} s`; }
      if (n === sim.npcs[0]) { run20 = sim.npcs.some((q) => q.rag.drift() > 0.02) ? run20 + 1 : 0; worstRun = Math.max(worstRun, run20); }
      for (const [, j] of n.rag.joints) if (j.spec.kind === 'ball' && (n.state === 'idle' || n.state === 'approach')) { const e = qmul(qinv(n.rag.rel(j.spec.parent, j.spec.child)), j.target); err.push(2 * Math.asin(Math.min(1, Math.hypot(e.x, e.y, e.z))) * 57.3); }
    }
  }
  const n = states, tot = Object.values(n).reduce((a, b) => a + b, 0) || 1;
  console.log(`\n${name}`);
  console.log(`  drift mm   p50 ${pct(drift, .5).toFixed(2)}  p95 ${pct(drift, .95).toFixed(2)}  max ${pct(drift, 1).toFixed(2)}  frames>20mm ${drift.filter((d) => d > 20).length}/${drift.length}`);
  console.log(`             longest run over 20 mm: ${worstRun} frames${worst ? `, worst ${worst}` : ''}`);
  console.log(`  joint err° p50 ${pct(err, .5).toFixed(1)}  p95 ${pct(err, .95).toFixed(1)}   past limit° p99 ${pct(over, .99).toFixed(1)}  max hinge ${(hinge * 57.3).toFixed(1)} ball ${(ball * 57.3).toFixed(1)}`);
  const warm = ms.slice(60), miss = warm.filter((v) => v > 1000 / 60).length;
  console.log(`  peak speed ${vmax.toFixed(1)} m/s, ${wmax.toFixed(1)} rad/s   step ms p50 ${pct(warm, .5).toFixed(2)} p95 ${pct(warm, .95).toFixed(2)} p99 ${pct(warm, .99).toFixed(2)} max ${pct(warm, 1).toFixed(2)}, over budget ${miss}/${warm.length} (first second max ${pct(ms.slice(0, 60), 1).toFixed(0)})`);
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
