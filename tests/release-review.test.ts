// Regressions for docs/reviews/astra-release-findings.md.
import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { ROSTER } from '../src/content/profiles.ts';
import type { SimEvent } from '../src/sim/events.ts';
import { add, dist, rot } from '../src/sim/math.ts';
import { MOVES } from '../src/sim/moves.ts';
import { Sim } from '../src/sim/sim.ts';

beforeAll(async () => { await RAPIER.init(); });
const [mara, vic, lenP] = ROSTER as [typeof ROSTER[0], typeof ROSTER[0], typeof ROSTER[0]];
const steps = (s: Sim, n: number) => { for (let i = 0; i < n; i++) s.step(); };
const log = (s: Sim) => { const e: SimEvent[] = []; s.onEvent = (x) => e.push(x); return e; };

describe('H1 crawl swipes', () => {
  const setup = () => {
    const s = new Sim(9), a = s.spawn(mara, { x: 0, y: 0, z: 0 })!, b = s.spawn(vic, { x: 0, y: 0, z: 1.6 })!; steps(s, 30); s.detach(a, 'hipL'); s.startFight(a, b);
    let i = 0; for (; i < 1500 && !(a.state === 'crawl' && a.move); i++) s.step(); return { s, a, b, started: i < 1500 };
  };
  it('a swipe gets its wind-up instead of ending on the tick it starts', () => { const { s, a, started } = setup(); expect(started).toBe(true); steps(s, 3); expect(a.move).not.toBeNull(); s.dispose(); });
  it('swipes from the floor can land', () => {
    let hits = 0; for (const seed of [3, 9, 14]) { const s = new Sim(seed), a = s.spawn(mara, { x: 0, y: 0, z: 0 })!, b = s.spawn(vic, { x: 0, y: 0, z: 1.4 })!; steps(s, 30); s.detach(a, 'hipL'); s.startFight(a, b); const ev = log(s); for (let i = 0; i < 1500; i++) { a.stamina = 100; b.stamina = 100; s.step(); } hits += ev.filter((e) => e.type === 'HIT' && e.instigator === a.id && e.source === 'fist').length; s.dispose(); }
    expect(hits).toBeGreaterThan(0);
  });
  it('losing the swiping arm ends the swipe', () => { const { s, a } = setup(); const side = a.moveSide; s.detach(a, `shoulder${side}`); expect(a.move).toBeNull(); const ev = log(s); steps(s, 20); expect(ev.some((e) => e.type === 'HIT' && e.instigator === a.id)).toBe(false); s.dispose(); });
});

describe('H2 the operator answers for whatever is in the hand', () => {
  it('a can held for longer than the influence window', () => {
    const s = new Sim(4), a = s.spawn(vic, { x: 0, y: 0, z: 0 })!; const can = s.addProp('can', { x: 2, y: 0.2, z: 0 }); steps(s, 30); s.startGrab({ item: can }, can.body.translation()); s.moveGrab({ x: 2, y: 1.3, z: 0 }); steps(s, 60 * 8);
    const ev = log(s), c = a.rag.pos('chest'); s.moveGrab({ x: 2, y: 1.3, z: c.z }); steps(s, 40); s.moveGrab({ x: -2, y: 1.3, z: c.z }); steps(s, 60); const h = ev.find((e) => e.type === 'PROP_HIT' && e.victim === a.id); expect(h?.instigator).toBe('operator'); s.dispose();
  });
  it('a corpse used as a bat, in the hand and after the throw', () => {
    const s = new Sim(4), a = s.spawn(vic, { x: 0, y: 0, z: 0 })!, b = s.spawn(mara, { x: 2.5, y: 0, z: 0 })!; steps(s, 30); s.kill(b, a.id, 'fist'); steps(s, 60 * 6); s.startGrab({ npc: b, part: 'chest' }, b.rag.pos('chest')); expect(b.blame()).toBe('operator'); s.moveGrab({ x: 2.5, y: 1.4, z: 0 }); steps(s, 60 * 6); expect(b.blame()).toBe('operator');
    const ev = log(s), c = a.rag.pos('chest'); s.moveGrab({ x: 2.5, y: 1.4, z: c.z }); steps(s, 60); s.moveGrab({ x: -2, y: 1.4, z: c.z }); steps(s, 25); s.releaseGrab(); expect(b.blame()).toBe('operator'); steps(s, 60); const h = ev.filter((e) => e.type === 'BODY_HIT' && e.victim === a.id); expect(h.length).toBeGreaterThan(0); expect(h.every((e) => e.instigator === 'operator')).toBe(true); expect(b.state).toBe('dead'); s.dispose();
  });
});

describe('H3 one opponent at a time', () => {
  it('reassigning a fighter releases the old opponent, and a break-up frees both', () => {
    const s = new Sim(6), [a, b, c] = [mara, vic, lenP].map((p) => s.spawn(p)!) as [ReturnType<Sim['spawn']> & {}, ReturnType<Sim['spawn']> & {}, ReturnType<Sim['spawn']> & {}]; s.startFight(a, b); steps(s, 120); s.startFight(a, c);
    expect(b.rival).toBeNull(); expect(b.move).toBeNull(); expect(a.rival).toBe(c.id); expect(c.rival).toBe(a.id); expect(s.activeFights).toHaveLength(1); const ev = log(s); steps(s, 60); expect(ev.some((e) => e.type === 'HIT' && e.instigator === b.id)).toBe(false);
    s.breakUp(a.id); expect(s.npcs.every((n) => n.rival === null && n.move === null)).toBe(true); s.dispose();
  });
});

describe('M5 to M7', () => {
  it('a grab on a loose forearm holds the forearm', () => {
    const s = new Sim(5), n = s.spawn(vic)!; steps(s, 30); s.detach(n, 'shoulderL'); steps(s, 90); const item = s.loose.find((l) => l.kind === 'limb')!, at = n.rag.pos('foreArmL'); expect(s.startGrab({ item, part: 'foreArmL' }, at)).toBe(true); expect(s.grab!.body.handle).toBe(n.rag.parts.foreArmL.body.handle); s.moveGrab({ x: at.x, y: 1.6, z: at.z }); steps(s, 60); expect(n.rag.pos('foreArmL').y).toBeGreaterThan(1.3); s.dispose();
  });
  it('cutting a grabbed arm keeps the grip where it was', () => {
    const s = new Sim(5), n = s.spawn(vic)!; steps(s, 30); s.startGrab({ npc: n, part: 'foreArmL' }, add(n.rag.pos('foreArmL'), { x: 0, y: -0.08, z: 0 })); steps(s, 10); const g0 = { ...s.grab!.local }; s.detach(n, 'shoulderL'); const g = s.grab!; expect(g.body.handle).toBe(n.rag.parts.foreArmL.body.handle); expect(dist(g.local, g0)).toBeLessThan(0.001); expect(dist(add(g.body.translation(), rot(g.body.rotation(), g.local)), g.anchor.translation())).toBeLessThan(0.001); s.dispose();
  });
  it('a limb hit says which limb it was', () => {
    const s = new Sim(5), n = s.spawn(vic, { x: 3, y: 0, z: 0 })!, t = s.spawn(mara, { x: 0, y: 0, z: 0 })!; steps(s, 30); s.detach(n, 'shoulderL'); s.detach(n, 'kneeR'); const leg = s.loose.find((l) => l.root === 'shinR')!; steps(s, 100); const ev = log(s);
    leg.body.setTranslation({ x: 0, y: 1.1, z: 1.2 }, true); leg.body.setLinvel({ x: 0, y: 1, z: -9 }, true); steps(s, 40); const h = ev.find((e) => e.type === 'PROP_HIT' && e.victim === t.id); expect(h?.data.limb).toBe('leg'); expect(h?.data.item).toBe(leg.id); s.dispose();
  });
  it('a hit landed before the cut does not count as recovering from it', () => {
    const s = new Sim(5), a = s.spawn(mara)!; steps(s, 30); a.move = MOVES.gutshot!; a.moveHit = true; const ev = log(s); s.detach(a, 'hipL'); expect(a.moveHit).toBe(false); steps(s, 400); expect(ev.filter((e) => e.type === 'INJURED_RECOVERY').every((e) => e.data.how === 'crawl')).toBe(true); s.dispose();
  });
});
