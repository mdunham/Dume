import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { profileById } from '../src/content/profiles.ts';
import { OPERATOR, type SimEvent } from '../src/sim/events.ts';
import { dist } from '../src/sim/math.ts';
import { MOVES } from '../src/sim/moves.ts';
import { Sim } from '../src/sim/sim.ts';
beforeAll(async () => { await RAPIER.init(); });
const steps = (s: Sim, n: number) => { for (let i = 0; i < n; i++) s.step(); }, log = (s: Sim) => { const ev: SimEvent[] = [], h = s.onEvent; s.onEvent = (e) => { ev.push(e); h?.(e); }; return ev; };
const until = (s: Sim, f: () => boolean, max: number) => { let i = 0; for (; i < max && !f(); i++) s.step(); return i < max; };
const pair = (seed: number, gap = 1) => { const s = new Sim(seed), a = s.spawn(profileById('vic'), { x: 0, y: 0, z: 0 }, 0)!, b = s.spawn(profileById('mara'), { x: 0, y: 0, z: gap }, Math.PI)!; steps(s, 30); return { s, a, b, ev: log(s) }; };

describe('combos', () => {
  it('named strings land and are announced with a count', () => { const ev: SimEvent[] = []; for (const seed of [1, 2, 3]) { const p = pair(seed, 1.2); p.s.startFight(p.a, p.b); steps(p.s, 60 * 12); ev.push(...p.ev); p.s.dispose(); } const c = ev.filter((e) => e.type === 'COMBO'); expect(c.length).toBeGreaterThan(0); expect(c.every((e) => e.data.count! >= 3 && e.data.name)).toBe(true); });
  it.each(['hook', 'uppercut', 'knee', 'backfist'])('%s reaches somebody', (id) => { let hits = 0; for (let i = 0; i < 4; i++) { const p = pair(20 + i); p.a.rival = p.b.id; p.a.set('approach'); p.a.beginMove(MOVES[id]!); let hit = false; for (let k = 0; k < 60 && !hit; k++) { p.s.step(); hit = p.a.moveHit; } if (hit) hits++; p.s.dispose(); } expect(hits).toBeGreaterThan(1); });
});
describe('pulling limbs off', () => {
  it('takes effort, blames the one who pulled, and leaves them holding it', () => {
    const { s, a, b, ev } = pair(4); b.stamina = 30; b.balance = 0; b.fall(a.id, 'fist'); until(s, () => !b.upright && b.rag.pos('chest').y < 0.6, 200); let held = false, came = false;
    for (let t = 0; t < 8 && !came; t++) { a.rival = b.id; a.set('approach'); until(s, () => dist(a.rag.pos('pelvis'), b.rag.pos('foreArmL')) < 1.3, 240); if (!a.startGrapple(b)) { steps(s, 20); continue; } held = true; b.stamina = 5; a.hold!.need = 0.7; until(s, () => !a.hold, 200); came = ev.some((e) => e.type === 'LIMB_LOST'); }
    expect(held).toBe(true); expect(came).toBe(true); const e = ev.find((x) => x.type === 'LIMB_LOST')!; expect([e.source, e.instigator, e.victim]).toEqual(['rip', a.id, b.id]); expect(b.grippedBy).toBeNull(); expect(a.grip?.item.owner).toBe(b.id); s.dispose();
  });
  it('nobody stays attached when either one is taken away', () => { for (const gone of ['a', 'b'] as const) { const p = pair(5, 0.8); expect(p.a.startGrapple(p.b)).toBe(true); p.s.remove(p[gone]); steps(p.s, 30); const left = gone === 'a' ? p.b : p.a; expect(left.hold).toBeNull(); expect(left.grippedBy).toBeNull(); p.s.dispose(); } });
});
describe('knives', () => {
  it('get picked up and used, and the blood is on the right hands', () => { const ev: SimEvent[] = []; let holder = ''; for (const seed of [2, 6]) { const p = pair(seed); p.a.takeGrip(p.s.addProp('knife', p.a.rag.pos('foreArmR')), 'R'); holder = p.a.id; p.a.rival = p.b.id; p.a.set('approach'); p.a.beginMove(MOVES.stab!); steps(p.s, 50); ev.push(...p.ev); p.s.dispose(); } const st = ev.filter((e) => e.type === 'STABBED'); expect(st.length).toBeGreaterThan(0); expect(st.every((e) => e.instigator === holder && e.source === 'knife')).toBe(true); });
  it('stick in, stay in, and can be pulled out', () => { const { s, b } = pair(7), k = s.addProp('knife', { x: 1, y: 1, z: 1 }); s.stick(k, b, 'chest', { x: 0, y: 0, z: 1 }); steps(s, 60); expect(k.stuck?.npc).toBe(b.id); expect(dist(k.body.translation(), b.rag.pos('chest'))).toBeLessThan(0.3); expect(until(s, () => !k.stuck, 60 * 8)).toBe(true); s.remove(b); steps(s, 10); expect(k.heldBy).toBeNull(); s.dispose(); });
  it('a thrown one sticks and blames the thrower', () => { let ok = 0; for (let i = 0; i < 4; i++) { const { s, a, b, ev } = pair(30 + i, 3), k = s.addProp('knife', { x: 0, y: 1.3, z: 0.6 }); s.launch(k, b, a.id); steps(s, 40); if (ev.some((e) => e.type === 'STABBED' && e.instigator === a.id && e.victim === b.id) && k.stuck) ok++; s.dispose(); } expect(ok).toBeGreaterThan(1); });
});
describe('the dog', () => {
  it('chases, bites, and the player gets the blame', () => { const { s, ev } = pair(8, 2); s.unleash(OPERATOR); expect(until(s, () => ev.some((e) => e.type === 'DOG_BITE'), 60 * 12)).toBe(true); expect(ev.filter((e) => e.type === 'DOG_BITE' || e.type === 'DOG_LOOSE').every((e) => e.instigator === OPERATOR && e.source === 'dog')).toBe(true); s.dispose(); });
  it('never bites its owner, and goes for who it is pointed at', () => { const { s, a, b, ev } = pair(9, 2); s.unleash(a.id, b.id); steps(s, 60 * 10); const v = ev.filter((e) => e.type === 'DOG_BITE').map((e) => e.victim); expect(v.length).toBeGreaterThan(0); expect(v).not.toContain(a.id); s.dispose(); });
  it('stays called off, even when someone kicks it on the way out', () => { const { s, b, ev } = pair(12, 3), d = s.unleash(OPERATOR, b.id); steps(s, 30); d.callOff(); steps(s, 10); d.hurt(b.id, { x: 50, y: 50, z: 0 }); const n = ev.filter((e) => e.type === 'DOG_BITE').length; expect(until(s, () => !s.dog, 60 * 13)).toBe(true); expect(ev.filter((e) => e.type === 'DOG_BITE')).toHaveLength(n); s.dispose(); });
  it('can be thrown, stunned and called off, but not killed', () => { const { s, b } = pair(10, 3), d = s.unleash(OPERATOR, b.id); steps(s, 40); d.hurt(b.id, { x: 60, y: 60, z: 0 }); expect(d.state).toBe('stun'); expect(until(s, () => d.state !== 'stun', 200)).toBe(true); expect(s.startGrab({ dog: d }, d.pos)).toBe(true); expect(d.state).toBe('held'); s.moveGrab({ x: 0, y: 2, z: 1 }); steps(s, 30); s.releaseGrab(); expect(until(s, () => d.awake, 400)).toBe(true); d.callOff(); expect(until(s, () => s.dog === null, 900)).toBe(true); s.dispose(); });
  it('a brawl with the dog loose stays in the room, repeats exactly, and resets clean', () => {
    const run = () => { const s = new Sim(77), ev = log(s); for (const id of ['mara', 'vic', 'len']) s.spawn(profileById(id)); s.addProp('knife', { x: 0, y: 0.2, z: -1 }); s.startFight(s.npcs[0]!, s.npcs[1]!); s.unleash(); steps(s, 60 * 12); for (const n of s.npcs) { const p = n.rag.pos('pelvis'); expect(Number.isFinite(p.x + p.y + p.z)).toBe(true); expect(Math.abs(p.x)).toBeLessThan(10); } const out = ev.map((e) => `${e.type}${e.instigator}${e.victim}${e.source}`).join(); expect(s.recoveredFromEscape).toBe(0); s.reset(1); expect(s.dog).toBeNull(); const c = s.counts(); s.dispose(); const f = new Sim(1); expect(c).toEqual(f.counts()); f.dispose(); return out; };
    expect(run()).toBe(run());
  });
});
describe('driving a fighter', () => {
  it('moves where the player says and does nothing on its own', () => { const { s, a, b, ev } = pair(11, 2.5); s.takeOver(a.id); steps(s, 60 * 3); expect(ev.some((e) => e.instigator === a.id)).toBe(false); const from = a.rag.pos('pelvis'); a.pilot!.x = -1; steps(s, 90); expect(a.rag.pos('pelvis').x).toBeLessThan(from.x - 1); expect(b.conscious).toBe(true); s.dispose(); });
  it('hitting someone starts a fight, and it is the driven fighter’s fault', () => { const { s, a, b, ev } = pair(12, 1); s.takeOver(a.id); for (let i = 0; i < 12 && !b.rival; i++) { s.press('punch'); steps(s, 25); } expect(b.rival).toBe(a.id); expect(ev.find((e) => e.type === 'FIGHT_ASSIGNED')?.instigator).toBe(a.id); s.breakUp(a.id); expect(a.pilot).not.toBeNull(); s.takeOver(null); expect(a.pilot).toBeNull(); s.dispose(); });
  it('grab picks up a knife, then punch stabs', () => { const { s, a, b, ev } = pair(13, 1.6); s.addProp('knife', { x: 0.2, y: 0.1, z: 0.4 }); s.takeOver(a.id); steps(s, 20); s.press('grab'); steps(s, 20); expect(a.grip?.item.kind).toBe('knife'); for (let i = 0; i < 14 && !ev.some((e) => e.type === 'STABBED'); i++) { const d = b.rag.pos('pelvis'), m = a.rag.pos('pelvis'), L = Math.hypot(d.x - m.x, d.z - m.z); a.pilot!.x = L > 1 ? (d.x - m.x) / L : 0; a.pilot!.z = L > 1 ? (d.z - m.z) / L : 0; s.press('punch'); steps(s, 25); } expect(ev.some((e) => e.type === 'STABBED' && e.instigator === a.id)).toBe(true); s.dispose(); });
});
