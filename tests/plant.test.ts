import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { profileById, ROSTER } from '../src/content/profiles.ts';
import { ARENA, BOXES, floorHeight, inSteel, onStair, RAMP_TILT, route, SPAWNS, STAIR, STEEL } from '../src/sim/arena.ts';
import { OPERATOR, type SimEvent, WORLD } from '../src/sim/events.ts';
import type { V3 } from '../src/sim/math.ts';
import { PART_IDS } from '../src/sim/rig.ts';
import { Sim } from '../src/sim/sim.ts';
beforeAll(async () => { await RAPIER.init(); });
const v = (x: number, y: number, z: number): V3 => ({ x, y, z });
const steps = (s: Sim, n: number) => { for (let i = 0; i < n; i++) s.step(); }, until = (s: Sim, f: () => boolean, max: number) => { let i = 0; for (; i < max && !f(); i++) s.step(); return i < max; };
const log = (s: Sim) => { const ev: SimEvent[] = []; s.onEvent = (e) => ev.push(e); return ev; };

describe('layout', () => {
  it('spawn spots are clear of everything and of each other', () => {
    for (const p of SPAWNS) { expect(floorHeight(p.x, p.z)).toBe(0); for (const b of BOXES) { const hz = b.look === 'ramp' ? (STAIR.toe - STAIR.back) / 2 : b.half.z, cz = b.look === 'ramp' ? (STAIR.toe + STAIR.back) / 2 : b.at.z; expect(Math.abs(p.x - b.at.x) < b.half.x + 0.5 && Math.abs(p.z - cz) < hz + 0.5, b.id).toBe(false); } for (const q of SPAWNS) if (p !== q) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThan(1.3); }
  });
  it('has a clear fighting floor', () => { for (let x = -6; x <= 6; x += 0.5) for (let z = -6; z <= 6; z += 0.5) expect(floorHeight(x, z)).toBe(0); });
  it('stairs meet the floor and the gallery', () => { for (const b of BOXES.filter((x) => x.look === 'ramp')) { const c = Math.cos(RAMP_TILT), s = Math.sin(RAMP_TILT); expect(b.at.y + b.half.y * c + b.half.z * s).toBeCloseTo(ARENA.ledge.top, 3); expect(b.at.z + b.half.y * s - b.half.z * c).toBeCloseTo(STAIR.back, 3); expect(b.at.y + b.half.y * c - b.half.z * s).toBeCloseTo(0, 3); expect(b.at.z + b.half.y * s + b.half.z * c).toBeCloseTo(STAIR.toe, 3); } });
  it('physics and the drawn floor agree everywhere', () => {
    const s = new Sim(1); s.step(); let worst = 0; for (let x = -9.2; x <= 9.2; x += 0.4) for (let z = -9.2; z <= 9.2; z += 0.4) { if (BOXES.some((b) => b.look !== 'ramp' && (Math.abs(Math.abs(x - b.at.x) - b.half.x) < 0.05 || Math.abs(Math.abs(z - b.at.z) - b.half.z) < 0.05))) continue; const h = s.world.castRay(new RAPIER.Ray(v(x, 7, z), v(0, -1, 0)), 9, true)!; worst = Math.max(worst, Math.abs(7 - h.timeOfImpact - floorHeight(x, z))); } expect(worst).toBeLessThan(0.02); s.dispose();
  });
  it('never sends anyone somewhere that is not a place', () => { const pts = [...SPAWNS, v(0, 2.2, -8), v(-8, 1.1, -4.8), v(8.5, 1.65, 2), v(0, 0, 8), v(NaN, 0, 0), v(0, 0, -Infinity)]; for (let x = -9.5; x <= 9.5; x += 0.5) for (let z = -9.5; z <= 9.5; z += 0.5) for (const q of pts) for (const r of [route(v(x, floorHeight(x, z), z), q), route(q, v(x, floorHeight(x, z), z))]) expect(Number.isFinite(r.x + r.y + r.z)).toBe(true); });
});

describe('stairs', () => {
  for (const x of [-8, 8]) for (const id of ['vic', 'boone']) it(`${id} goes up and comes down at x=${x} on their feet`, () => {
    const s = new Sim(17), a = s.spawn(profileById(id), v(x * 0.6, 0, 0))!, b = s.spawn(profileById('len'), v(x, 2.2, -8.2))!; let slips = 0; s.onEvent = (e) => { if (e.type === 'KNOCKDOWN' && onStair(a.rag.pos('pelvis').x, a.rag.pos('pelvis').z)) slips++; }; steps(s, 20); a.rival = b.id;
    expect(until(s, () => a.groundY > 2.15 && a.rag.pos('pelvis').z < -7, 60 * 15), 'up').toBe(true); expect(slips).toBe(0);
    s.remove(b); const c = s.spawn(profileById('len'), v(x * 0.5, 0, 1))!; a.rival = c.id; expect(until(s, () => a.groundY < 0.1 && a.rag.pos('pelvis').z > -2.6, 60 * 16), 'down').toBe(true); expect(s.recoveredFromEscape).toBe(0); s.dispose();
  }, 30_000);
  it('two people a floor apart find each other and get on with it', () => { const s = new Sim(5), a = s.spawn(ROSTER[1]!, v(0, 0, 0))!, b = s.spawn(ROSTER[4]!, v(2, 2.2, -8.2))!, ev = log(s); steps(s, 30); s.startFight(a, b); expect(until(s, () => ev.some((e) => e.type === 'HIT'), 60 * 25)).toBe(true); s.dispose(); }, 30_000);
  it('the dog takes the stairs too', () => { const s = new Sim(6), b = s.spawn(ROSTER[2]!, v(3, 2.2, -8.2))!, ev = log(s); steps(s, 20); s.unleash(OPERATOR, b.id); expect(until(s, () => ev.some((e) => e.type === 'DOG_BITE'), 60 * 20)).toBe(true); s.dispose(); }, 30_000);
  it('someone without a leg still drags themselves up', () => { const s = new Sim(7), a = s.spawn(ROSTER[0]!, v(-8, 0, -1.6))!, b = s.spawn(ROSTER[1]!, v(-8, 2.2, -8.2))!; steps(s, 20); s.detach(a, 'kneeL'); a.rival = b.id; s.takeOver(b.id); expect(until(s, () => a.groundY > 2.15 && a.rag.pos('pelvis').z < -7, 60 * 40)).toBe(true); s.dispose(); }, 60_000);
  it('finds the way from every corner of the plant to every other', () => {
    // Walk the route as a point, the way a fighter would. It has to arrive, without crossing anything solid.
    const spots = [v(0, 0, -1.58), v(5.7, 0, -5), v(8.8, 0, 5.6), v(-8.8, 0, 5.6), v(7.2, 0, 2.7), v(-8, 0, -1), v(8, 2.2, -8.2), v(-8, 2.2, -8.2), v(0, 2.2, -8.2), v(8, 1.1, -4.8), v(-8, 1.1, -4.8), v(6.6, 0, -2.2), v(0, 0, 5.6), v(9, 0, 0.3)];
    for (const a of spots) for (const b of spots) { let p = { ...a }, i = 0; for (; i < 900 && Math.hypot(b.x - p.x, b.z - p.z) > 0.3; i++) { const n = route(p, b), dx = n.x - p.x, dz = n.z - p.z, L = Math.hypot(dx, dz) || 1, step = Math.min(0.06, L); const q = v(p.x + (dx / L) * step, 0, p.z + (dz / L) * step); q.y = floorHeight(q.x, q.z); expect(Math.abs(q.y - p.y), `step at ${q.x.toFixed(1)},${q.z.toFixed(1)} from ${JSON.stringify(a)} to ${JSON.stringify(b)}`).toBeLessThan(0.3); p = q; } expect(i, `${JSON.stringify(a)} to ${JSON.stringify(b)}`).toBeLessThan(900); }
  });
  it('hiding on a machine does not work for long', () => { const s = new Sim(11), a = s.spawn(ROSTER[1]!, v(4, 0, 2))!, b = s.spawn(ROSTER[4]!, v(8.7, 1.65, 2.7))!; steps(s, 20); s.takeOver(b.id); a.rival = b.id; expect(until(s, () => b.groundY < 0.2, 60 * 25)).toBe(true); s.dispose(); }, 30_000);
});

describe('molten steel', () => {
  it('nobody wanders in by themselves, idle or fighting next to it', () => {
    for (const seed of [23, 24]) { const s = new Sim(seed), all = [-3, -1, 1, 3].map((x, i) => s.spawn(ROSTER[i]!, v(x, 0, 5.4), Math.PI)!), ev = log(s); steps(s, 60 * 14); expect(ev.filter((e) => e.type === 'STEEL_SPLASH')).toHaveLength(0); void all; s.dispose(); }
  }, 60_000);
  it('burns, throws you out, and remembers who put you there', () => {
    const s = new Sim(3), a = s.spawn(ROSTER[1]!, v(0, 0, 4))!, ev = log(s); steps(s, 30); s.startGrab({ npc: a, part: 'chest' }, a.rag.pos('chest')); s.moveGrab(v(0, 2, 8.2)); steps(s, 50); s.releaseGrab(); expect(until(s, () => ev.some((e) => e.type === 'STEEL_SPLASH'), 180)).toBe(true);
    const e = ev.find((x) => x.type === 'STEEL_SPLASH')!; expect(e.instigator).toBe(OPERATOR); expect(e.source).toBe('steel'); expect(a.stamina).toBeLessThan(70); expect(until(s, () => PART_IDS.every((p) => !a.rag.has(p) || !inSteel(a.rag.pos(p).x, a.rag.pos(p).z)), 60 * 8)).toBe(true); s.dispose();
  });
  it('blames whoever did it last', () => { const s = new Sim(12), a = s.spawn(ROSTER[1]!, v(0, 0, 4))!, b = s.spawn(ROSTER[2]!, v(4, 0, 0))!, ev = log(s); steps(s, 20); const dunk = () => { for (const id of PART_IDS) { const q = a.rag.parts[id].body, p = q.translation(), c = a.rag.pos('pelvis'); q.setTranslation(v(p.x - c.x, Math.max(0.1, p.y - c.y + 0.5), p.z - c.z + 8.2), true); q.setLinvel(v(0, 0, 0), true); } }; a.influence = { by: b.id, source: 'fist', t: s.time }; dunk(); steps(s, 70); a.influence = { by: OPERATOR, source: 'hand', t: s.time }; const c = a.rag.pos('pelvis'); for (const id of PART_IDS) if (a.rag.has(id)) a.rag.parts[id].body.setLinvel(v(-c.x, 4.9, 8.2 - c.z), true); steps(s, 80); const by = ev.filter((e) => e.type === 'STEEL_SPLASH').map((e) => e.instigator); expect(by[0]).toBe(b.id); expect(by.at(-1)).toBe(OPERATOR); s.dispose(); });
  it('a body left in there still gets out', () => { const s = new Sim(4), a = s.spawn(ROSTER[3]!, v(0, 0, 4))!; steps(s, 20); s.kill(a); for (const id of PART_IDS) { const b = a.rag.parts[id].body, p = b.translation(); b.setTranslation(v(p.x, p.y + 0.6, p.z + 4.4), true); } expect(until(s, () => a.rag.pos('pelvis').z < STEEL.minZ - 0.3, 60 * 10)).toBe(true); s.dispose(); });
  it('eats limbs and knives, spits out cans, and only offends the dog', () => {
    const s = new Sim(8), can = s.addProp('can', v(1, 1, 8.2)), knife = s.addProp('knife', v(-1, 1, 8.2)), b = s.spawn(ROSTER[0]!)!; let top = 0; for (let i = 0; i < 90; i++) { s.step(); top = Math.max(top, can.body.translation().y); } expect(top).toBeGreaterThan(1.3); expect(s.loose).not.toContain(knife);
    const d = s.unleash(OPERATOR, b.id); for (const x of [d.torso, d.head]) x.setTranslation(v(0, 0.6, 8.2), true); expect(until(s, () => d.scalded > 0, 60)).toBe(true); steps(s, 60); expect(s.dog).toBe(d); expect(d.pos.z).toBeLessThan(7); s.dispose();
  });
  it('blames nobody when it is nobody’s fault', () => { const s = new Sim(9), a = s.spawn(ROSTER[2]!, v(0, 0.2, 8))!, ev = log(s); expect(until(s, () => ev.some((e) => e.type === 'STEEL_SPLASH'), 60)).toBe(true); expect(ev.find((e) => e.type === 'STEEL_SPLASH')!.instigator).toBe(WORLD); void a; s.dispose(); });
});
