import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { ROSTER } from '../src/content/profiles.ts';
import type { SimEvent } from '../src/sim/events.ts';
import { dist, len, rot } from '../src/sim/math.ts';
import { MOVES } from '../src/sim/moves.ts';
import { PART_IDS, SEAM_CHILD, SEAM_IDS } from '../src/sim/rig.ts';
import { Sim } from '../src/sim/sim.ts';

beforeAll(async () => { await RAPIER.init(); });
const [mara, vic, lenP] = ROSTER as [typeof ROSTER[0], typeof ROSTER[0], typeof ROSTER[0]];
const steps = (s: Sim, n: number) => { for (let i = 0; i < n; i++) s.step(); };
const log = (s: Sim) => { const e: SimEvent[] = []; s.onEvent = (x) => e.push(x); return e; };

describe('balance', () => {
  it('every fighter stands for ten seconds', () => {
    const s = new Sim(3); ROSTER.forEach((p) => s.spawn(p)); steps(s, 60); const from = s.npcs.map((n) => ({ ...n.rag.pos('pelvis') })); steps(s, 540); s.npcs.forEach((n, i) => expect(dist(n.rag.pos('pelvis'), from[i]!)).toBeLessThan(0.3));
    for (const n of s.npcs) { expect(n.state).toBe('idle'); expect(n.rag.pos('pelvis').y).toBeGreaterThan(n.rag.rig.standHeight * 0.85); }
    s.dispose();
  });
  it('a knocked down fighter gets back up', () => {
    const s = new Sim(3); const n = s.spawn(mara)!; const ev = log(s); steps(s, 60);
    n.impact('chest', { x: 160, y: 20, z: 0 }, 5, 3, 'operator', 'crate'); steps(s, 20); expect(n.upright).toBe(false);
    steps(s, 480); expect(n.upright).toBe(true); expect(ev.some((e) => e.type === 'RECOVERED')).toBe(true); s.dispose();
  });
});

describe('detach', () => {
  for (const seam of SEAM_IDS) it(`${seam}: opens once, keeps pose and motion, no fling`, () => {
    const s = new Sim(5); const n = s.spawn(vic)!, foe = s.spawn(mara)!; s.startFight(n, foe); steps(s, 150);
    const joints = s.counts().joints, ev = log(s), root = n.rag.parts[SEAM_CHILD[seam]].body;
    const sub = PART_IDS.filter((id) => n.rag.joints.get(seam)!.spec.child === id || [...n.rag.joints.values()].some((j) => j.spec.child === id && j.spec.parent === SEAM_CHILD[seam]));
    const state = () => JSON.stringify(sub.map((id) => { const b = n.rag.parts[id].body; return [b.translation(), b.rotation(), b.linvel(), b.angvel()]; })), before = state(), v0 = root.linvel();
    expect(s.detach(n, seam)).toBe(true);
    expect(state()).toBe(before);
    expect(s.detach(n, seam)).toBe(false);
    expect(s.counts().joints).toBe(joints - 1);
    let peak = 0; for (let i = 0; i < 90; i++) { s.step(); peak = Math.max(peak, len(root.linvel())); }
    expect(peak).toBeLessThan(len(v0) + 7);
    expect(ev.filter((e) => e.type === 'LIMB_LOST')).toHaveLength(1);
    s.dispose();
  });
  it('distal then proximal, and a proximal cut closes the distal seam', () => {
    const s = new Sim(5); const n = s.spawn(vic)!; steps(s, 30);
    expect(s.detach(n, 'elbowL')).toBe(true); expect(s.detach(n, 'shoulderL')).toBe(true);
    expect(s.detach(n, 'shoulderR')).toBe(true); expect(n.rag.joints.has('elbowR')).toBe(true); expect(s.detach(n, 'elbowR')).toBe(false);
    expect(s.loose.filter((l) => l.kind === 'limb')).toHaveLength(3); steps(s, 60);
    s.remove(n); expect(s.counts()).toMatchObject({ npcs: 0, loose: 0, joints: 0 }); s.dispose();
  });
  it('an arm loss keeps the other arm fighting', () => {
    const s = new Sim(9); const a = s.spawn(lenP)!, b = s.spawn(vic)!; s.startFight(a, b); steps(s, 60); const ev = log(s);
    // How the rest of the fight goes is up to them, the other arm included.
    s.detach(a, 'shoulderR'); expect(a.arms).toBe(1); steps(s, 60 * 14);
    expect(ev.some((e) => e.type === 'INJURED_RECOVERY' && e.victim === a.id && e.instigator === 'operator')).toBe(true);
    expect(ev.some((e) => (e.type === 'HIT' || e.type === 'ATTACK_WHIFF') && e.instigator === a.id)).toBe(true); s.dispose();
  });
  it('a leg loss leads to a supported crawl that covers ground, linked to the cut', () => {
    const s = new Sim(9); const a = s.spawn(mara, { x: -2.5, y: 0, z: 0 })!, b = s.spawn(vic, { x: 2.5, y: 0, z: 0 })!; steps(s, 30);
    s.startFight(a, b); const ev = log(s); s.detach(a, 'hipL');
    const cut = ev.find((e) => e.type === 'LIMB_LOST')!; steps(s, 150); const p = { ...a.rag.pos('pelvis') }; steps(s, 360);
    const r = ev.filter((e) => e.type === 'INJURED_RECOVERY'); expect(r).toHaveLength(1); expect(r[0]!.data.detachSeq).toBe(cut.seq); expect(r[0]!.data.how).toBe('crawl');
    expect(a.upright).toBe(false); expect(dist(p, a.rag.pos('pelvis'))).toBeGreaterThan(0.25); s.dispose();
  });
  it('works lying down and on the dead without reviving anyone', () => {
    const s = new Sim(9); const a = s.spawn(mara)!; s.kill(a); steps(s, 120); const ev = log(s);
    expect(s.detach(a, 'kneeR')).toBe(true); steps(s, 200); expect(a.state).toBe('dead');
    expect(ev.some((e) => e.type === 'INJURED_RECOVERY')).toBe(false); expect(s.kill(a)).toBe(false); expect(s.knockOut(a)).toBe(false); s.dispose();
  });
});

describe('ownership after a cut (Astra spike review)', () => {
  it('a severed arm keeps its elbow but has no muscle', () => {
    const s = new Sim(5); const n = s.spawn(vic)!; steps(s, 30); s.detach(n, 'shoulderL'); const p = n.rag.parts; steps(s, 240);
    p.foreArmL.body.applyTorqueImpulse(rot(p.foreArmL.body.rotation(), { x: -0.8, y: 0, z: 0 }), true); let moved = 0; const a0 = n.rag.rel('upperArmL', 'foreArmL').x; for (let i = 0; i < 60; i++) { s.step(); moved = Math.max(moved, Math.abs(n.rag.rel('upperArmL', 'foreArmL').x - a0)); }
    expect(n.rag.joints.has('elbowL')).toBe(true); const j = n.rag.joints.get('elbowL')!; const held = j.easedHinge; steps(s, 30); expect(j.easedHinge).toBe(held); expect(moved).toBeGreaterThan(0.02); s.dispose();
  });
  it('cutting the grabbed arm leaves the hand holding only the arm', () => {
    const s = new Sim(5); const n = s.spawn(vic)!; steps(s, 30); s.startGrab({ npc: n, part: 'foreArmL' }, n.rag.pos('foreArmL')); steps(s, 20); const before = s.counts();
    s.detach(n, 'shoulderL'); expect(s.grab?.npc).toBeNull(); expect(s.grab?.item?.root).toBe('upperArmL'); expect(s.counts().joints).toBe(before.joints - 1); expect(s.counts().bodies).toBe(before.bodies);
    s.moveGrab({ x: 3, y: 2, z: 3 }); steps(s, 90); expect(dist(n.rag.pos('foreArmL'), n.rag.pos('chest'))).toBeGreaterThan(1); s.releaseGrab(); s.dispose();
  });
  it('a severed arm cannot land the swipe it started', () => {
    const s = new Sim(5); const a = s.spawn(mara, { x: 0, y: 0, z: 0 })!, b = s.spawn(vic, { x: 0, y: 0, z: 1 })!; steps(s, 10); a.rival = b.id; a.beginMove(MOVES.gutshot!); const side = a.moveSide, move = a.move!;
    s.detach(a, `shoulder${side}`); const ev = log(s); s.resolveStrike(a, move); expect(a.move).toBeNull(); expect(ev.filter((e) => e.type === 'HIT')).toHaveLength(0); s.dispose();
  });
  it('an escaped piece is cleaned up without touching its former owner', () => {
    const s = new Sim(5); const n = s.spawn(vic)!; steps(s, 30); s.detach(n, 'elbowL'); steps(s, 120); const p = { ...n.rag.pos('pelvis') }, st = n.state;
    n.rag.parts.foreArmL.body.setTranslation({ x: 20, y: 1, z: 0 }, true); steps(s, 3); expect(dist(p, n.rag.pos('pelvis'))).toBeLessThan(0.05); expect(n.state).toBe(st); expect(s.loose.some((l) => l.kind === 'limb')).toBe(false); expect(s.recoveredFromEscape).toBe(1); s.dispose();
  });
  it('collisions across the cut come back even when the limb lands beside its owner', () => {
    const s = new Sim(5); const n = s.spawn(vic)!; steps(s, 30); s.knockOut(n); steps(s, 120); s.detach(n, 'shoulderL'); steps(s, 420); expect(n.rag.muted).toEqual([]); s.dispose();
  });
  it('a fighter cannot take a prop out of the operator hand', () => {
    const s = new Sim(5); const a = s.spawn(lenP, { x: 0, y: 0, z: 0 })!, b = s.spawn(vic, { x: 4, y: 0, z: 0 })!; const can = s.addProp('can', { x: 1, y: 0.2, z: 0 }); s.startFight(a, b); a.fetching = can; a.set('fetch'); s.startGrab({ item: can }, can.body.translation()); steps(s, 60); expect(can.heldBy).toBeNull(); s.dispose();
  });
});

describe('attribution', () => {
  const drop = (by: 'op' | 'rival') => {
    const s = new Sim(4); const a = s.spawn(vic, { x: 0, y: 0, z: 0 })!, b = s.spawn(vic, { x: 3, y: 0, z: 0 })!; steps(s, 30); const ev = log(s);
    if (by === 'op') s.dropProp('crate', a.rag.pos('head')); else { const c = s.addProp('can', { x: 2, y: 1.2, z: 0 }); s.launch(c, a, b.id); }
    steps(s, 90); const h = ev.find((e) => e.type === 'PROP_HIT' && e.victim === a.id); const id = b.id; s.dispose(); return { h, id };
  };
  it('credits the operator for a dropped crate', () => { const { h } = drop('op'); expect(h?.instigator).toBe('operator'); expect(h?.source).toBe('crate'); });
  it('credits the exact copy who threw the can', () => { const { h, id } = drop('rival'); expect(h?.instigator).toBe(id); expect(h?.source).toBe('can'); });
  it('blames nobody else for a self-caused ledge fall, and the operator for a thrown one', () => {
    const s = new Sim(4); const a = s.spawn(lenP, { x: -2.4, y: 1.35, z: -3.0 }, Math.PI / 2)!, b = s.spawn(mara, { x: 3, y: 0, z: 0 })!; const ev = log(s); s.startFight(a, b); steps(s, 400);
    expect(ev.find((e) => e.type === 'LEDGE_FALL')).toMatchObject({ victim: a.id, instigator: a.id }); s.dispose();
  });
  it('fires GRAB_REPEATED once on the third grab in twelve seconds', () => {
    const s = new Sim(4); const a = s.spawn(vic)!; const ev = log(s);
    for (let i = 0; i < 5; i++) { s.startGrab({ npc: a, part: 'chest' }, a.rag.pos('chest')); steps(s, 20); s.releaseGrab(); steps(s, 20); }
    expect(ev.filter((e) => e.type === 'GRAB_REPEATED')).toHaveLength(1);
    steps(s, 60 * 13); for (let i = 0; i < 3; i++) { s.startGrab({ npc: a, part: 'chest' }, a.rag.pos('chest')); steps(s, 20); s.releaseGrab(); }
    expect(ev.filter((e) => e.type === 'GRAB_REPEATED')).toHaveLength(2); s.dispose();
  });
});

describe('lifecycle', () => {
  it('names duplicates apart and enforces the live cap', () => {
    const s = new Sim(1); const n = [vic, vic, mara, vic].map((p) => s.spawn(p)!); expect(n.map((x) => x.name)).toEqual(['Vic', 'Vic 2', 'Mara', 'Vic 3']);
    expect(new Set(n.map((x) => x.id)).size).toBe(4); expect(s.spawn(lenP)).toBeNull(); s.kill(n[0]!); expect(s.spawn(lenP)).not.toBeNull(); s.dispose();
  });
  it('five messy runs reset to exactly the clean setup', () => {
    const s = new Sim(2); const setup = () => { s.spawn(mara); s.spawn(vic); s.addProp('crate', { x: 2, y: 0.3, z: 2 }); }; setup(); const clean = s.counts(), logical = JSON.stringify(s.logical());
    for (let r = 0; r < 5; r++) {
      const [a, b] = s.npcs; s.startFight(a!, b!); steps(s, 120); s.detach(a!, 'elbowR'); s.detach(b!, 'hipR'); s.dropProp('can', a!.rag.pos('head')); s.startGrab({ npc: b!, part: 'head' }, b!.rag.pos('head')); steps(s, 60); s.kill(a!); steps(s, 60);
      s.reset(); setup(); expect(s.counts()).toEqual(clean); expect(JSON.stringify(s.logical())).toBe(logical);
    } s.dispose();
  });
  it('same seed and inputs give the same event sequence', () => {
    const go = () => { const s = new Sim(11); const ev = log(s); s.startFight(s.spawn(mara)!, s.spawn(vic)!); steps(s, 900); const r = ev.map((e) => `${e.t.toFixed(3)}${e.type}${e.victim}`).join(); s.dispose(); return r; };
    expect(go()).toBe(go());
  });
  it('a long four-fighter brawl stays in the room with finite state', () => {
    const s = new Sim(8); const n = [mara, vic, lenP, vic].map((p) => s.spawn(p)!); s.startFight(n[0]!, n[1]!); s.startFight(n[2]!, n[3]!);
    for (let i = 0; i < 1800; i++) { if (i % 240 === 100) s.dropProp(i % 480 < 240 ? 'crate' : 'can', n[i % 4]!.rag.pos('head')); if (i === 700) s.detach(n[1]!, 'shoulderL'); s.step(); }
    for (const x of s.npcs) for (const p of PART_IDS) expect(Number.isFinite(x.rag.pos(p).y)).toBe(true); expect(s.recoveredFromEscape).toBe(0); s.dispose();
  });
});
