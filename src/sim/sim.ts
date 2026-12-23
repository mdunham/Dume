// Deterministic-order fixed-step simulation. No DOM, timers or renderer here, so it runs headless in tests.
import RAPIER from '@dimforge/rapier3d-compat';
import type { Collider, ImpulseJoint, RigidBody, World } from '@dimforge/rapier3d-compat';
import type { FighterProfile } from '../content/schema.ts';
import { ARENA, BOXES, RAMP_TILT, SPAWNS } from './arena.ts';
import { type ActorId, type EventType, type Influence, OPERATOR, type SimEvent, type Source, WORLD } from './events.ts';
import { add, clamp, dist, flat, len, mul, norm, qinv, qy, qz, type Q4, Rng, rot, sub, type V3 } from './math.ts';
import type { Move } from './moves.ts';
import { Npc } from './npc.ts';
import { MAX_SLOTS, motor, PROP_GROUPS, STATIC_GROUPS } from './ragdoll.ts';
import { isArmSeam, PART_IDS, type PartId, SEAM_IDS, type SeamId } from './rig.ts';

export const DT = 1 / 60;
/** Chosen from scripts/spike.ts: see docs/physics-spike.md. */
export const SOLVER = { outer: 4, inner: 4, substeps: 2 };
export const GRAB_SPEED = 9;
export const DEFAULT_NPC_CAP = 4;
export const MAX_PROPS = 10;
export const MAX_DETACHED = 12;

export type LooseKind = 'crate' | 'can' | 'limb';
export interface Loose {
  id: string; kind: LooseKind; body: RigidBody; colliders: Collider[]; radius: number; mass: number;
  influence: Influence | null; heldBy: ActorId | null;
  vel: V3; prev: { p: V3; q: Q4 };
  /** For limbs: whose it was, and which piece. */
  owner?: ActorId; root?: PartId; parts?: PartId[];
}
export type Owner = { kind: 'static'; id: string } | { kind: 'npc'; npc: Npc; part: PartId } | { kind: 'loose'; item: Loose; body?: { vel: V3 }; part?: PartId };
export interface Fight { id: number; a: ActorId; b: ActorId; by: ActorId; over: boolean }
export interface Fx { kind: 'blood' | 'spark' | 'dust' | 'spurt'; at: V3; dir: V3; power: number; npc?: ActorId; part?: PartId }
interface Grab { anchor: RigidBody; body: RigidBody; joint: ImpulseJoint; target: V3; local: V3; npc: Npc | null; item: Loose | null; part: PartId | null }

const PART_RADIUS: Partial<Record<PartId, number>> = { head: 0.17, chest: 0.27, pelvis: 0.22 };

export class Sim {
  world!: World; events!: InstanceType<typeof RAPIER.EventQueue>;
  rng!: Rng; seed: number;
  time = 0; tick = 0;
  npcs: Npc[] = []; loose: Loose[] = []; fights: Fight[] = [];
  owners = new Map<number, Owner>();
  outbox: SimEvent[] = []; fx: Fx[] = [];
  npcCap = DEFAULT_NPC_CAP;
  operatorAt: V3 = { x: 0, y: 2, z: 8 };
  grab: Grab | null = null;
  recoveredFromEscape = 0;
  private seq = 0; private ids = 0; private grabs = new Map<ActorId, { times: number[]; locked: boolean }>();
  private recentHits = new Map<string, number>(); private suffix = new Map<string, number>(); private resting = new Map<string, V3>();
  /** Called on every emitted event, inside the step. */
  onEvent: ((e: SimEvent) => void) | null = null;

  constructor(seed = 1) { this.seed = seed; this.build(); }

  private build() {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = DT / SOLVER.substeps; this.world.numSolverIterations = SOLVER.outer; this.world.numInternalPgsIterations = SOLVER.inner;
    this.events = new RAPIER.EventQueue(false);
    this.rng = new Rng(this.seed);
    const box = (id: string, at: V3, half: V3, q: Q4 = { x: 0, y: 0, z: 0, w: 1 }, friction = 0.9) => {
      const c = this.world.createCollider(RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z).setTranslation(at.x, at.y, at.z).setRotation(q).setFriction(friction).setCollisionGroups(STATIC_GROUPS));
      this.owners.set(c.handle, { kind: 'static', id });
    };
    const H = ARENA.half, W = ARENA.wallHeight;
    box('floor', { x: 0, y: -0.5, z: 0 }, { x: H + 1, y: 0.5, z: H + 1 });
    box('wall', { x: 0, y: W / 2, z: -H - 0.5 }, { x: H + 1, y: W / 2, z: 0.5 }); box('wall', { x: 0, y: W / 2, z: H + 0.5 }, { x: H + 1, y: W / 2, z: 0.5 });
    box('wall', { x: -H - 0.5, y: W / 2, z: 0 }, { x: 0.5, y: W / 2, z: H + 1 }); box('wall', { x: H + 0.5, y: W / 2, z: 0 }, { x: 0.5, y: W / 2, z: H + 1 });
    box('ceiling', { x: 0, y: W + 0.5, z: 0 }, { x: H + 1, y: 0.5, z: H + 1 });
    for (const b of BOXES) box(b.id, b.at, b.half, b.look === 'ramp' ? qz(RAMP_TILT) : qy(b.yaw ?? 0));
  }

  /** Throw the whole world away and rebuild it. Nothing from the old run survives. */
  reset(seed = this.seed) {
    this.seed = seed;
    this.world.free(); this.events.free();
    this.npcs = []; this.loose = []; this.fights = []; this.owners.clear(); this.outbox = []; this.fx = [];
    this.grab = null; this.grabs.clear(); this.recentHits.clear(); this.suffix.clear(); this.resting.clear();
    this.time = 0; this.tick = 0; this.seq = 0; this.ids = 0; this.recoveredFromEscape = 0;
    this.build();
  }
  dispose() { this.world.free(); this.events.free(); }

  // ---- roster ---------------------------------------------------------------------------------------------------------

  npc(id: ActorId | null) { return this.npcs.find((n) => n.id === id); }
  get liveCount() { return this.npcs.filter((n) => n.alive).length; }

  spawn(profile: FighterProfile, at?: V3, yaw?: number): Npc | null {
    if (this.liveCount >= this.npcCap) return null;
    // Slots are collision bits; a corpse gives its slot up when a newcomer needs it.
    if (this.npcs.length >= MAX_SLOTS) { const dead = this.npcs.find((n) => !n.alive); if (!dead) return null; this.remove(dead); }
    const used = new Set(this.npcs.map((n) => n.rag.slot));
    let slot = 0; while (used.has(slot)) slot++;
    const n = (this.suffix.get(profile.id) ?? 0) + 1; this.suffix.set(profile.id, n);
    const name = n === 1 ? profile.displayName : `${profile.displayName} ${n}`;
    const spot = at ?? this.freeSpot();
    const npc = new Npc(this, `npc-${++this.ids}`, name, profile, slot, spot, yaw ?? Math.atan2(-spot.x, 1.2 - spot.z || 0.01));
    this.npcs.push(npc);
    this.emit('SPAWNED', OPERATOR, npc.id, 'none', {});
    return npc;
  }
  private freeSpot(): V3 {
    let best = SPAWNS[0]!, score = -1;
    for (const s of SPAWNS) {
      let d = 9; for (const n of this.npcs) d = Math.min(d, dist(flat(n.rag.pos('pelvis')), s)); for (const l of this.loose) d = Math.min(d, dist(flat(l.body.translation()), s) + 0.3);
      if (d >= 1.3) return s; if (d > score) { score = d; best = s; }
    }
    return best;
  }
  remove(npc: Npc) {
    if (this.grab?.npc === npc || (this.grab?.item?.owner === npc.id)) this.releaseGrab();
    for (const l of this.loose.filter((x) => x.owner === npc.id)) this.dropLoose(l, false);
    for (const id of PART_IDS) for (const c of npc.rag.parts[id].colliders) this.owners.delete(c.handle);
    npc.dispose();
    this.npcs = this.npcs.filter((x) => x !== npc);
    this.fights = this.fights.filter((f) => f.a !== npc.id && f.b !== npc.id);
    for (const o of this.npcs) if (o.rival === npc.id) o.rival = null;
    this.grabs.delete(npc.id); this.resting.delete(npc.id);
  }

  // ---- props ----------------------------------------------------------------------------------------------------------

  addProp(kind: 'crate' | 'can', at: V3, by: ActorId = WORLD, vel?: V3): Loose {
    const props = this.loose.filter((l) => l.kind !== 'limb');
    if (props.length >= MAX_PROPS) { const old = props.find((p) => !p.heldBy && this.grab?.item !== p); if (old) this.dropLoose(old); }
    const crate = kind === 'crate', mass = crate ? 14 : 4;
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(at.x, at.y, at.z).setRotation(qy(this.rng.range(0, 6))).setCcdEnabled(true).setAngularDamping(0.3));
    const col = this.world.createCollider((crate ? RAPIER.ColliderDesc.cuboid(0.27, 0.27, 0.27) : RAPIER.ColliderDesc.cylinder(0.14, 0.12)).setMass(mass).setFriction(0.7).setRestitution(crate ? 0.1 : 0.25)
      .setCollisionGroups(PROP_GROUPS).setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(80), body);
    if (vel) body.setLinvel(vel, true);
    const item: Loose = { id: `prop-${++this.ids}`, kind, body, colliders: [col], radius: crate ? 0.27 : 0.14, mass, influence: by === WORLD ? null : { by, source: kind, t: this.time }, heldBy: null, vel: { x: 0, y: 0, z: 0 }, prev: { p: at, q: body.rotation() } };
    this.loose.push(item); this.owners.set(col.handle, { kind: 'loose', item });
    return item;
  }
  /** Operator drop: spins in from above the chosen spot. */
  dropProp(kind: 'crate' | 'can', over: V3) {
    const H = ARENA.half - 0.5;
    return this.addProp(kind, { x: clamp(over.x, -H, H), y: Math.max(over.y + 2.2, 3.4), z: clamp(over.z, -H, H) }, OPERATOR, { x: 0, y: -2.5, z: 0 });
  }
  private dropLoose(item: Loose, removeBodies = true) {
    if (this.grab?.item === item) this.releaseGrab();
    const holder = item.heldBy ? this.npc(item.heldBy) : undefined; holder?.dropGrip();
    this.loose = this.loose.filter((x) => x !== item);
    if (item.kind !== 'limb') { for (const c of item.colliders) this.owners.delete(c.handle); this.world.removeRigidBody(item.body); }
    else if (removeBodies) {
      // Owner keeps the records but the pieces leave play: park them disabled so handles stay valid until the owner goes.
      const npc = this.npc(item.owner!); for (const id of item.parts!) npc?.rag.parts[id].body.setEnabled(false);
    }
  }
  nearestThrowable(at: V3, max: number, who: Npc): Loose | null {
    let best: Loose | null = null, d = max;
    for (const l of this.loose) {
      if (l.kind === 'crate' || l.heldBy || this.grab?.item === l || !l.body.isEnabled()) continue;
      const p = l.body.translation(), e = dist(flat(p), flat(at));
      if (Math.abs(p.y - who.groundY) < 0.5 && e < d) { d = e; best = l; }
    }
    return best;
  }
  launch(item: Loose, at: Npc, by: ActorId) {
    const from = item.body.translation(), to = at.rag.pos('chest'), d = sub(to, from), T = clamp(len(flat(d)) / 8.5, 0.18, 0.7);
    const v = { x: d.x / T, y: d.y / T + 0.5 * 9.81 * T, z: d.z / T }, cur = item.body.linvel();
    item.body.applyImpulse(mul(sub(v, cur), item.mass), true);
    item.body.applyTorqueImpulse({ x: this.rng.range(-0.1, 0.1), y: 0, z: this.rng.range(-0.1, 0.1) }, true);
    item.influence = { by, source: item.kind, t: this.time };
  }

  // ---- fights ---------------------------------------------------------------------------------------------------------

  get activeFights() { return this.fights.filter((f) => !f.over); }
  /** The last two spawned fighters who can throw a punch, preferring ones who aren't already busy. */
  defaultPair(preferred?: ActorId | null): [Npc, Npc] | null {
    const ok = this.npcs.filter((n) => n.conscious);
    const free = ok.filter((n) => !n.rival), pool = free.length >= 2 ? free : ok;
    const sel = pool.find((n) => n.id === preferred);
    const rest = pool.filter((n) => n !== sel).slice(sel ? -1 : -2);
    const pair = sel ? [...rest, sel] : rest;
    return pair.length === 2 ? [pair[0]!, pair[1]!] : null;
  }
  startFight(a: Npc, b: Npc, by: ActorId = OPERATOR): boolean {
    if (a === b || !a.conscious || !b.conscious) return false;
    if (a.rival === b.id && b.rival === a.id) return false;
    for (const f of this.fights) if (!f.over && [f.a, f.b].some((x) => x === a.id || x === b.id)) f.over = true;
    // One opponent each: whoever was fighting either of them is out of it too.
    for (const n of this.npcs) if (n === a || n === b || n.rival === a.id || n.rival === b.id) n.standDown();
    a.rival = b.id; b.rival = a.id;
    a.cooldown = this.rng.range(0.3, 1.1); b.cooldown = this.rng.range(0.3, 1.1);
    this.fights.push({ id: ++this.seq, a: a.id, b: b.id, by, over: false });
    if (this.fights.length > 24) this.fights = this.fights.filter((f) => !f.over);
    this.emit('FIGHT_ASSIGNED', by, a.id, 'none', { target: b.id });
    return true;
  }
  breakUp(id?: ActorId) {
    let any = false;
    for (const f of this.fights) if (!f.over && (!id || f.a === id || f.b === id)) {
      f.over = true; any = true;
      for (const x of [f.a, f.b]) { const n = this.npc(x); n?.standDown(); }
      this.emit('FIGHT_INTERRUPTED', OPERATOR, f.a, 'none', { target: f.b });
    }
    return any;
  }
  private settle(loser: Npc) {
    for (const f of this.fights) if (!f.over && (f.a === loser.id || f.b === loser.id)) {
      f.over = true;
      const win = this.npc(f.a === loser.id ? f.b : f.a);
      if (win) win.rival = null;
      loser.rival = null;
      if (win?.conscious) { if (win.upright) win.set('celebrate'); this.emit('FIGHT_WON', win.id, win.id, 'none', { target: loser.id }); }
    }
    for (const n of this.npcs) if (n.rival === loser.id) n.rival = null;
  }

  resolveStrike(who: Npc, m: Move) {
    if (!who.moveLive(m)) return;
    const tip = who.strikeTip(m);
    let hit: { npc: Npc; part: PartId; k: number } | null = null;
    for (const o of this.npcs) {
      if (o === who) continue;
      for (const id of PART_IDS) {
        if (!o.rag.has(id)) continue;
        const k = dist(tip.at, o.rag.pos(id)) / ((PART_RADIUS[id] ?? 0.13) * o.rag.rig.scale + tip.reach);
        if (k < 1 && (!hit || k < hit.k)) hit = { npc: o, part: id, k };
      }
    }
    if (!hit) return;
    who.moveHit = true;
    const dir = norm(flat(sub(hit.npc.rag.pos('pelvis'), who.rag.pos('pelvis'))));
    const power = clamp(0.7 + len(tip.v) * 0.07, 0.7, 1.25) * (1 + who.fury * 0.3) * this.rng.range(0.88, 1.12);
    const j = { x: dir.x * m.impulse * power, y: m.lift * m.impulse * power, z: dir.z * m.impulse * power };
    this.emit('HIT', who.id, hit.npc.id, who.strikeSource(m), { strength: m.damage * power, part: hit.part, pos: tip.at });
    if (m.damage * power > 6) this.fx.push({ kind: 'blood', at: tip.at, dir, power: m.damage * power / 12, npc: hit.npc.id, part: hit.part });
    hit.npc.impact(hit.part, j, m.damage * power, m.balance * power, who.id, who.strikeSource(m));
  }

  // ---- terminal states and the saw ------------------------------------------------------------------------------------

  knockOut(n: Npc, by: ActorId = OPERATOR, source: Source = 'tool') {
    if (!n.conscious) return false;
    n.stamina = 0; n.dropGrip(); n.move = null; n.pendingInjury = null; n.set('ko');
    this.emit('KO', by, n.id, source, {});
    this.settle(n);
    return true;
  }
  kill(n: Npc, by: ActorId = OPERATOR, source: Source = 'tool') {
    if (!n.alive) return false;
    n.vitality = 0; n.stamina = 0; n.dropGrip(); n.move = null; n.pendingInjury = null; n.set('dead');
    this.emit('DEATH', by, n.id, source, {});
    this.settle(n); n.rival = null;
    return true;
  }
  detach(n: Npc, seam: SeamId, by: ActorId = OPERATOR): boolean {
    const grabbedPart = this.grab?.npc === n ? this.grab.part : null, grip = this.grab?.local;
    const r = n.rag.detach(seam);
    if (!r) return false;
    if (n.grip && r.parts.includes(`foreArm${n.grip.side}`)) n.dropGrip();
    const root = n.rag.parts[r.root];
    const item: Loose = { id: `limb-${++this.ids}`, kind: 'limb', body: root.body, colliders: r.parts.flatMap((p) => n.rag.parts[p].colliders), radius: 0.12, mass: r.parts.reduce((a, p) => a + n.rag.parts[p].mass, 0), influence: { by, source: 'saw', t: this.time }, heldBy: null, vel: root.body.linvel(), prev: root.prev, owner: n.id, root: r.root, parts: r.parts };
    // A forearm cut from an already detached arm can't happen: detach() rejects seams on loose pieces.
    this.loose.push(item);
    for (const id of r.parts) for (const c of n.rag.parts[id].colliders) this.owners.set(c.handle, { kind: 'loose', item, body: n.rag.parts[id], part: id });
    // The old constraint was sized for the whole fighter, so let go and take hold of the piece itself.
    if (grabbedPart && r.parts.includes(grabbedPart)) { const to = this.grab!.target; this.releaseGrab(); const b = n.rag.parts[grabbedPart].body; this.startGrab({ item, part: grabbedPart }, add(b.translation(), rot(b.rotation(), grip!))); this.moveGrab(to); }
    const limbs = this.loose.filter((l) => l.kind === 'limb');
    if (limbs.length > MAX_DETACHED) { const old = limbs.find((l) => l !== item && l !== this.grab?.item); if (old) this.dropLoose(old); }
    const dir = norm(sub(root.body.translation(), r.anchor));
    this.fx.push({ kind: 'spurt', at: r.anchor, dir, power: 1.4, npc: n.id, part: r.root });
    const kind = isArmSeam(seam) ? 'arm' : 'leg';
    const e = this.emit('LIMB_LOST', by, n.id, by === OPERATOR ? 'saw' : 'fist', { seam, lostPartKind: kind, whole: r.parts.length > 1, pos: r.anchor });
    n.limbLost(seam, by, e.seq);
    return true;
  }
  /** Nearest live seam to a clicked part, for the one-tap saw. */
  seamFor(n: Npc, part: PartId, at: V3): SeamId | null {
    let best: SeamId | null = null, d = 0.5;
    for (const s of SEAM_IDS) {
      if (!n.rag.seamLive(s)) continue;
      const j = n.rag.joints.get(s)!; const e = dist(n.rag.point(j.spec.parent, j.a1), at) - (j.spec.child === part ? 0.12 : 0);
      if (e < d) { d = e; best = s; }
    }
    return best;
  }

  // ---- operator hand ----------------------------------------------------------------------------------------------------

  startGrab(target: { npc?: Npc; part?: PartId; item?: Loose }, at: V3): boolean {
    this.releaseGrab();
    // A loose arm is two bodies: take hold of the segment that was touched.
    const from = target.item ? (target.part ? this.npc(target.item.owner ?? null) : undefined) : target.npc;
    const body = from ? from.rag.parts[target.part!].body : target.item?.body;
    if (!body || !body.isEnabled()) return false;
    if (target.item?.heldBy) this.npc(target.item.heldBy)?.dropGrip();
    const local = rot(qinv(body.rotation()), sub(at, body.translation()));
    const anchor = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(at.x, at.y, at.z));
    const joint = this.world.createImpulseJoint(RAPIER.JointData.generic({ x: 0, y: 0, z: 0 }, local, { x: 1, y: 0, z: 0 }, 0 as never), anchor, body, true);
    const M = target.npc ? target.npc.rag.mass : target.item!.mass;
    // Damped and force-capped: strong enough to swing a fighter, never a hard teleport.
    const k = M * 110, c = 2 * Math.sqrt(k * M) * 0.75;
    for (let a = 0; a < 3; a++) { RAPIER.SphericalImpulseJoint.prototype.configureMotorModel.call(joint as never, a, RAPIER.MotorModel.ForceBased); motor(joint, a, 0, 0, k, c, M * 9.81 * 3); }
    this.grab = { anchor, body, joint, target: { ...at }, local, npc: target.npc ?? null, item: target.item ?? null, part: target.part ?? null };
    if (target.npc) { const n = target.npc; n.grabbed(); if (n.conscious) this.noteGrab(n); }
    if (target.item) target.item.influence = { by: OPERATOR, source: target.item.kind, t: this.time };
    return true;
  }
  /** Third grab inside 12 s fires once, then the window has to empty before it can fire again. */
  private noteGrab(n: Npc) {
    const g = this.grabs.get(n.id) ?? { times: [], locked: false };
    g.times = g.times.filter((t) => this.time - t < 12);
    if (!g.times.length) g.locked = false;
    g.times.push(this.time); this.grabs.set(n.id, g);
    if (g.times.length >= 3 && !g.locked) { g.locked = true; this.emit('GRAB_REPEATED', OPERATOR, n.id, 'hand', { count: g.times.length }); }
    else this.emit('GRABBED', OPERATOR, n.id, 'hand', { count: g.times.length });
  }
  moveGrab(to: V3) { if (this.grab) { const H = ARENA.half - 0.3; this.grab.target = { x: clamp(to.x, -H, H), y: clamp(to.y, 0.15, 5), z: clamp(to.z, -H, H) }; } }
  releaseGrab() {
    const g = this.grab; if (!g) return;
    this.grab = null;
    if (g.joint.isValid()) this.world.removeImpulseJoint(g.joint, true);
    this.world.removeRigidBody(g.anchor);
    if (g.item) g.item.influence = { by: OPERATOR, source: g.item.kind, t: this.time };
    g.npc?.released();
  }

  // ---- step -------------------------------------------------------------------------------------------------------------

  emit(type: EventType, instigator: ActorId, victim: ActorId, source: Source, data: SimEvent['data']): SimEvent {
    const e: SimEvent = { seq: ++this.seq, t: this.time, type, instigator, victim, source, data };
    this.outbox.push(e); if (this.outbox.length > 400) this.outbox.splice(0, 200);
    this.onEvent?.(e);
    return e;
  }
  lookTarget(n: Npc): V3 | null {
    if (n.speaking) return this.operatorAt;
    const f = this.activeFights[0];
    if (f && f.a !== n.id && f.b !== n.id) return this.npc(f.a)?.rag.pos('chest') ?? null;
    return this.operatorAt;
  }

  step() {
    this.tick++; this.time = this.tick * DT;
    for (const n of this.npcs) n.rag.capture();
    for (const l of this.loose) { l.vel = l.body.linvel(); l.prev = { p: l.body.translation(), q: l.body.rotation() }; }
    let handFrom: V3 | null = null, handTo: V3 | null = null;
    if (this.grab) {
      const p = this.grab.anchor.translation(), d = sub(this.grab.target, p), max = GRAB_SPEED * DT, L = len(d);
      const next = L > max ? add(p, mul(d, max / L)) : this.grab.target;
      // Leash: if the body is snagged, the hand waits instead of winding up a huge pull.
      const held = this.grab.body;
      const at = add(held.translation(), rot(held.rotation(), this.grab.local)), pull = sub(next, at), P = len(pull);
      handTo = P > 0.6 ? add(at, mul(pull, 0.6 / P)) : next; handFrom = p;
    }
    for (const n of [...this.npcs]) n.update(DT);
    for (let i = 1; i <= SOLVER.substeps; i++) {
      if (this.grab && handFrom && handTo) this.grab.anchor.setNextKinematicTranslation(add(handFrom, mul(sub(handTo, handFrom), i / SOLVER.substeps)));
      this.world.step(this.events);
    }
    this.contacts();
    this.guard();
  }

  /** Read contact forces, turn the meaningful ones into attributed events. */
  private contacts() {
    const hits: [Owner, Owner, number][] = [];
    this.events.drainContactForceEvents((e) => {
      const a = this.owners.get(e.collider1()), b = this.owners.get(e.collider2());
      if (a && b) hits.push([a, b, e.totalForceMagnitude()]);
    });
    for (const [a, b, f] of hits) {
      const n = a.kind === 'npc' ? a : b.kind === 'npc' ? b : null; if (!n) { this.propVsProp(a, b); continue; }
      const o = n === a ? b : a;
      if (o.kind === 'loose') this.looseHit(n, o.item, o.body?.vel ?? o.item.vel);
      else if (o.kind === 'npc') { if (o.npc !== n.npc) this.bodyHit(n, o); }
      else this.surfaceHit(n, f);
    }
  }
  private once(key: string, gap: number) { const t = this.recentHits.get(key); if (t !== undefined && this.time - t < gap) return false; this.recentHits.set(key, this.time); if (this.recentHits.size > 200) for (const [k, v] of this.recentHits) if (this.time - v > 2) this.recentHits.delete(k); return true; }

  private propVsProp(a: Owner, b: Owner) {
    // Momentum passed between props carries the blame with it.
    if (a.kind !== 'loose' || b.kind !== 'loose') return;
    const [src, dst] = len(a.item.vel) > len(b.item.vel) ? [a.item, b.item] : [b.item, a.item];
    if (this.grab?.item === dst) return;
    if (this.grab?.item === src) { if (len(src.vel) > 1.5) dst.influence = { by: OPERATOR, source: src.kind, t: this.time }; return; }
    if (src.influence && len(src.vel) > 1.5 && this.time - src.influence.t < 4) dst.influence = { ...src.influence, t: this.time };
  }
  private looseHit(n: Extract<Owner, { kind: 'npc' }>, item: Loose, itemVel: V3) {
    const npc = n.npc, pv = npc.rag.parts[n.part].vel, rel = sub(itemVel, pv), speed = len(rel), itemSpeed = len(itemVel);
    if (item.heldBy === npc.id) return;
    // Kicking or shoving a resting prop passes the fighter's own influence on to it.
    const inHand = this.grab?.item === item;
    if (!inHand && len(pv) > itemSpeed + 0.4) { if (npc.alive && len(pv) > 1 && !(item.influence && this.time - item.influence.t < 1)) item.influence = { by: npc.blame(2), source: item.kind, t: this.time }; }
    if (speed < 2.4) return;
    if (item.kind === 'limb' && item.owner === npc.id && item.influence?.source === 'saw' && this.time - item.influence.t < 1.2) return;
    if (!this.once(`${npc.id}:${item.id}`, 0.6)) return;
    let by: ActorId = WORLD;
    if (inHand) by = OPERATOR;
    else if (item.influence && this.time - item.influence.t < 6) by = item.influence.by;
    else if (len(pv) > itemSpeed) by = npc.blame();
    const energy = Math.min(item.mass, 14) * speed, damage = clamp(energy * 0.32, 2, 34), bal = clamp(energy * 0.013, 0.1, 1.2);
    this.fx.push({ kind: 'dust', at: item.body.translation(), dir: norm(rel), power: clamp(energy / 60, 0.2, 1.5) });
    this.emit('PROP_HIT', by, npc.id, item.kind, { strength: damage, part: n.part, item: item.id, limb: item.root ? (item.root.includes('Arm') ? 'arm' : 'leg') : undefined, ownLimb: item.owner === npc.id });
    npc.impact(n.part, mul(norm(rel), Math.min(energy * 0.35, 70)), damage, bal, by, item.kind);
  }
  private bodyHit(a: Extract<Owner, { kind: 'npc' }>, b: Extract<Owner, { kind: 'npc' }>) {
    const va = len(a.npc.rag.parts[a.part].vel), vb = len(b.npc.rag.parts[b.part].vel);
    const [fast, slow] = va > vb ? [a, b] : [b, a];
    if (fast.npc.upright && !fast.npc.influence) return;
    const speed = Math.max(va, vb); if (speed < 3.6 || fast.npc.upright || !this.once(`${fast.npc.id}>${slow.npc.id}`, 1)) return;
    const by = fast.npc.blame(5), dir = norm(sub(fast.npc.rag.parts[fast.part].vel, slow.npc.rag.parts[slow.part].vel));
    this.emit('BODY_HIT', by, slow.npc.id, 'body', { strength: speed * 2, target: fast.npc.id });
    slow.npc.impact(slow.part, mul(dir, speed * 12), speed * 1.4, speed * 0.14, by, 'body');
  }
  private surfaceHit(n: Extract<Owner, { kind: 'npc' }>, force: number) {
    if (n.part !== 'head' && n.part !== 'chest' && n.part !== 'pelvis') return;
    const speed = len(n.npc.rag.parts[n.part].vel);
    if (speed < 3.4 || force < 900 || !this.once(`${n.npc.id}:floor`, 0.5)) return;
    const npc = n.npc, by = npc.blame();
    this.fx.push({ kind: 'dust', at: npc.rag.pos(n.part), dir: { x: 0, y: 1, z: 0 }, power: speed / 6 });
    if (n.part === 'head' && speed > 4.5) this.fx.push({ kind: 'blood', at: npc.rag.pos('head'), dir: { x: 0, y: 1, z: 0 }, power: 0.7, npc: npc.id, part: 'head' });
    if (npc.alive) { const d = (speed - 2.5) * 2.2; if (npc.conscious) { npc.stamina -= d; npc.hitT = 0; if (npc.stamina <= 0) this.knockOut(npc, by, 'ledge'); } }
  }

  /** Last-resort guards: cap runaway speeds and bring back anything that escapes the room. */
  private guard() {
    const H = ARENA.half + 0.4;
    const check = (b: RigidBody) => {
      const v = b.linvel(), s = len(v); if (s > 24) b.setLinvel(mul(v, 24 / s), true);
      const w = b.angvel(), r = len(w); if (r > 45) b.setAngvel(mul(w, 45 / r), true);
      const p = b.translation();
      return Number.isFinite(p.x + p.y + p.z) && p.y > -1 && Math.abs(p.x) < H && Math.abs(p.z) < H && p.y < ARENA.wallHeight + 0.5;
    };
    for (const n of [...this.npcs]) {
      let ok = true; for (const id of PART_IDS) if (n.rag.has(id) && !check(n.rag.parts[id].body)) ok = false;
      if (!ok) this.rescue(n);
    }
    for (const l of [...this.loose]) if (l.body.isEnabled() && !(l.kind === 'limb' ? (l.parts!.map((p) => this.npc(l.owner!)!.rag.parts[p].body)) : [l.body]).map(check).every(Boolean)) { this.recoveredFromEscape++; this.dropLoose(l); }
  }
  private rescue(n: Npc) {
    this.recoveredFromEscape++;
    const p = n.rag.pos('pelvis'), fin = Number.isFinite(p.x + p.y + p.z);
    if (!fin) { const prof = n.profile; this.remove(n); this.spawn(prof); return; }
    const to = { x: clamp(p.x, -ARENA.half + 1, ARENA.half - 1), y: Math.max(1.2, Math.min(p.y, 4)), z: clamp(p.z, -ARENA.half + 1, ARENA.half - 1) }, d = sub(to, p);
    for (const id of PART_IDS) { const b = n.rag.parts[id].body; if (!n.rag.has(id)) continue; b.setTranslation(add(b.translation(), d), true); b.setLinvel({ x: 0, y: 0, z: 0 }, true); }
    n.fall();
  }

  // ---- inspection -------------------------------------------------------------------------------------------------------

  counts() {
    let bodies = 0, colliders = 0; this.world.forEachRigidBody(() => bodies++); this.world.forEachCollider(() => colliders++);
    return { bodies, colliders, joints: this.world.impulseJoints.len(), owners: this.owners.size, npcs: this.npcs.length, loose: this.loose.length };
  }
  /** Logical state only: enough to compare runs and reproduce a setup, not a physics replay. */
  logical() {
    return {
      seed: this.seed, tick: this.tick,
      npcs: this.npcs.map((n) => ({ id: n.id, profile: n.profile.id, name: n.name, state: n.state, stamina: Math.round(n.stamina), rival: n.rival, attached: PART_IDS.filter((p) => n.rag.has(p)) })),
      loose: this.loose.map((l) => ({ id: l.id, kind: l.kind, owner: l.owner ?? null, root: l.root ?? null })),
      fights: this.fights.filter((f) => !f.over).map((f) => [f.a, f.b]),
    };
  }
}
