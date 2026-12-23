// Deterministic-order fixed-step simulation. No DOM, timers or renderer here, so it runs headless in tests.
import RAPIER from '@dimforge/rapier3d-compat';
import type { Collider, ImpulseJoint, RigidBody, World } from '@dimforge/rapier3d-compat';
import type { FighterProfile } from '../content/schema.ts';
import { ARENA, BOXES, inSteel, RAMP_TILT, route, SPAWNS, STEEL } from './arena.ts';
import { Dog } from './dog.ts';
import { type ActorId, type EventType, type Influence, OPERATOR, type SimEvent, type Source, WORLD } from './events.ts';
import { add, clamp, dist, flat, len, mul, norm, qFromTo, qinv, qmul, qx, qy, type Q4, Rng, rot, sub, type V3 } from './math.ts';
import type { Move } from './moves.ts';
import { Npc, type Press } from './npc.ts';
import { MAX_SLOTS, motor, PROP_GROUPS, STATIC_GROUPS } from './ragdoll.ts';
import { isArmSeam, PART_IDS, type PartId, SEAM_IDS, type SeamId, type Side } from './rig.ts';

export const DT = 1 / 60;
/** Chosen from scripts/spike.ts: see docs/physics-spike.md. */
export const SOLVER = { outer: 4, inner: 4, substeps: 2 };
export const GRAB_SPEED = 9;
export const DEFAULT_NPC_CAP = 4;
export const MAX_PROPS = 10;
export const MAX_DETACHED = 12;

export type LooseKind = 'crate' | 'can' | 'limb' | 'knife';
export type PropKind = Exclude<LooseKind, 'limb'>;
export interface Loose {
  id: string; kind: LooseKind; body: RigidBody; colliders: Collider[]; radius: number; mass: number;
  influence: Influence | null; heldBy: ActorId | null;
  vel: V3; prev: { p: V3; q: Q4 };
  /** For limbs: whose it was, and which piece. */
  owner?: ActorId; root?: PartId; parts?: PartId[]; /** When it came off. */ cut?: number;
  /** When it went into the molten steel. */ hot?: number;
  /** For knives: who it is stuck in, and where. */
  stuck?: { npc: ActorId; part: PartId; joint: ImpulseJoint } | null;
}
export type Owner = { kind: 'static'; id: string } | { kind: 'npc'; npc: Npc; part: PartId } | { kind: 'loose'; item: Loose; body?: { vel: V3 }; part?: PartId } | { kind: 'dog'; dog: Dog };
export interface Fight { id: number; a: ActorId; b: ActorId; by: ActorId; over: boolean }
export interface Fx { kind: 'blood' | 'spark' | 'dust' | 'spurt' | 'stab' | 'bark' | 'chew' | 'yelp' | 'steel'; at: V3; dir: V3; power: number; npc?: ActorId; part?: PartId }
interface Grab { anchor: RigidBody; body: RigidBody; joint: ImpulseJoint; target: V3; local: V3; npc: Npc | null; item: Loose | null; part: PartId | null; dog?: Dog | null }

const PART_RADIUS: Partial<Record<PartId, number>> = { head: 0.17, chest: 0.27, pelvis: 0.22 };

/** Strings land far more often than single swings did, so each hit tires people a little less. Keeps a fight around half a minute. */
const PACE = 0.68;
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
  dog: Dog | null = null;
  /** Nobody goes for another arm before this. Keeps it a treat. */
  nextRip = 0;
  /** Changes to the world that contacts asked for, done once the contact list has been read. */
  private later: (() => void)[] = [];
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
    for (const b of BOXES) box(b.id, b.at, b.half, b.look === 'ramp' ? qx(b.pitch ?? RAMP_TILT) : qy(b.yaw ?? 0));
  }

  /** Throw the whole world away and rebuild it. Nothing from the old run survives. */
  reset(seed = this.seed) {
    this.seed = seed;
    this.world.free(); this.events.free();
    this.npcs = []; this.loose = []; this.fights = []; this.owners.clear(); this.outbox = []; this.fx = [];
    this.dog = null; this.nextRip = 0; this.later = []; this.grab = null; this.grabs.clear(); this.recentHits.clear(); this.suffix.clear(); this.resting.clear();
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
    if (this.dog) { if (this.dog.latchedTo === npc.id) this.dog.unlatch(); if (this.dog.carrying?.owner === npc.id) this.dog.drop(); }
    for (const l of this.loose) if (l.stuck?.npc === npc.id) this.unstick(l);
    npc.letGo(); for (const o of this.npcs) if (o.hold?.foe === npc.id) o.letGo();
    for (const l of this.loose.filter((x) => x.owner === npc.id)) this.dropLoose(l, false);
    for (const id of PART_IDS) for (const c of npc.rag.parts[id].colliders) this.owners.delete(c.handle);
    npc.dispose();
    this.npcs = this.npcs.filter((x) => x !== npc);
    this.fights = this.fights.filter((f) => f.a !== npc.id && f.b !== npc.id);
    for (const o of this.npcs) if (o.rival === npc.id) o.rival = null;
    this.grabs.delete(npc.id); this.resting.delete(npc.id);
  }

  // ---- props ----------------------------------------------------------------------------------------------------------

  addProp(kind: PropKind, at: V3, by: ActorId = WORLD, vel?: V3): Loose {
    const props = this.loose.filter((l) => l.kind !== 'limb');
    if (props.length >= MAX_PROPS) { const old = props.find((p) => !p.heldBy && !p.stuck && this.grab?.item !== p); if (old) this.dropLoose(old); }
    const crate = kind === 'crate', knife = kind === 'knife', mass = crate ? 14 : knife ? 0.5 : 4;
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(at.x, at.y, at.z).setRotation(qy(this.rng.range(0, 6))).setCcdEnabled(true).setAngularDamping(0.3));
    const col = this.world.createCollider((crate ? RAPIER.ColliderDesc.cuboid(0.27, 0.27, 0.27) : knife ? RAPIER.ColliderDesc.cuboid(0.02, 0.16, 0.012) : RAPIER.ColliderDesc.cylinder(0.14, 0.12)).setMass(mass).setFriction(0.7).setRestitution(crate ? 0.1 : 0.25)
      .setCollisionGroups(PROP_GROUPS).setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(knife ? 8 : 80), body);
    if (vel) body.setLinvel(vel, true);
    const item: Loose = { id: `prop-${++this.ids}`, kind, body, colliders: [col], radius: crate ? 0.27 : knife ? 0.1 : 0.14, mass, influence: by === WORLD ? null : { by, source: kind, t: this.time }, heldBy: null, vel: { x: 0, y: 0, z: 0 }, prev: { p: at, q: body.rotation() } };
    this.loose.push(item); this.owners.set(col.handle, { kind: 'loose', item });
    return item;
  }
  /** Operator drop: spins in from above the chosen spot. */
  dropProp(kind: PropKind, over: V3) {
    const H = ARENA.half - 0.5;
    if (kind === 'knife') { const k = this.addProp(kind, { x: clamp(over.x, -H, H), y: Math.max(over.y + 1.6, 3), z: clamp(over.z, -H, H) }, OPERATOR, { x: 0, y: -5, z: 0 }); k.body.setRotation({ x: 1, y: 0, z: 0, w: 0 }, true); return k; }
    return this.addProp(kind, { x: clamp(over.x, -H, H), y: Math.max(over.y + 2.2, 3.4), z: clamp(over.z, -H, H) }, OPERATOR, { x: 0, y: -2.5, z: 0 });
  }
  private dropLoose(item: Loose, removeBodies = true) {
    if (this.grab?.item === item) this.releaseGrab();
    if (this.dog?.carrying === item) this.dog.drop(); this.unstick(item);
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
    // Their own arm is always the better thing to hit them with.
    if (this.rng.next() < 0.75) { const f = who.foe(), l = f && this.loose.find((x) => x.kind === 'limb' && x.owner === f.id && !x.heldBy && this.grab?.item !== x && x.body.isEnabled() && dist(flat(x.body.translation()), flat(at)) < max + 1 && Math.abs(x.body.translation().y - who.groundY) < 0.5); if (l) return l; }
    for (const l of this.loose) {
      if (l.kind === 'crate' || l.kind === 'knife' || l.heldBy || this.grab?.item === l || !l.body.isEnabled()) continue;
      const p = l.body.translation(), e = dist(flat(p), flat(at));
      if (Math.abs(p.y - who.groundY) < 0.5 && e < d) { d = e; best = l; }
    }
    return best;
  }
  nearestKnife(at: V3, who: Npc, max = 4.5): Loose | null {
    let best: Loose | null = null, d = max;
    for (const l of this.loose) if (l.kind === 'knife' && !l.heldBy && !l.stuck && this.grab?.item !== l) { const p = l.body.translation(), e = dist(flat(p), flat(at)); if (Math.abs(p.y - who.groundY) < 0.6 && e < d) { d = e; best = l; } }
    return best;
  }
  /** A capped spring between two bodies. Strong enough to drag with, soft enough to start from arm's length. */
  spring(a: RigidBody, la: V3, b: RigidBody, lb: V3, k: number, c: number, max: number): ImpulseJoint {
    const j = this.world.createImpulseJoint(RAPIER.JointData.generic(la, lb, { x: 1, y: 0, z: 0 }, 0 as never), a, b, true); j.setContactsEnabled(false);
    for (let i = 0; i < 3; i++) { RAPIER.SphericalImpulseJoint.prototype.configureMotorModel.call(j as never, i, RAPIER.MotorModel.ForceBased); motor(j, i, 0, 0, k, c, max); }
    return j;
  }
  /** Where to head next to get somewhere, stairs included. */
  way(from: V3, to: V3): V3 { return route(from, to); }

  // ---- knives ---------------------------------------------------------------------------------------------------------

  unstick(item: Loose) { const s = item.stuck; if (!s) return; item.stuck = null; if (s.joint.isValid()) this.world.removeImpulseJoint(s.joint, true); }
  /** Leave the knife in them. It rides along with that part until somebody wants it back. */
  stick(item: Loose, n: Npc, part: PartId, dir: V3) {
    if (item.stuck || !n.rag.has(part)) return; const holder = item.heldBy ? this.npc(item.heldBy) : undefined; holder?.dropGrip();
    const b = n.rag.parts[part].body, inv = qinv(b.rotation()), into = rot(inv, norm(dir)), r = (PART_RADIUS[part] ?? 0.1) * 0.55, at = mul(into, -r), q = qFromTo({ x: 0, y: 1, z: 0 }, into);
    // Blade along +Y, buried two thirds deep, handle out the way it came.
    const w = add(b.translation(), rot(b.rotation(), at)); item.body.setTranslation(w, true); item.body.setRotation(qmul(b.rotation(), q), true); item.body.setLinvel(b.linvel(), true); item.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    const joint = this.world.createImpulseJoint(RAPIER.JointData.fixed(at, q, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }), b, item.body, true); joint.setContactsEnabled(false); item.stuck = { npc: n.id, part, joint };
  }
  private stabbed(n: Npc, part: PartId, by: ActorId, at: V3, dir: V3, damage: number) {
    this.fx.push({ kind: 'stab', at, dir, power: 1.3, npc: n.id, part }); n.bleedUntil = this.time + 7; n.bleedBy = by;
    this.emit('STABBED', by, n.id, 'knife', { strength: damage, part, pos: at }); n.impact(part, mul(dir, 30), damage, 0.24, by, 'knife');
  }

  // ---- dog ------------------------------------------------------------------------------------------------------------

  /** Let it out, or point it at someone else if it's already loose. */
  unleash(by: ActorId = OPERATOR, target?: ActorId | null): Dog {
    const to = target && this.npc(target)?.alive ? target : null;
    if (!this.dog) { this.dog = new Dog(this, by, to); this.emit('DOG_LOOSE', by, (to && this.npc(to) ? to : this.npcs.find((n) => n.conscious && n.id !== by)?.id) ?? WORLD, 'dog', {}); }
    else { this.dog.by = by; this.dog.back(); if (to) this.dog.sic(to); }
    return this.dog;
  }
  removeDog() { const d = this.dog; if (!d) return; if (this.grab?.dog === d) this.releaseGrab(); d.dispose(); this.dog = null; }

  // ---- a player at the controls ---------------------------------------------------------------------------------------

  takeOver(id: ActorId | null): Npc | null {
    for (const n of this.npcs) if (n.pilot && n.id !== id) { n.pilot = null; n.focus = null; n.queue = []; }
    const n = this.npc(id); if (!n?.alive) return null; n.pilot ??= { x: 0, z: 0, queue: [], chain: 0 }; return n;
  }
  get piloted() { return this.npcs.find((n) => n.pilot) ?? null; }
  press(p: Press) { const n = this.piloted; if (n?.conscious) { n.pilot!.queue.push({ press: p, t: this.time }); if (n.pilot!.queue.length > 2) n.pilot!.queue.shift(); } }
  /** Who the player most likely means: near, in front, awake first. Sticks with the last one unless someone is clearly better. */
  focusFor(n: Npc): ActorId | null {
    const me = n.rag.pos('pelvis'), f = rot(qy(n.yaw), { x: 0, y: 0, z: 1 }); let best: ActorId | null = null, s = 4.5;
    for (const o of this.npcs) { if (o === n || !o.alive) continue; const v = flat(sub(o.rag.pos('pelvis'), me)), d = len(v); const k = d + (1 - (v.x * f.x + v.z * f.z) / Math.max(d, 0.01)) * 0.6 + (o.conscious ? 0 : 1.5) - (o.id === n.focus ? 0.5 : 0) + Math.abs(o.rag.pos('pelvis').y - me.y); if (k < s) { s = k; best = o.id; } }
    return best;
  }
  /** Thrown at nobody in particular. */
  toss(item: Loose, dir: V3, by: ActorId) { const cur = item.body.linvel(), v = add(mul(dir, 8), { x: 0, y: 2.6, z: 0 }); item.body.applyImpulse(mul(sub(v, cur), item.mass), true); item.influence = { by, source: item.kind, t: this.time }; }
  launch(item: Loose, at: Npc, by: ActorId) {
    const from = item.body.translation(), to = at.rag.pos(item.kind === 'limb' ? 'head' : 'chest'), d = sub(to, from), T = clamp(len(flat(d)) / (item.kind === 'knife' ? 12 : 8.5), 0.14, 0.7);
    const v = { x: d.x / T, y: d.y / T + 0.5 * 9.81 * T, z: d.z / T }, cur = item.body.linvel();
    item.body.applyImpulse(mul(sub(v, cur), item.mass), true);
    if (item.kind === 'knife') { item.body.setRotation(qFromTo({ x: 0, y: 1, z: 0 }, norm(d)), true); item.body.setAngvel({ x: 0, y: 0, z: 0 }, true); }
    else item.body.applyTorqueImpulse({ x: this.rng.range(-0.1, 0.1), y: 0, z: this.rng.range(-0.1, 0.1) }, true);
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
      if (win?.conscious) { if (win.upright) { win.letGo(); win.queue = []; win.set('celebrate'); } this.emit('FIGHT_WON', win.id, win.id, 'none', { target: loser.id }); }
    }
    for (const n of this.npcs) if (n.rival === loser.id) n.rival = null;
  }

  resolveStrike(who: Npc, m: Move) {
    if (!who.moveLive(m)) return;
    const tip = who.strikeTip(m);
    let hit: { npc: Npc; part: PartId; k: number } | null = null;
    if (this.dog && this.dog.state !== 'stun' && Math.min(dist(tip.at, this.dog.pos), dist(tip.at, this.dog.head.translation())) < 0.32 + tip.reach) { who.moveHit = true; const v = norm(sub(this.dog.pos, who.rag.pos('pelvis'))); this.dog.hurt(who.id, { x: v.x * 95, y: 55, z: v.z * 95 }); return; }
    for (const o of this.npcs) {
      if (o === who) continue;
      for (const id of PART_IDS) {
        if (!o.rag.has(id)) continue;
        const k = dist(tip.at, o.rag.pos(id)) / ((PART_RADIUS[id] ?? 0.13) * o.rag.rig.scale + tip.reach);
        if (k < 1 && (!hit || k < hit.k)) hit = { npc: o, part: id, k };
      }
    }
    if (!hit) return;
    who.moveHit = true; who.chain = this.time - who.chainT < 1.5 ? who.chain + 1 : 1; who.chainT = this.time;
    const foe = hit.npc, dir = norm(flat(sub(hit.npc.rag.pos('pelvis'), who.rag.pos('pelvis'))));
    let power = clamp(0.7 + len(tip.v) * 0.07, 0.7, 1.25) * (1 + who.fury * 0.3) * this.rng.range(0.88, 1.12);
    // Punches inside a string are quick and light. The last one is what it was all for.
    const strung = who.comboName !== '' && !who.pilot; if (who.queue.length) power *= 0.62; else if (who.chain >= 3) power *= 1.3;
    const j = { x: dir.x * m.impulse * power, y: m.lift * m.impulse * power, z: dir.z * m.impulse * power };
    if (m.id === 'stab' && who.grip) {
      const knife = who.grip.item; this.stabbed(foe, hit.part, who.id, tip.at, dir, m.damage * power);
      // Sometimes it stays in. Then it's theirs.
      if (this.rng.next() < 0.22) { who.dropGrip(); this.stick(knife, foe, hit.part, dir); }
      this.provoke(foe, who); return;
    }
    if (m.id === 'club' && who.grip) { const i = who.grip.item; this.emit('PROP_HIT', who.id, foe.id, i.kind, { strength: m.damage * power, part: hit.part, item: i.id, limb: i.root?.includes('Arm') ? 'arm' : 'leg', ownLimb: i.owner === foe.id, pos: tip.at }); }
    else this.emit('HIT', who.id, hit.npc.id, who.strikeSource(m), { strength: m.damage * power, part: hit.part, pos: tip.at });
    if (who.chain >= 3 && (strung ? !who.queue.length : who.pilot)) this.emit('COMBO', who.id, foe.id, who.strikeSource(m), { count: who.chain, name: strung ? who.comboName : '' });
    if (!who.queue.length) who.comboName = '';
    // A really good low kick takes the shin with it.
    const shin = hit.part.startsWith('shin') && m.use === 'leg' && m.damage * power > 6.5 && this.rng.next() < 0.14 ? (`knee${hit.part.slice(-1) as Side}` as SeamId) : null;
    if (m.damage * power > 6) this.fx.push({ kind: 'blood', at: tip.at, dir, power: m.damage * power / 12, npc: hit.npc.id, part: hit.part });
    hit.npc.impact(hit.part, j, m.damage * power * PACE, m.balance * power, who.id, who.strikeSource(m));
    if (shin && this.detach(foe, shin, who.id, 'foot')) foe.rag.parts[hit.part].body.applyImpulse({ x: dir.x * 22, y: 14, z: dir.z * 22 }, true);
    this.provoke(foe, who);
  }
  /** Hit by someone the player is driving: that's a fight, and it's that fighter's fault. */
  private provoke(n: Npc, by: Npc) { if (by.pilot && n.conscious && !n.pilot && n.rival !== by.id) this.startFight(by, n, by.id); }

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
  detach(n: Npc, seam: SeamId, by: ActorId = OPERATOR, source: Source = by === OPERATOR ? 'saw' : 'fist'): boolean {
    const grabbedPart = this.grab?.npc === n ? this.grab.part : null, grip = this.grab?.local;
    const r = n.rag.detach(seam);
    if (!r) return false;
    if (n.grip && r.parts.includes(`foreArm${n.grip.side}`)) n.dropGrip();
    const root = n.rag.parts[r.root];
    const item: Loose = { id: `limb-${++this.ids}`, kind: 'limb', body: root.body, colliders: r.parts.flatMap((p) => n.rag.parts[p].colliders), radius: 0.12, mass: r.parts.reduce((a, p) => a + n.rag.parts[p].mass, 0), influence: { by, source, t: this.time }, cut: this.time, heldBy: null, vel: root.body.linvel(), prev: root.prev, owner: n.id, root: r.root, parts: r.parts };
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
    const e = this.emit('LIMB_LOST', by, n.id, source, { seam, lostPartKind: kind, whole: r.parts.length > 1, pos: r.anchor });
    n.limbLost(seam, by, e.seq, source);
    for (const o of this.npcs) if (o.hold?.foe === n.id && !n.rag.has(o.hold.part)) o.letGo();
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

  startGrab(target: { npc?: Npc; part?: PartId; item?: Loose; dog?: Dog }, at: V3): boolean {
    this.releaseGrab();
    // A loose arm is two bodies: take hold of the segment that was touched.
    const from = target.item ? (target.part ? this.npc(target.item.owner ?? null) : undefined) : target.npc;
    const body = from ? from.rag.parts[target.part!].body : target.dog ? target.dog.torso : target.item?.body;
    if (!body || !body.isEnabled()) return false;
    if (target.item) { this.unstick(target.item); if (this.dog?.carrying === target.item) this.dog.drop(); }
    if (target.item?.heldBy) this.npc(target.item.heldBy)?.dropGrip();
    const local = rot(qinv(body.rotation()), sub(at, body.translation()));
    const anchor = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(at.x, at.y, at.z));
    const joint = this.world.createImpulseJoint(RAPIER.JointData.generic({ x: 0, y: 0, z: 0 }, local, { x: 1, y: 0, z: 0 }, 0 as never), anchor, body, true);
    const M = target.npc ? target.npc.rag.mass : target.dog ? 38 : target.item!.mass;
    // Damped and force-capped: strong enough to swing a fighter, never a hard teleport.
    const k = M * 110, c = 2 * Math.sqrt(k * M) * 0.75;
    for (let a = 0; a < 3; a++) { RAPIER.SphericalImpulseJoint.prototype.configureMotorModel.call(joint as never, a, RAPIER.MotorModel.ForceBased); motor(joint, a, 0, 0, k, c, M * 9.81 * 3); }
    this.grab = { anchor, body, joint, target: { ...at }, local, npc: target.npc ?? null, item: target.item ?? null, part: target.part ?? null, dog: target.dog ?? null };
    target.dog?.grabbed();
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
    g.npc?.released(); g.dog?.released();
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
    this.dog?.capture(); this.dog?.update(DT); if (this.dog?.gone) this.removeDog();
    for (const n of [...this.npcs]) n.update(DT);
    for (let i = 1; i <= SOLVER.substeps; i++) {
      if (this.grab && handFrom && handTo) this.grab.anchor.setNextKinematicTranslation(add(handFrom, mul(sub(handTo, handFrom), i / SOLVER.substeps)));
      this.world.step(this.events);
    }
    this.contacts(); this.steel();
    for (const f of this.later.splice(0)) f();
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
      const n = a.kind === 'npc' ? a : b.kind === 'npc' ? b : null; if (!n) { const d = a.kind === 'dog' ? a : b.kind === 'dog' ? b : null, l = a.kind === 'loose' ? a.item : b.kind === 'loose' ? b.item : null; if (d && l) { if (!l.heldBy && l.influence && len(l.vel) * l.mass > 14 && this.once('dog:hit', 1)) d.dog.hurt(l.influence.by, mul(l.vel, Math.min(l.mass, 14) * 0.8)); } else this.propVsProp(a, b); continue; }
      const o = n === a ? b : a;
      if (o.kind === 'dog') { o.dog.touched(n.npc, n.part); continue; }
      if (o.kind === 'loose') this.looseHit(n, o.item, o.body?.vel ?? o.item.vel);
      else if (o.kind === 'npc') { if (o.npc !== n.npc) this.bodyHit(n, o); }
      else if (o.kind === 'static') this.surfaceHit(n, f);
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
    if (item.heldBy || item.stuck) return;
    // Kicking or shoving a resting prop passes the fighter's own influence on to it.
    const inHand = this.grab?.item === item;
    if (!inHand && len(pv) > itemSpeed + 0.4) { if (npc.alive && len(pv) > 1 && !(item.influence && this.time - item.influence.t < 1)) item.influence = { by: npc.blame(2), source: item.kind, t: this.time }; }
    if (speed < 2.4) return;
    if (item.kind === 'limb' && item.owner === npc.id && this.time - (item.cut ?? -9) < 1.2 && this.time - (item.influence?.t ?? 0) >= this.time - (item.cut ?? -9) - 0.01) return;
    if (!this.once(`${npc.id}:${item.id}`, 0.6)) return;
    let by: ActorId = WORLD;
    if (inHand) by = OPERATOR;
    else if (item.influence && this.time - item.influence.t < 6) by = item.influence.by;
    else if (len(pv) > itemSpeed) by = npc.blame();
    if (item.kind === 'knife' && itemSpeed > 4.5) { const dir = norm(rel), at = item.body.translation(); this.later.push(() => { if (item.stuck || item.heldBy || !this.loose.includes(item) || !npc.rag.has(n.part)) return; this.stick(item, npc, n.part, dir); this.stabbed(npc, n.part, by, at, dir, 13); }); return; }
    const energy = Math.min(item.mass, 14) * speed, damage = clamp(energy * 0.32, 2, 34), bal = clamp(energy * 0.013, 0.1, 1.2);
    this.fx.push({ kind: 'dust', at: item.body.translation(), dir: norm(rel), power: clamp(energy / 60, 0.2, 1.5) });
    this.emit('PROP_HIT', by, npc.id, item.kind, { strength: damage, part: n.part, item: item.id, limb: item.root ? (item.root.includes('Arm') ? 'arm' : 'leg') : undefined, ownLimb: item.owner === npc.id });
    npc.impact(n.part, mul(norm(rel), Math.min(energy * 0.35, 70)), damage, bal, by, item.kind);
    // A crate at full tilt goes straight through a forearm.
    if (item.kind === 'crate' && energy > 95 && n.part.startsWith('foreArm') && this.rng.next() < 0.4) { const seam = `elbow${n.part.slice(-1) as Side}` as SeamId; this.later.push(() => { if (this.npcs.includes(npc)) this.detach(npc, seam, by, 'crate'); }); }
  }
  private bodyHit(a: Extract<Owner, { kind: 'npc' }>, b: Extract<Owner, { kind: 'npc' }>) {
    const va = len(a.npc.rag.parts[a.part].vel), vb = len(b.npc.rag.parts[b.part].vel);
    const [fast, slow] = va > vb ? [a, b] : [b, a];
    if (fast.npc.upright && !fast.npc.influence) return;
    const speed = Math.max(va, vb); if (speed < 3.6 || fast.npc.upright || !this.once(`${fast.npc.id}>${slow.npc.id}`, 1)) return;
    const by = fast.npc.blame(5), dir = norm(sub(fast.npc.rag.parts[fast.part].vel, slow.npc.rag.parts[slow.part].vel));
    this.emit('BODY_HIT', by, slow.npc.id, 'body', { strength: speed * 2, target: fast.npc.id });
    // Landing on somebody from a height flattens the somebody.
    const drop = fast.npc.rag.parts[fast.part].vel.y < -4.5 && ['chest', 'pelvis', 'head'].includes(slow.part); if (drop) this.fx.push({ kind: 'blood', at: slow.npc.rag.pos(slow.part), dir: { x: 0, y: 1, z: 0 }, power: 1.4, npc: slow.npc.id, part: slow.part });
    slow.npc.impact(slow.part, mul(dir, speed * 12), speed * 1.4 + (drop ? 12 : 0), speed * 0.14 + (drop ? 0.65 : 0), by, 'body');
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

  /** Molten steel throws everything back out, a bit worse than it went in. */
  private steel() {
    const T = this.time;
    for (const n of [...this.npcs]) {
      const p = n.rag.pos('pelvis'); if (p.z < STEEL.minZ - 1.2 || p.y > 2 || Math.abs(p.x) > STEEL.maxX + 1.2) continue;
      let part: PartId | null = null; for (const id of PART_IDS) { if (!n.rag.has(id)) continue; const q = /shin|foreArm/.test(id) ? n.rag.point(id, { x: 0, y: -0.2, z: 0 }) : n.rag.pos(id); if (inSteel(q.x, q.z) && Math.min(q.y, n.rag.pos(id).y) - 0.1 < STEEL.surface) { part = id; break; } }
      const held = this.grab?.npc === n; if (!part || T - n.scalded < 0.9 || (held && !n.alive)) continue;
      const again = T - n.scalded < 6; if (!again || held || (n.influence && n.influence.source !== 'steel' && n.influence.t > n.scalded)) n.scaldBy = n.conscious && !held && !n.influence ? WORLD : n.blame(); n.scalded = T; const by = n.scaldBy;
      const at = n.rag.pos(part), d = sub({ x: p.x * 0.6, y: 0, z: 5 }, p), out = norm(flat(d)), side = this.rng.range(-0.8, 0.8);
      this.fx.push({ kind: 'steel', at: { x: at.x, y: STEEL.surface, z: at.z }, dir: out, power: again ? 1 : 1.5, npc: n.id, part });
      this.emit('STEEL_SPLASH', by, n.id, 'steel', { strength: again ? 20 : 35, part, count: again ? 2 : 1, pos: at });
      n.dropGrip(); n.letGo(); if (!held) for (const id of PART_IDS) if (n.rag.has(id)) { const b = n.rag.parts[id].body; b.setLinvel({ x: out.x * 4.2 + side, y: 4.6 + this.rng.range(-0.4, 0.6), z: out.z * 4.2 }, true); }
      // Whatever went in deepest doesn't always come back out with them.
      const s = part.slice(-1) as Side, seam: SeamId | null = part.startsWith('shin') ? `knee${s}` : part.startsWith('foreArm') ? `elbow${s}` : null; if (seam && this.rng.next() < (again ? 0.6 : 0.3)) this.detach(n, seam, by, 'steel');
      if (n.alive) n.impact('pelvis', { x: 0, y: 0, z: 0 }, again ? 20 : 35, 2, by, 'steel');
    }
    for (const l of [...this.loose]) {
      const p = l.body.translation(); if (l.hot === undefined) {
        if (p.z < STEEL.minZ || l.heldBy || l.stuck || !l.body.isEnabled() || !inSteel(p.x, p.z) || p.y - l.radius > STEEL.surface) continue;
        l.hot = T; this.fx.push({ kind: 'steel', at: { x: p.x, y: STEEL.surface, z: p.z }, dir: { x: 0, y: 1, z: 0 }, power: l.kind === 'crate' ? 1.2 : 0.7 });
        // Crates and cans get spat out smoking. Meat and knives just go.
        if ((l.kind === 'can' || l.kind === 'crate') && this.grab?.item !== l) { l.body.setLinvel({ x: this.rng.range(-1, 1), y: l.kind === 'can' ? 6 : 3.5, z: -3 }, true); l.body.setAngvel({ x: this.rng.range(-9, 9), y: 3, z: this.rng.range(-9, 9) }, true); }
      } else if (l.heldBy) l.hot = undefined;
      else if (T - l.hot > (l.kind === 'crate' || l.kind === 'can' ? 1.6 : 0.65)) { if (inSteel(p.x, p.z, 0.2) && p.y < 0.8) this.dropLoose(l); else l.hot = undefined; }
    }
    const d = this.dog; if (d && T - d.scalded > 2 && d.state !== 'held') { const p = d.pos; if (inSteel(p.x, p.z) && p.y < 0.75) { d.scalded = T; this.fx.push({ kind: 'steel', at: { x: p.x, y: STEEL.surface, z: p.z }, dir: { x: 0, y: 1, z: 0 }, power: 1 }); d.hurt(WORLD, { x: 0, y: 0, z: 0 }); for (const b of [d.torso, d.head]) b.setLinvel({ x: 0, y: 4.6, z: -5 }, true); } }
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
    if (this.dog && ![this.dog.torso, this.dog.head].map(check).every(Boolean)) { const { by, target } = this.dog; this.recoveredFromEscape++; this.removeDog(); this.dog = new Dog(this, by, target); }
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
