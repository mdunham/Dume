import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, expect, it } from 'vitest';
import { BANKS } from '../src/content/banks.ts';
import { ROSTER } from '../src/content/profiles.ts';
import { Director } from '../src/dialogue/director.ts';
import { MOVES } from '../src/sim/moves.ts';
import { DT, Sim } from '../src/sim/sim.ts';
beforeAll(async () => { await RAPIER.init(); });
it('six different fighters, each with real moves, three combos and something to say', () => {
  expect(new Set(ROSTER.map((p) => p.id)).size).toBe(6);
  for (const p of ROSTER) { for (const m of [...Object.keys(p.style.moves), ...p.style.combos.flatMap((c) => c[1])]) expect(MOVES, `${p.id} ${m}`).toHaveProperty(m); expect(p.style.combos).toHaveLength(3); expect(BANKS[p.id]!.length).toBeGreaterThan(90); }
  expect(new Set(ROSTER.flatMap((p) => p.style.combos.map((c) => c[0]))).size).toBe(18);
});
for (const [a, b] of [[3, 4], [4, 5], [5, 3]] as const) it(`${ROSTER[a]!.id} and ${ROSTER[b]!.id} can stand, fight and land hits`, () => {
  const s = new Sim(31), d = new Director(s, BANKS, { nickname: '', intensity: 'high' }), x = s.spawn(ROSTER[a]!)!, y = s.spawn(ROSTER[b]!)!; const go = (n: number) => { for (let i = 0; i < n; i++) { s.step(); d.update(DT); } };
  go(120); expect(x.upright && y.upright).toBe(true); s.startFight(x, y); go(60 * 25); const by = (id: string) => s.outbox.filter((e) => e.type === 'HIT' && e.instigator === id).length; expect(by(x.id)).toBeGreaterThan(0); expect(by(y.id)).toBeGreaterThan(0); expect(d.history.length).toBeGreaterThan(2); expect(s.recoveredFromEscape).toBe(0); s.dispose();
});
