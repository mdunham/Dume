// One fighter: decisions, balance, poses and injury handling on top of the physical ragdoll.
import RAPIER from '@dimforge/rapier3d-compat';
import type { FighterProfile } from '../content/schema.ts';
import type { ActorId, Influence, Source } from './events.ts';
import { OPERATOR, WORLD } from './events.ts';
import { avoidSteel, floorHeight, onStair, RAMP_TILT, reachable } from './arena.ts';
import { add, clamp, dist, flat, len, lerp, mul, norm, qFromTo, qinv, qmirror, qmul, qx, qy, qz, Q_ID, type Q4, rot, smooth, sub, type V3, wrapPi } from './math.ts';
import { ARMED, type Move, MOVES, PUNCHES } from './moves.ts';
import { motor, Ragdoll, RAY_GROUND } from './ragdoll.ts';
import { buildRig, isArmSeam, type JointId, type PartId, SEAM_CHILD, type SeamId, type Side } from './rig.ts';
import type { Loose, Sim } from './sim.ts';

export type NpcState = 'idle' | 'approach' | 'windup' | 'strike' | 'recover' | 'stagger' | 'down' | 'getup' | 'crawl' | 'held' | 'ko' | 'dead' | 'celebrate' | 'fetch' | 'throwing' | 'grapple' | 'flee';
const UPRIGHT = new Set<NpcState>(['idle', 'approach', 'windup', 'strike', 'recover', 'stagger', 'celebrate', 'fetch', 'throwing', 'grapple', 'flee']);
export type Press = 'punch' | 'heavy' | 'kick' | 'grab';
/** A player at the controls: where to go, in world directions, and the last buttons pressed. */
export interface Pilot { x: number; z: number; queue: { press: Press; t: number }[]; chain: number }
interface Hold { joint: import('@dimforge/rapier3d-compat').ImpulseJoint; foe: ActorId; part: PartId; seam: SeamId; twist: number; need: number }
const DOWN_AXIS: V3 = { x: 0, y: -1, z: 0 };
const SIDES: Side[] = ['L', 'R'];
const G = 9.81;

interface Foot { plant: V3; from: V3; to: V3; t: number; swinging: boolean }

/** Getting up, as [time, hip height, hip pitch, chest pitch, how much of the lift is helped]. */
const RISE_BACK: number[][] = [[0, 0.15, -1.35, -1.4, 0.2], [0.2, 0.15, -0.95, -0.55, 0.2], [0.4, 0.18, -0.6, 0.2, 0.3], [0.6, 0.45, 0.3, 0.85, 1], [0.8, 0.74, 0.3, 0.6, 1], [1, 1, 0, 0.06, 1]];
const RISE_FRONT: number[][] = [[0, 0.15, 1.4, 1.45, 0.2], [0.22, 0.24, 1.2, 0.95, 0.5], [0.42, 0.42, 0.85, 0.9, 0.9], [0.62, 0.5, 0.25, 0.65, 1], [0.8, 0.76, 0.2, 0.5, 1], [1, 1, 0, 0.06, 1]];
const pose = (k: number[][], t: number) => { let i = 0; while (i < k.length - 2 && t > k[i + 1]![0]!) i++; const a = k[i]!, b = k[i + 1]!, u = smooth((t - a[0]!) / (b[0]! - a[0]!)); return [1, 2, 3, 4].map((n) => lerp(a[n]!, b[n]!, u)) as [number, number, number, number]; };

export class Npc {
  id: ActorId; name: string; profile: FighterProfile; rag: Ragdoll;
  state: NpcState = 'idle'; stateT = 0;
  stamina = 100; vitality = 100; balance = 1;
  rival: ActorId | null = null;
  influence: Influence | null = null;
  yaw: number; wantYaw: number;
  /** Last time they were in the molten steel, and whose fault that was. */
  scalded = -99; scaldBy: ActorId = WORLD;
  wantVel: V3 = { x: 0, y: 0, z: 0 };
  groundY = 0; supportY = 0; airT = 0; support = 1;
  move: Move | null = null; moveSide: Side = 'R'; moveHit = false; feinting = false;
  cooldown = 1; hitT = 99; bob = 0; tone = 1;
  grip: { joint: import('@dimforge/rapier3d-compat').ImpulseJoint; side: Side; item: Loose } | null = null;
  fetching: Loose | null = null;
  /** Anger toward the current rival, 0..1, written by the director so mood changes how they fight. */
  fury = 0;
  speaking = false; armsUp = 0;
  pilot: Pilot | null = null; focus: ActorId | null = null;
  /** Moves still to come in the current string, its name, and how many have landed in a row. */
  queue: Move[] = []; comboName = ''; chain = 0; chainT = -9; private quick = false; private retried = false;
  hold: Hold | null = null; grippedBy: ActorId | null = null; swings = 0;
  /** Open stab wounds. They cost stamina until they close. */
  bleedUntil = 0; bleedBy: ActorId = WORLD; private pullAt = 0; private brave = false; private hunted = false;
  /** Set on limb loss and cleared by the first successful injured recovery. */
  pendingInjury: { seq: number; by: ActorId; t: number; kind: 'arm' | 'leg'; from: V3 | null } | null = null;
  /** Where the last knock landed, which way it came (in their own frame) and how hard. The muscles there go slack for a moment. */
  private knock: { part: PartId; dir: V3; k: number } | null = null; private trim = { x: 0, z: 0 }; private gait = 0; private plank = false; private faceUp = false; private rolled = 0;
  private feet: Record<Side, Foot>;
  private strafeDir = 1; private downTime = 1; private crawlPhase = 0; private home: V3 | null = null; private bad = 0;

  private sim: Sim;
  constructor(sim: Sim, id: ActorId, name: string, profile: FighterProfile, slot: number, at: V3, yaw: number) {
    this.sim = sim; this.id = id; this.name = name; this.profile = profile; this.yaw = this.wantYaw = yaw;
    this.rag = new Ragdoll(sim.world, buildRig(profile.shape), slot, at, yaw, (c, part) => sim.owners.set(c.handle, { kind: 'npc', npc: this, part }));
    this.groundY = this.supportY = at.y;
    const f = (): Foot => ({ plant: { ...at }, from: { ...at }, to: { ...at }, t: 0, swinging: false });
    this.feet = { L: f(), R: f() };
    for (const s of SIDES) this.feet[s].plant = this.footIdeal(s, 0);
    this.cooldown = sim.rng.range(0.4, 1.2);
  }

  get alive() { return this.state !== 'dead'; }
  get conscious() { return this.state !== 'dead' && this.state !== 'ko'; }
  get upright() { return UPRIGHT.has(this.state); }
  armOk(s: Side) { return this.rag.has(`foreArm${s}`); }
  stumpOk(s: Side) { return this.rag.has(`upperArm${s}`); }
  legOk(s: Side) { return this.rag.has(`shin${s}`); }
  get arms() { return +this.armOk('L') + +this.armOk('R'); }
  get legs() { return +this.legOk('L') + +this.legOk('R'); }
  get canStand() { return this.legs === 2; }
  get style() { return this.profile.style; }
  set(state: NpcState) { if (this.state === 'dead') return; this.state = state; this.stateT = 0; }

  // ---- reactions to the world -------------------------------------------------------------------------------------

  /** Apply an impact. Damage and toppling come from authored numbers, motion from the impulse. */
  impact(part: PartId, impulse: V3, damage: number, balance: number, by: ActorId, source: Source) {
    const p = this.rag.parts[part];
    // Heads and hands take it off centre, so they whip round rather than slide.
    if (part === 'head' || part.startsWith('foreArm') || part.startsWith('shin')) p.body.applyImpulseAtPoint(mul(impulse, 0.55), add(p.body.translation(), { x: 0, y: part === 'head' ? 0.06 : -0.05, z: 0 }), true); else p.body.applyImpulse(mul(impulse, 0.55), true);
    this.rag.parts[part === 'pelvis' ? 'chest' : 'pelvis'].body.applyImpulse(mul(impulse, 0.45), true);
    if (!this.alive) return;
    this.influence = { by, source, t: this.sim.time };
    this.hitT = 0; this.knock = { part, dir: rot(qy(-this.yaw), norm(impulse)), k: clamp(len(impulse) / 95, 0.25, 1.2) };
    const head = part === 'head' ? 1.35 : 1;
    if (this.state === 'ko') { this.vitality -= damage * 0.8 * head; if (this.vitality <= 0) this.sim.kill(this, by, source); return; }
    this.stamina -= damage * head;
    this.vitality = Math.max(1, this.vitality - damage * (source === 'knife' ? 1.1 : 0.25));
    this.balance -= balance / this.style.poise;
    if (balance > 0.2) this.letGo();
    if (this.stamina <= 0) { if (source === 'knife' && this.vitality < 45) this.sim.kill(this, by, source); else this.sim.knockOut(this, by, source); return; }
    if (!this.upright) return;
    if (this.balance <= 0) this.fall(by, source);
    else if (balance > 0.22 && this.state !== 'stagger') { this.dropGrip(); this.set('stagger'); }
  }

  fall(by?: ActorId, source: Source = 'none') {
    if (!this.conscious || this.state === 'down') return;
    this.dropGrip(); this.letGo(); this.move = null; this.queue = [];
    const wasUp = this.upright; this.plank = this.sim.rng.next() < 0.45;
    this.set('down');
    this.downTime = this.sim.rng.range(0.7, 1.3) * this.style.getup;
    if (wasUp) this.sim.emit('KNOCKDOWN', by ?? this.blame(), this.id, source, {});
  }

  /** Who gets the blame for something that just happened to this fighter without a direct hit. */
  blame(window = 4): ActorId {
    if (this.sim.grab?.npc === this) return OPERATOR;
    if (this.influence && this.sim.time - this.influence.t < window) return this.influence.by;
    return this.conscious ? this.id : WORLD;
  }

  limbLost(seam: SeamId, by: ActorId, seq: number, source: Source = 'saw') {
    const kind = isArmSeam(seam) ? 'arm' : 'leg';
    if (this.grip && !this.armOk(this.grip.side)) this.dropGrip();
    // Whatever was being thrown is over, and a hit from before the cut must not count as recovering from it.
    this.moveHit = false; this.queue = []; this.letGo(); this.cooldown = Math.max(this.cooldown, 0.7);
    if (this.move) { this.move = null; if (this.state === 'windup' || this.state === 'strike') this.set('recover'); }
    if (!this.conscious) return;
    this.hitT = 0; this.stamina = Math.max(12, this.stamina - 18);
    this.influence = { by, source, t: this.sim.time };
    this.pendingInjury = { seq, by, t: this.sim.time, kind, from: null };
    if (kind === 'leg') { if (this.upright) this.fall(by, source); }
    else if (this.upright) { this.balance = Math.min(this.balance, 0.45); this.set('stagger'); }
  }

  /** Forget the current opponent and anything being done to them. */
  standDown() {
    this.rival = null; if (this.pilot) return;
    this.queue = []; this.letGo(); if (this.grip?.item.kind !== 'knife') this.dropGrip(); this.move = null; this.moveHit = false; this.feinting = false;
    if (this.upright && this.state !== 'stagger' && this.state !== 'celebrate') this.set('idle');
  }

  // ---- grip -------------------------------------------------------------------------------------------------------

  dropGrip() {
    this.fetching = null;
    if (!this.grip) return;
    if (this.grip.joint.isValid()) this.sim.world.removeImpulseJoint(this.grip.joint, true);
    this.grip.item.heldBy = null; this.grip = null;
  }
  takeGrip(item: Loose, side: Side) {
    this.dropGrip(); this.sim.unstick(item);
    const hand = this.handLocal();
    const body = this.rag.parts[`foreArm${side}`].body;
    const world = this.rag.point(`foreArm${side}`, hand);
    // A knife sits firm in the fist, point outwards. Everything else hangs from the hand.
    const blade = item.kind === 'knife', tilt = qx(Math.PI - 0.35);
    if (blade) { const q = qmul(body.rotation(), tilt); item.body.setRotation(q, true); item.body.setTranslation(sub(world, rot(q, { x: 0, y: -0.09, z: 0 })), true); item.body.setLinvel(body.linvel(), true); }
    const at = item.body.translation(), away = norm(sub(world, at));
    const local = rot(qinv(item.body.rotation()), item.kind === 'knife' ? { x: 0, y: -0.09, z: 0 } : mul(away, item.radius * 0.8));
    const joint = this.sim.world.createImpulseJoint(blade ? RAPIER.JointData.fixed(hand, tilt, local, { x: 0, y: 0, z: 0, w: 1 }) : RAPIER.JointData.spherical(hand, local), body, item.body, true);
    joint.setContactsEnabled(false);
    this.grip = { joint, side, item }; item.heldBy = this.id;
    item.influence = { by: this.id, source: item.kind, t: this.sim.time };
  }
  /** Take hold of an opponent's arm or leg and start working it loose. */
  startGrapple(foe: Npc): boolean {
    if (this.arms === 0 || !this.upright || foe.grippedBy || this.hold) return false;
    const side: Side = this.armOk('R') ? 'R' : 'L', hand = this.rag.point(`foreArm${side}`, this.handLocal());
    let part: PartId | null = null, near = 1.15;
    for (const id of ['foreArmL', 'foreArmR', ...(foe.upright ? [] : ['shinL', 'shinR'])] as PartId[]) { if (!foe.rag.has(id)) continue; const e = dist(foe.rag.pos(id), hand); if (e < near) { near = e; part = id; } }
    if (!part) return false;
    const s = part.slice(-1) as Side, arm = part.startsWith('fore'), big = this.sim.rng.next() < 0.35;
    const seam: SeamId = arm ? (big ? `shoulder${s}` : `elbow${s}`) : big ? `hip${s}` : `knee${s}`;
    this.dropGrip(); this.moveSide = side; this.move = null; this.queue = [];
    // A capped spring, not a hard joint: it can start at arm's length without yanking anyone across the room.
    const joint = this.sim.spring(this.rag.parts[`foreArm${side}`].body, this.handLocal(), foe.rag.parts[part].body, { x: 0, y: -0.1, z: 0 }, 2600, 160, 520);
    this.hold = { joint, foe: foe.id, part, seam, twist: 0, need: this.sim.rng.range(1.3, 2) }; foe.grippedBy = this.id;
    this.set('grapple'); foe.influence = { by: this.id, source: 'rip', t: this.sim.time };
    this.sim.emit('GRAPPLED', this.id, foe.id, 'rip', { lostPartKind: arm ? 'arm' : 'leg' });
    return true;
  }
  letGo() {
    const h = this.hold; if (!h) return; this.hold = null;
    if (h.joint.isValid()) this.sim.world.removeImpulseJoint(h.joint, true);
    const f = this.sim.npc(h.foe); if (f?.grippedBy === this.id) f.grippedBy = null;
    if (this.state === 'grapple') { this.cooldown = 0.6; this.set('approach'); }
  }
  private grapple(dt: number, foe: Npc | undefined) {
    const h = this.hold; if (!h || !foe || !foe.rag.has(h.part) || dist(foe.rag.pos(h.part), this.rag.pos('chest')) > 1.7) { this.letGo(); if (this.state === 'grapple') this.set('approach'); return; }
    // The player works it with the button. Everyone else just leans on it.
    h.twist += dt * (this.pilot ? 0.45 : 1);
    if (this.stateT > 0.35 && Math.floor(this.stateT * 4) !== Math.floor((this.stateT - dt) * 4)) { const at = foe.rag.point(h.part, { x: 0, y: 0.1, z: 0 }); this.sim.fx.push({ kind: 'blood', at, dir: { x: 0, y: 0.5, z: 0 }, power: 0.35 + 0.5 * h.twist / h.need, npc: foe.id, part: h.part }); }
    const away = norm(flat(sub(this.rag.pos('pelvis'), foe.rag.pos('pelvis')))); this.wantVel = mul(away, this.stateT > 0.4 ? 0.9 + 0.7 * Math.sin(this.stateT * 9) : 0);
    // Wriggling out. The tired and the floored don't manage it often.
    if (foe.conscious && this.sim.rng.next() < dt * 0.4 * (foe.stamina / 100) * foe.style.poise * (foe.upright ? 1 : 0.5) * (foe.pilot ? 2 : 1)) { this.letGo(); this.balance -= 0.35; foe.cooldown = 0.1; return; }
    if (h.twist < h.need) return;
    const { seam, part } = h, root = SEAM_CHILD[seam]; this.letGo(); this.sim.detach(foe, seam, this.id, 'rip');
    const item = this.sim.loose.find((l) => l.owner === foe.id && l.root === root); void part;
    if (item && this.armOk(this.moveSide) && this.conscious) { this.takeGrip(item, this.moveSide); this.swings = 1 + Math.floor(this.sim.rng.next() * 3); this.cooldown = 0.35; if (!foe.conscious && !this.pilot) this.set('celebrate'); }
  }
  handLocal(): V3 { return { x: 0, y: -0.2 * this.rag.rig.scale, z: 0 }; }

  // ---- tick -------------------------------------------------------------------------------------------------------

  update(dt: number) {
    this.stateT += dt; this.hitT += dt;
    this.rag.updateClearing();
    if (this.state === 'dead') { this.relax(0); return; }
    this.sense();
    this.balance = Math.min(1, this.balance + dt * (this.state === 'stagger' ? 0.12 : 0.3) * this.style.poise);
    if (this.conscious) this.stamina = Math.min(100, this.stamina + dt * (this.rival ? 0.4 : 2.2));
    this.cooldown -= dt;
    this.wantVel = { x: 0, y: 0, z: 0 };
    if (this.rival) { const r = this.sim.npc(this.rival); if (!r || !r.alive) this.rival = null; }
    if (this.pilot) this.focus = this.sim.focusFor(this);
    if (this.sim.time < this.bleedUntil && this.state !== 'ko') { this.stamina -= dt * 1.5; this.vitality = Math.max(1, this.vitality - dt * 1.2); if (this.stamina <= 0) { this.sim.knockOut(this, this.bleedBy, 'knife'); return; } }
    if (this.grippedBy && !this.sim.npc(this.grippedBy)?.hold) this.grippedBy = null;
    if (this.hold && this.state !== 'grapple') this.letGo();
    if (this.grippedBy) this.balance = Math.min(this.balance, 0.55);

    switch (this.state) {
      case 'ko': this.relax(this.stateT < 0.32 ? 0.34 : 0); this.fence(); if (this.stateT > 9) { this.stamina = 42; this.set('down'); this.downTime = 0.2; } return;
      case 'held': this.flail(); return;
      case 'down': this.lieDown(); return;
      case 'getup': this.getUp(); return;
      case 'crawl': this.crawl(dt); return;
      default: break;
    }
    // Everything below is standing behaviour.
    const pelvisH = this.rag.pos('pelvis').y - this.groundY, stand = this.rag.rig.standHeight;
    const up = rot(this.rag.quat('chest'), { x: 0, y: 1, z: 0 }).y;
    this.bad = (up < 0.45 || pelvisH < stand * 0.62 || this.airT > 0.35) ? this.bad + dt : 0;
    if (this.bad > 0.12 || !this.canStand) { this.fall(); return; }
    this.think(dt);
    // Everyone but the player keeps clear of the steel, unless they're already off balance.
    if (!this.pilot && this.state !== 'stagger') this.wantVel = avoidSteel(this.rag.pos('pelvis'), this.wantVel);
    if (onStair(this.rag.pos('pelvis').x, this.rag.pos('pelvis').z)) { const l = len(this.wantVel); if (l > 1.6 && this.state !== 'stagger') this.wantVel = mul(this.wantVel, 1.6 / l); }
    this.pose(dt);
    this.checkInjuredStanding();
  }

  private sense() {
    const p = this.rag.pos('pelvis');
    const ray = new RAPIER.Ray({ x: p.x, y: p.y, z: p.z }, DOWN_AXIS);
    const hit = this.sim.world.castRay(ray, 6, true, undefined, RAY_GROUND, undefined, undefined, (c) => { const o = this.sim.owners.get(c.handle); return !o || o.kind === 'static' || (o.kind === 'loose' && o.item.kind === 'crate'); });
    this.groundY = hit ? p.y - hit.timeOfImpact : -10;
    const reach = this.rag.rig.standHeight * 1.12;
    const near = p.y - this.groundY < reach;
    this.airT = near ? 0 : this.airT + 1 / 60;
    this.support = near ? 1 : 0;
    if (near) {
      const drop = this.supportY - this.groundY;
      if (drop > 0.6) {
        if (this.lowPointTouching()) { this.sim.emit('LEDGE_FALL', this.blame(), this.id, 'ledge', { strength: drop }); this.supportY = this.groundY; if (this.upright) this.fall(this.blame(), 'ledge'); }
      } else if (Math.abs(this.rag.parts.pelvis.vel.y) < 1.2 && this.state !== 'held') this.supportY = this.groundY;
    }
  }
  private lowPointTouching() {
    for (const id of ['pelvis', 'chest', 'head', 'shinL', 'shinR', 'foreArmL', 'foreArmR'] as PartId[]) if (this.rag.has(id) && this.rag.pos(id).y - this.groundY < 0.34) return true;
    return false;
  }
  private touching(id: PartId, tip: V3, r = 0.13) { if (!this.rag.has(id)) return false; const p = this.rag.point(id, tip); return p.y - this.under(p.x, p.z) < r; }

  /** Knocked cold, the arms go out stiff for a second before everything lets go. */
  private fence() { if (this.stateT < 0.3 && this.stateT > 0.04) for (const s of SIDES) this.arm(s, qmul(qz(0.35), qx(-1.35)), 0.35, 1.3); }
  /** No muscle: used for KO and death. Assist motors release completely. */
  private relax(tone: number) {
    this.tone = tone; this.assist(0, 0, 0, 0, 0);
    for (const [, j] of this.rag.joints) j.gain = 1;
    if (this.stateT < 0.1 || tone > 0) this.rag.drive(tone, 10);
  }

  // ---- decisions ----------------------------------------------------------------------------------------------------

  moveAvailable(m: Move) { return m.use === 'arm' ? this.arms > 0 : m.use === 'leg' ? this.legs === 2 : true; }

  /** The limb this move is already using is still on. */
  moveLive(m: Move) { return m.use === 'arm' ? this.armOk(this.moveSide) : m.use === 'leg' ? this.legs === 2 : true; }

  /** Who this fighter is facing: the assigned opponent, or whoever the player has lined up. */
  foe(): Npc | undefined { const id = this.pilot ? this.focus : this.rival; return id ? this.sim.npc(id) : undefined; }

  private think(dt: number) {
    const rng = this.sim.rng, st = this.style;
    const rival = this.foe();
    const me = this.rag.pos('pelvis');
    if (this.state === 'stagger') {
      // Run with the shove until the feet catch up.
      const v = flat(this.rag.parts.pelvis.vel);
      this.wantVel = mul(v, 0.82);
      if (this.stateT > 0.45 && len(v) < 0.7 && this.balance > 0.25) this.set(rival ? 'approach' : 'idle');
      return;
    }
    if (this.state === 'celebrate') { if (this.stateT > 2.6 || (this.pilot && (this.pilot.queue.length || Math.hypot(this.pilot.x, this.pilot.z) > 0.2))) this.set('idle'); else return; }
    if (this.state === 'grapple') { if (this.pilot) this.drive(dt, this.hold ? this.sim.npc(this.hold.foe) : undefined); const f = this.hold ? this.sim.npc(this.hold.foe) : undefined; if (f) this.face(f.rag.pos('pelvis')); this.grapple(dt, f); return; }
    if (this.pilot) { this.drive(dt, rival); if (this.state === 'idle' || this.state === 'approach') return; }
    else {
      if (this.runFromDog(dt)) return;
      // Somebody left a knife in here. Waste not, want not.
      const stuck = this.sim.loose.find((l) => l.stuck?.npc === this.id);
      if (!stuck) this.pullAt = 0; else if (!this.pullAt) this.pullAt = this.sim.time + rng.range(1.4, 3.2);
      else if (this.sim.time > this.pullAt && this.arms > 0 && !this.grip && (this.state === 'idle' || this.state === 'approach')) { this.pullAt = 0; this.pullKnife(stuck); }
    }
    if (!rival && !this.pilot) {
      if (this.state !== 'idle') { this.move = null; this.queue = []; if (this.grip?.item.kind !== 'knife') this.dropGrip(); this.set('idle'); }
      const look = this.sim.lookTarget(this);
      if (look) this.face(look);
      // Hold a spot. Without this the lean of the idle pose walks them slowly backwards.
      if (!this.home || this.stateT < 0.5 || dist(flat(this.home), flat(me)) > 0.45) this.home = { ...me };
      const back = flat(sub(this.home, me)); this.wantVel = mul(back, Math.min(2.5, 0.5 / Math.max(len(back), 0.01)));
      return;
    }
    const ahead = rot(qy(this.yaw), { x: 0, y: 0, z: 1 }), to = rival ? flat(sub(rival.rag.pos('pelvis'), me)) : mul(ahead, 1.2), d = len(to), dir = norm(to);
    if (!this.pilot || (rival && d < 1.9)) this.wantYaw = Math.atan2(dir.x, dir.z);
    switch (this.state) {
      case 'idle': this.set('approach'); break;
      case 'approach': {
        if (!rival) break;
        // Not on the same bit of floor: go round by the stairs, and save the punches for when they'd land.
        if (!this.pilot) {
          const at = rival.rag.pos('pelvis'), next = d > 2 || Math.abs(rival.groundY - this.groundY) > 0.7 ? this.sim.way(me, at) : at, step = flat(sub(next, me)), L = len(step);
          if (next !== at || Math.abs(rival.groundY - this.groundY) > 0.7) {
            const end = reachable(at), foot = next !== at && L < 0.95 && dist(flat(next), flat(end)) < 0.01 && Math.abs(rival.groundY - this.groundY) > 0.7, lost = foot && L < 0.5; // as close as feet get
            if (L > 0.05) { const u = mul(step, 1 / L); const turned = clamp(0.35 + 0.75 * Math.cos(wrapPi(Math.atan2(u.x, u.z) - this.yaw)), 0.15, 1); this.wantVel = mul(u, lost ? 0 : turned * Math.min(st.speed * 1.15, Math.max(0.7, L * 3))); this.wantYaw = lost ? Math.atan2(dir.x, dir.z) : Math.atan2(u.x, u.z); }
            // Hiding on top of a machine works for about three seconds. Then they get hauled off it by the ankle.
            if (!foot) this.waited = 0; else if ((this.waited += dt) > 2.8 && this.arms > 0 && d < 3.8 && !rival.grippedBy) { this.waited = 0; this.cooldown = 1; rival.impact('pelvis', { x: -dir.x * 330, y: 60, z: -dir.z * 330 }, 5, 2, this.id, 'hand'); }
            break;
          }
        }
        const down = !rival.upright;
        const range = down ? Math.max(1.25, st.preferredRange) : st.preferredRange;
        const gap = d - range;
        const speed = st.speed * (1 + this.fury * 0.35) * (this.arms === 0 ? 1.2 : 1);
        let v = mul(dir, clamp(gap * 2.2, -0.8, 1) * speed);
        if (Math.abs(gap) < 0.6) {
          if (rng.next() < dt * 0.6) this.strafeDir *= -1;
          v = add(v, mul({ x: dir.z, y: 0, z: -dir.x }, st.strafe * this.strafeDir * speed));
        }
        this.wantVel = v;
        if (this.cooldown > 0 || !rival.conscious || this.grippedBy) break;
        if (down && rng.next() > 0.35 + this.fury * 0.5) { this.cooldown = 0.5; break; }
        if (this.grip?.item.kind === 'limb') { // Beat them with it for a bit, then give it back.
          if (this.swings > 0 && d < 1.5) { this.swings--; this.beginMove(MOVES.club!); } else if (this.swings <= 0 || d > 2.4) this.set('throwing');
          break;
        }
        if (d < 1.3 && !this.grip && this.arms > 0 && (down || rival.stamina < 62) && this.sim.time > this.sim.nextRip && rng.next() < 0.5) { this.sim.nextRip = this.sim.time + rng.range(13, 25); if (this.startGrapple(rival)) break; }
        if (!this.grip && this.arms > 0 && d > 1.1 && rng.next() < st.knife) { const k = this.sim.nearestKnife(me, this); if (k) { this.fetching = k; this.set('fetch'); break; } }
        if (this.grip?.item.kind === 'knife' && d > 2.6 && rng.next() < 0.25) { this.set('throwing'); break; }
        if (d > 1.6 && this.arms > 0 && !this.grip && rng.next() < st.throwChance) {
          const item = this.sim.nearestThrowable(me, 2.6, this);
          if (item) { this.fetching = item; this.set('fetch'); break; }
          this.cooldown = 0.6;
        }
        if (d < 1.55) {
          if (!down && !this.grip && this.arms > 0 && rng.next() < st.comboChance) { const [name, list] = rng.pick(st.combos); this.comboName = name; this.queue = list.slice(1).map((x) => MOVES[x]!); if (this.moveAvailable(MOVES[list[0]!]!)) { this.beginMove(MOVES[list[0]!]!); break; } this.queue = []; }
          this.beginMove(this.chooseMove(d, down));
        }
        break;
      }
      case 'windup':
        this.wantVel = mul(dir, d > (this.move?.range ?? 1) * 0.95 ? st.speed * 0.6 : 0);
        if (this.stateT > this.move!.windup * (1 - this.fury * 0.25) * (this.quick ? 0.55 : 1) * (this.pilot ? 0.7 : 1)) {
          if (this.feinting) { this.feinting = false; this.cooldown = 0.12; this.set('approach'); } else { this.moveHit = false; this.set('strike'); }
        }
        break;
      case 'strike': {
        const m = this.move!;
        this.wantVel = mul(dir, d > 0.55 ? m.lunge : 0.2);
        if (!this.moveHit) this.sim.resolveStrike(this, m);
        if (this.stateT > m.active) {
          if (!this.moveHit) {
            this.chain = 0; this.sim.emit('ATTACK_WHIFF', this.id, this.id, this.strikeSource(m), rival ? { target: rival.id } : {});
            if (m.damage > 10) this.balance -= (this.pilot ? 0.2 : 0.45) / st.poise;
            // Missing big while furious calls for a second, worse one.
            if (m.id === 'haymaker' && !this.pilot && !this.retried && this.fury > 0.5 && rng.next() < 0.55) { this.retried = true; this.queue = [m]; this.balance -= 0.2; } else { this.retried = false; if (this.queue.length && rng.next() > 0.4) this.queue = []; }
          } else this.retried = false;
          this.set('recover');
        }
        break;
      }
      case 'recover':
        if (this.queue.length && (rival?.conscious || this.pilot) && this.stateT > (this.move?.recover ?? 0.3) * 0.28) {
          const next = this.queue.shift()!;
          if ((this.pilot || (rival!.upright && d < next.range + 0.75)) && this.moveAvailable(next)) { this.beginMove(next, true); break; }
          this.queue = [];
        }
        this.wantVel = mul(dir, this.queue.length ? st.speed * 0.4 : this.pilot ? 0 : -st.speed * 0.25);
        if (this.stateT > (this.move?.recover ?? 0.3) * (this.pilot ? 0.6 : 1)) { this.move = null; this.queue = []; this.cooldown = rng.range(st.cadence[0], st.cadence[1]) * (1 - this.fury * 0.5); this.set('approach'); if (this.balance < 0) this.fall(this.id); }
        break;
      case 'fetch': {
        const item = this.fetching;
        if (!item || item.heldBy || this.sim.grab?.item === item || this.arms === 0 || this.stateT > 3.5 || !this.sim.loose.includes(item)) { this.fetching = null; this.cooldown = 0.4; this.set('approach'); break; }
        const gap = flat(sub(item.body.translation(), me));
        this.wantYaw = Math.atan2(gap.x, gap.z);
        this.wantVel = mul(norm(gap), len(gap) > 0.45 ? st.speed : 0);
        if (len(gap) < 0.62) { this.fetching = null; this.takeGrip(item, this.armOk('R') ? 'R' : 'L'); if (item.kind === 'knife') { this.cooldown = 0.2; this.set('approach'); } else if (item.kind === 'limb' && this.sim.rng.next() < 0.5) { this.swings = 2; this.cooldown = 0.2; this.set('approach'); } else this.set('throwing'); }
        break;
      }
      case 'throwing':
        if (!this.grip) { this.set('approach'); break; }
        if (this.stateT > 0.95) { const item = this.grip.item; this.dropGrip(); if (rival && d < 7) this.sim.launch(item, rival, this.id); else this.sim.toss(item, dir, this.id); this.cooldown = 0.9; this.set('recover'); }
        break;
      default: break;
    }
  }

  /** The player's hands on the wheel. Movement, facing and turning presses into moves; the rest of the body is the same as ever. */
  private drive(dt: number, foe: Npc | undefined) {
    const p = this.pilot!, push = Math.min(1, Math.hypot(p.x, p.z)), me = this.rag.pos('pelvis'), T = this.sim.time; p.queue = p.queue.filter((q) => T - q.t < 0.55);
    const free = this.state === 'idle' || this.state === 'approach', d = foe ? len(flat(sub(foe.rag.pos('pelvis'), me))) : 9;
    if (this.state === 'grapple') { while (p.queue.length) { const q = p.queue.shift()!; if (q.press === 'grab' && this.hold) this.hold.twist += 0.3; else { this.letGo(); break; } } return; }
    if (free) {
      if (push > 0.12) { this.home = null; this.wantVel = mul({ x: p.x, y: 0, z: p.z }, this.style.speed * 1.35); if (!foe || d > 1.9) this.wantYaw = Math.atan2(p.x, p.z); }
      else { if (!this.home || dist(flat(this.home), flat(me)) > 0.45) this.home = { ...me }; const back = flat(sub(this.home, me)); this.wantVel = mul(back, Math.min(2.5, 0.5 / Math.max(len(back), 0.01))); }
      if (foe && d < 1.9) this.face(foe.rag.pos('pelvis'));
      const want: NpcState = foe && d < 3 ? 'approach' : 'idle'; if (this.state !== want) this.set(want);
    }
    const q = p.queue[0]; if (!q || this.queue.length || this.state === 'windup' || this.state === 'strike' || this.state === 'throwing' || this.state === 'fetch') return;
    if (q.press === 'grab') { if (!free) return; p.queue.shift(); this.grabPress(foe, d); return; }
    if (free && T - this.chainT > 1.1) p.chain = 0; p.queue.shift();
    const held = this.grip?.item.kind, m = q.press === 'kick' ? (d < 0.75 ? MOVES.knee! : p.chain % 3 === 2 ? MOVES.sweep! : MOVES.kick!) : held === 'knife' ? MOVES.stab! : held === 'limb' ? MOVES.club! : q.press === 'heavy' ? (p.chain >= 2 ? MOVES.uppercut! : this.style.moves.check ? MOVES.check! : MOVES.haymaker!) : MOVES[PUNCHES[p.chain % 4]!]!;
    const use = this.moveAvailable(m) ? m : this.legs === 2 && q.press === 'kick' ? MOVES.kick! : MOVES.headbutt!; p.chain++;
    if (free) this.beginMove(use, p.chain > 1); else this.queue = [use];
  }
  private grabPress(foe: Npc | undefined, d: number) {
    if (this.grip) { this.set('throwing'); return; }
    const me = this.rag.pos('pelvis'), item = this.arms ? (this.sim.nearestKnife(me, this, 1.3) ?? this.sim.nearestThrowable(me, 1.3, this)) : null, stuck = this.sim.loose.find((l) => l.stuck?.npc === this.id);
    if (stuck && this.arms) this.pullKnife(stuck); else if (foe && d < 1.35 && !(item && d > 1) && this.startGrapple(foe)) return; else if (item) { this.takeGrip(item, this.armOk('R') ? 'R' : 'L'); this.swings = 99; }
  }
  private pullKnife(k: Loose) {
    const part = k.stuck!.part; this.takeGrip(k, this.armOk('R') ? 'R' : 'L'); this.hitT = 0; this.stamina = Math.max(6, this.stamina - 5);
    this.sim.fx.push({ kind: 'blood', at: this.rag.pos(part), dir: rot(qy(this.yaw), { x: 0, y: 0.4, z: 1 }), power: 1.3, npc: this.id, part });
    this.sim.emit('KNIFE_PULLED', this.id, this.id, 'knife', this.rival ? { target: this.rival } : {});
  }
  /** Being picked out by the dog. Most people run. A few put a boot up. */
  private runFromDog(dt: number): boolean {
    const dog = this.sim.dog, on = !!dog?.hunting(this.id);
    if (!on || !dog) { this.hunted = false; if (this.state === 'flee') this.set('idle'); return false; }
    if (!this.hunted) { this.hunted = true; this.brave = this.sim.rng.next() < 0.3 * this.style.poise; }
    if (this.state === 'windup' || this.state === 'strike' || this.state === 'recover' || this.state === 'throwing') return false;
    const me = this.rag.pos('pelvis'), gap = flat(sub(me, dog.pos)), d = len(gap);
    if (this.brave && this.legs === 2 && d < 1.5 && this.cooldown <= 0 && !dog.latched) { this.wantYaw = Math.atan2(-gap.x, -gap.z); this.move = MOVES.kick!; this.moveHit = false; this.moveSide = this.moveSide === 'L' ? 'R' : 'L'; this.feinting = false; this.set('windup'); return false; }
    if (d > 6 && this.state !== 'flee') return false;
    if (this.state !== 'flee') { this.dropGrip(); this.move = null; this.queue = []; this.set('flee'); this.lap = me.z < -7 ? 2 : this.sim.rng.next() < 0.45 ? 1 : 0; this.lapSide = me.x < 0 ? -1 : 1; }
    // Some of them take the stairs: up one side, along the gallery and down the other, with the dog right behind.
    if (this.lap === 1 && me.z < -7.4) this.lap = 2; if (this.lap === 2 && me.z > -2.6) this.lap = 0;
    if (!this.brave && (this.lap || onStair(me.x, me.z))) { const step = flat(sub(this.sim.way(me, this.lap === 1 ? { x: 8 * this.lapSide, y: 2.2, z: -8.15 } : this.lap === 2 && me.z < -7 && Math.abs(me.x + 8 * this.lapSide) > 0.7 ? { x: -8 * this.lapSide, y: 2.2, z: -8.15 } : { x: 6 * Math.sign(me.x), y: 0, z: 0.4 }), me)); if (len(step) > 0.05) { this.wantVel = mul(norm(step), this.style.speed * 1.5); this.wantYaw = Math.atan2(step.x, step.z); return true; } }
    // Away from the teeth, sliding round the room instead of into a corner.
    const out = norm(gap), mid = mul(flat(me), -1), edge = smooth((len(flat(me)) - 3.4) / 2.6), round = { x: out.z, y: 0, z: -out.x }, s = round.x * mid.x + round.z * mid.z > 0 ? 1 : -1;
    const v = this.brave ? mul(out, d < 1.2 ? 0.4 : 0) : norm(add(add(mul(out, 1 - edge * 0.5), mul(round, s * edge)), mul(norm(mid), edge * 0.6)));
    this.wantVel = mul(v, this.style.speed * 1.5); this.wantYaw = this.brave ? Math.atan2(-gap.x, -gap.z) : Math.atan2(v.x, v.z); void dt; return true;
  }

  /** How long they've stood at the foot of a machine, looking up. */ private waited = 0;
  /** 1: heading up the stairs, 2: along the top and down the far side. */ private lap = 0; private lapSide = 1;
  /** The floor under one foot. On stairs the two feet stand at different heights. */
  private under(x: number, z: number) { const h = floorHeight(x, z, this.groundY + 0.45); return Math.abs(h - this.groundY) < 0.45 ? h : this.groundY; }

  chooseMove(d: number, targetDown: boolean): Move {
    if (this.grip?.item.kind === 'knife' && this.sim.rng.next() < 0.8) return MOVES.stab!;
    const pool: [Move, number][] = [];
    for (const [id, w] of Object.entries(this.style.moves)) {
      const m = MOVES[id]!;
      if (!this.moveAvailable(m) || ARMED.has(id)) continue;
      let k = w * (d < m.range + 0.35 ? 1 : 0.25) * (m.damage > 9 ? 1 + this.fury : 1);
      if (targetDown) k *= m.use === 'leg' ? 2.5 : 0.15;
      pool.push([m, k]);
    }
    if (this.arms === 0) pool.push([MOVES.headbutt!, 9], [MOVES.check!, 3]);
    const total = pool.reduce((a, [, w]) => a + w, 0);
    let r = this.sim.rng.next() * total;
    for (const [m, w] of pool) if ((r -= w) <= 0) return m;
    return MOVES.headbutt!;
  }
  beginMove(m: Move, quick = false) {
    this.move = m; this.moveHit = false; this.quick = quick;
    const other: Side = this.moveSide === 'L' ? 'R' : 'L';
    this.moveSide = m.use === 'arm' ? (this.armOk(other) ? other : this.moveSide) : other;
    if (m.use === 'arm' && !this.armOk(this.moveSide)) this.moveSide = this.armOk('L') ? 'L' : 'R';
    if (this.grip && m.use === 'arm' && this.armOk(this.grip.side)) this.moveSide = this.grip.side;
    this.feinting = !quick && !this.pilot && !this.queue.length && !ARMED.has(m.id) && m.use === 'arm' && this.sim.rng.next() < this.style.feint;
    this.set('windup');
  }
  strikeSource(m: Move): Source { return m.id === 'stab' ? 'knife' : m.id === 'club' ? 'limb' : m.use === 'arm' ? 'fist' : m.use === 'leg' ? 'foot' : m.use === 'head' ? 'head' : 'body'; }
  /** The business end of the current strike. */
  strikeTip(m: Move): { at: V3; v: V3; reach: number } {
    const id: PartId = m.use === 'arm' ? `foreArm${this.moveSide}` : m.use === 'leg' ? `shin${this.moveSide}` : m.use === 'head' ? 'head' : 'chest';
    const k = this.rag.rig.scale;
    if (ARMED.has(m.id) && this.grip) { const b = this.grip.item.body; return { at: m.id === 'club' ? b.translation() : add(b.translation(), rot(b.rotation(), { x: 0, y: 0.1, z: 0 })), v: this.rag.parts[id].vel, reach: m.id === 'club' ? 0.24 : 0.12 }; }
    const local: V3 = m.use === 'arm' ? this.handLocal() : m.id === 'knee' ? { x: 0, y: 0.17 * k, z: 0.07 } : m.use === 'leg' ? { x: 0, y: -0.2 * k, z: 0.06 } : m.use === 'head' ? { x: 0, y: 0.03, z: 0.1 } : { x: 0, y: 0.1, z: 0.12 };
    return { at: this.rag.point(id, local), v: this.rag.parts[id].vel, reach: m.use === 'body' ? 0.16 : m.id === 'knee' ? 0.2 : m.use === 'leg' ? 0.12 : 0.1 };
  }
  private face(at: V3) { const d = flat(sub(at, this.rag.pos('pelvis'))); if (len(d) > 0.3) this.wantYaw = Math.atan2(d.x, d.z); }

  // ---- posing -------------------------------------------------------------------------------------------------------

  /** Bounded help from the reference frame: height, travel, trunk attitude. Strengths are 0..1. */
  private assist(height: number, hStrength: number, travel: number, upright: number, lean: number, pitch = 0, chestTwist = 0, roll = 0) {
    const M = this.rag.mass, p = this.rag.pos('pelvis'), ref = this.rag.ref;
    ref.setTranslation({ x: p.x, y: this.groundY, z: p.z }, false); ref.setRotation(qy(this.yaw), false);
    const { pelvis, chest } = this.rag.hold;
    const v = rot(qy(-this.yaw), this.wantVel);
    motor(pelvis, 1, height, 0, hStrength ? M * 150 : 0, hStrength ? M * 20 : 0, M * G * 2.1 * hStrength);
    motor(pelvis, 0, 0, v.x, 0, M * 9, M * 8 * travel); motor(pelvis, 2, 0, v.z, 0, M * 9, M * 8 * travel);
    // Steady on their feet they correct their own lean. For a moment after a knock they can't.
    const steady = upright * (this.upright && this.state !== 'stagger' ? smooth((this.hitT - 0.15) / 0.5) : 0), firm = 1 + 1.6 * steady;
    { const u = rot(qmul(qy(-this.yaw), this.rag.quat('chest')), { x: 0, y: 1, z: 0 }), ex = pitch + lean - Math.asin(clamp(u.z, -1, 1)), ez = roll + Math.asin(clamp(u.x, -1, 1)); this.trim.x = steady > 0.5 ? clamp(this.trim.x + ex * 0.03, -0.3, 0.3) : this.trim.x * 0.95; this.trim.z = steady > 0.5 ? clamp(this.trim.z + ez * 0.03, -0.3, 0.3) : this.trim.z * 0.95; pitch += this.trim.x; roll += this.trim.z; }
    const a = (j: typeof pelvis, x: number, y: number, z: number, k: number, max: number) => { k *= firm; max *= 0.5 + firm * 0.5; motor(j, 3, x, 0, k, k * 0.14, max); motor(j, 4, y, 0, k, k * 0.14, max * 0.6); motor(j, 5, z, 0, k, k * 0.14, max); };
    a(pelvis, pitch + lean * 0.35, 0, roll * 0.5, 520, 260 * upright);
    a(chest, pitch + lean, chestTwist, roll, 420, 230 * upright);
  }

  private footIdeal(s: Side, lead: number): V3 {
    const w = 0.1 * this.rag.rig.scale * (1 + this.style.stanceWidth) * (s === 'L' ? 1 : -1);
    const stagger = (s === 'L' ? 1 : -1) * 0.09 * this.style.stanceWidth;
    const p = this.rag.pos('pelvis'), v = this.rag.parts.pelvis.vel;
    const o = rot(qy(this.yaw), { x: w, y: 0, z: stagger });
    const x = p.x + o.x + v.x * lead, z = p.z + o.z + v.z * lead; return { x, y: this.under(x, z), z };
  }

  private legs_(dt: number) {
    const st = this.style, k = this.rag.rig.scale, rate = st.stepRate * (this.state === 'stagger' ? 1.35 : 1);
    const speed = len(flat(this.rag.parts.pelvis.vel));
    const err = (s: Side) => len(flat(sub(this.feet[s].plant, this.footIdeal(s, 0))));
    if (!this.feet.L.swinging && !this.feet.R.swinging) {
      const s: Side = err('L') > err('R') ? 'L' : 'R';
      if (err(s) > 0.1 + 0.1 * Math.min(1.8, speed)) { const f = this.feet[s]; f.swinging = true; f.t = 0; f.from = { ...f.plant }; }
    }
    for (const s of SIDES) {
      const f = this.feet[s];
      if (f.swinging) {
        f.t += dt * rate * (1 + speed * 0.35);
        f.to = this.footIdeal(s, 0.18);
        const t = smooth(f.t);
        f.plant = { x: lerp(f.from.x, f.to.x, t), y: lerp(f.from.y, f.to.y, t) + Math.sin(Math.min(1, f.t) * Math.PI) * st.stepLift * (0.75 + 0.3 * Math.min(2, speed)), z: lerp(f.from.z, f.to.z, t) };
        if (f.t >= 1) { f.swinging = false; f.plant.y = this.under(f.plant.x, f.plant.z); }
      } else { f.plant.y = this.under(f.plant.x, f.plant.z); if (err(s) > 0.6) f.plant = this.footIdeal(s, 0); }
      this.legTo(s, { x: f.plant.x, y: f.plant.y + 0.075 * k, z: f.plant.z });
    }
    const w = (s: Side) => (this.feet[s].swinging ? Math.sin(Math.min(1, this.feet[s].t) * Math.PI) : 0); this.gait += (w('L') - w('R') - this.gait) * Math.min(1, dt * 11);
  }

  /** Two-bone IK expressed as hip and knee motor targets, so contacts and hits still win. */
  private legTo(s: Side, ankle: V3, gain = 1.5) {
    const hip = this.rag.joints.get(`hip${s}`), knee = this.rag.joints.get(`knee${s}`);
    if (!hip) return;
    const q = this.rag.quat('pelvis'), h = this.rag.point('pelvis', hip.a1);
    const { thighLen: a, shinLen: b } = this.rag.rig;
    const d = rot(qinv(q), sub(ankle, h)), l = clamp(len(d), 0.2, a + b - 0.004);
    const kneeIn = Math.acos(clamp((a * a + b * b - l * l) / (2 * a * b), -1, 1));
    const hipIn = Math.acos(clamp((a * a + l * l - b * b) / (2 * a * l), -1, 1));
    hip.target = qmul(qFromTo(DOWN_AXIS, norm(d)), qx(-hipIn)); hip.gain = gain;
    if (knee) { knee.hinge = Math.PI - kneeIn; knee.gain = gain; }
  }

  private arm(s: Side, q: Q4, elbow: number, gain = 1) {
    const sh = this.rag.joints.get(`shoulder${s}`), el = this.rag.joints.get(`elbow${s}`);
    if (sh) { sh.target = s === 'L' ? q : qmirror(q); sh.gain = gain; }
    if (el) { el.hinge = -Math.abs(elbow); el.gain = gain; }
  }
  /** Point an arm at a world position from the shoulder. */
  private reach(s: Side, at: V3, elbow: number, gain: number) {
    const sh = this.rag.joints.get(`shoulder${s}`); if (!sh) return;
    const d = norm(rot(qinv(this.rag.quat('chest')), sub(at, this.rag.point('chest', sh.a1))));
    sh.target = qFromTo(DOWN_AXIS, d); sh.gain = gain;
    const el = this.rag.joints.get(`elbow${s}`); if (el) { el.hinge = -Math.abs(elbow); el.gain = gain; }
  }
  private set_(id: JointId, q: Q4, gain = 1) { const j = this.rag.joints.get(id); if (j) { j.target = q; j.gain = gain; } }

  private pose(dt: number) {
    const st = this.style, T = this.sim.time, m = this.move;
    const rate = this.state === 'strike' ? 3 : 6;
    this.yaw = this.yaw + clamp(wrapPi(this.wantYaw - this.yaw), -rate * dt, rate * dt);
    this.bob = Math.sin(T * st.stepRate * 2.2 + this.rag.slot) * st.bob;
    const fight = (this.rival || this.pilot) && this.state !== 'idle' && this.state !== 'flee';
    let crouch = st.crouch * (fight ? 1 : 0.4) + this.bob, lean = st.lean * (fight ? 1 : 0.3), twist = 0, roll = 0;
    // Guard, adjusted when an arm is gone: the remaining arm covers the middle.
    const armsN = this.arms;
    for (const s of SIDES) {
      const [gx, gy, gz] = st.guard;
      const cover = armsN === 1 && fight ? qmul(qy(-0.45), qx(-0.25)) : Q_ID;
      const idle = qmul(qz(0.12 + st.swagger * 0.1), qx(Math.sin(T * 1.3 + (s === 'L' ? 0 : 2)) * 0.05 * (1 + st.swagger)));
      const guard = qmul(cover, qmul(qy(gy), qmul(qz(gz), qx(gx + this.bob * 1.5))));
            // Walking, the arms swing against the legs. In a guard they only rock.
      const pace = Math.min(1.6, len(flat(this.rag.parts.pelvis.vel))), sw = this.gait * pace * (s === 'L' ? 1 : -1);
      if (fight) this.arm(s, qmul(guard, qx(sw * 0.1)), st.guardElbow, 1); else this.arm(s, qmul(idle, qx(sw * (0.55 + st.swagger * 0.25))), 0.25 + st.swagger * 0.3 + Math.max(0, -sw) * 0.5, 0.9);
    }
    // Weight rolls over whichever foot is down, and the body leads into a change of speed.
    { const v = rot(qy(-this.yaw), sub(this.wantVel, this.rag.parts.pelvis.vel)), pace = Math.min(1.5, len(flat(this.rag.parts.pelvis.vel))); roll += this.gait * 0.05 * (0.4 + pace) * (1 + st.swagger * 0.6); twist -= this.gait * 0.13 * pace; if (this.state !== 'stagger') { lean += clamp(v.z * 0.07, -0.12, 0.16) + pace * 0.05 * (this.wantVel.x || this.wantVel.z ? 1 : 0); roll -= clamp(v.x * 0.05, -0.09, 0.09); } }
    this.set_('waist', Q_ID, 1); this.set_('neck', Q_ID, 1);
    let kick: { at: V3 } | null = null;
    const rival = this.foe();
    if (m && (this.state === 'windup' || this.state === 'strike' || this.state === 'recover')) {
      const front = add(this.rag.pos('pelvis'), rot(qy(this.yaw), { x: 0, y: m.aim === 'head' ? 0.65 : m.aim === 'chest' ? 0.3 : -0.7, z: 0.9 })), dogged = !this.pilot && this.sim.dog?.hunting(this.id);
      const aim = dogged ? this.sim.dog!.pos : rival && dist(rival.rag.pos('pelvis'), this.rag.pos('pelvis')) < 2 ? rival.rag.pos(m.aim === 'head' ? 'head' : m.aim === 'chest' ? 'chest' : rival.rag.has('shinL') ? 'shinL' : 'pelvis') : front;
      const s = this.moveSide, sg = s === 'L' ? 1 : -1;
      const wind = this.state === 'windup' ? smooth(this.stateT / (m.windup * (this.quick ? 0.55 : 1))) : 0, go = Math.min(1, this.stateT / (m.active * 0.55));
      if (this.state !== 'recover') {
        if (m.use === 'arm') {
          const lat = rot(qy(this.yaw), { x: sg, y: 0, z: 0 });
          if (wind) {
            twist = 0.55 * sg * wind * (m.id === 'haymaker' || m.id === 'backfist' ? 1.4 : 1);
            if (m.id === 'uppercut') { crouch += 0.1 * wind; this.arm(s, qmul(qz(0.2), qx(0.5)), 1.5, 1.5); } else if (m.id === 'hook') this.arm(s, qmul(qz(1.35), qx(0.2)), 1.7, 1.5); else if (m.id === 'club' || m.id === 'stab') this.arm(s, m.id === 'club' ? qmul(qz(0.5), qx(-2.6)) : qmul(qz(0.4), qx(0.7)), 1.5, 1.5); else this.arm(s, qmul(qz(m.id === 'haymaker' ? 1.2 : 0.35), qx(0.55)), 2.1, 1.4);
          }
          // Each punch comes in on its own line: hooks from the side, uppercuts from below, the backfist from across the body.
          else if (m.id === 'hook') { twist = -0.8 * sg * go; lean += 0.1; this.reach(s, add(aim, mul(lat, 0.45 * (1 - go))), 0.7, m.gain); }
          else if (m.id === 'uppercut') { twist = -0.4 * sg; crouch -= 0.03 * go; lean += 0.02; this.reach(s, add(aim, { x: 0, y: -0.55 * (1 - go), z: 0 }), 0.75, m.gain); }
          else if (m.id === 'backfist') { twist = 0.7 * sg * (1 - 2 * go); lean += 0.1; this.reach(s, add(aim, mul(lat, -0.5 * (1 - go))), 0.15, m.gain); }
          else if (m.id === 'club') { twist = -0.4 * sg; lean += 0.3; this.reach(s, add(aim, { x: 0, y: 0.35 * (1 - go), z: 0 }), 0.2, m.gain); }
          else { twist = -0.55 * sg; lean += 0.14; this.reach(s, aim, 0.12, m.gain); }
        } else if (m.use === 'body') { lean += wind ? -0.12 * wind : 0.42; twist = 0.6 * sg; crouch += 0.07; for (const a of SIDES) this.arm(a, qmul(qy(-0.5), qx(-0.7)), 1.9, 1.3); }
        else if (m.use === 'head') lean += wind ? -0.35 * wind : 0.55;
        else { lean -= 0.18; kick = { at: wind ? add(this.rag.pos('pelvis'), rot(qy(this.yaw), { x: 0.1 * sg, y: -0.35, z: 0.32 })) : m.id === 'sweep' ? { ...aim, y: this.groundY + 0.25 } : m.id === 'knee' ? add(this.rag.pos('pelvis'), rot(qy(this.yaw), { x: 0.05 * sg, y: -0.18, z: 0.3 })) : aim }; }
      }
    }
    if (this.state === 'stagger') { // windmill
      const w = this.stateT * 11;
      for (const s of SIDES) this.arm(s, qmul(qz(1.1 + 0.4 * Math.sin(w)), qx(Math.sin(w + (s === 'L' ? 0 : 1.7)) * 0.9)), 0.5, 1);
      const push = rot(qy(-this.yaw), this.rag.parts.pelvis.vel); lean -= clamp(push.z * 0.1, -0.3, 0.3); roll = clamp(push.x * 0.08, -0.25, 0.25);
    }
    if (this.state === 'throwing' && this.grip) {
      const wind = this.stateT < 0.7;
      this.arm(this.grip.side, wind ? qmul(qz(0.5), qx(-2.5)) : qx(-1.5), wind ? 1.5 : 0.1, wind ? 1.3 : 2.4); lean += wind ? -0.15 : 0.25;
    }
    if (this.state === 'fetch') { crouch += 0.18; lean += 0.45; }
    if (this.state === 'grapple' && this.hold) {
      const f = this.sim.npc(this.hold.foe), at = f?.rag.pos(this.hold.part), w = Math.sin(this.stateT * 9);
      if (at) for (const s of SIDES) this.reach(s, at, s === this.moveSide ? 0.5 + 0.3 * w : 0.7, 1.7); lean += at && at.y < this.groundY + 0.6 ? 0.55 : -0.12 + 0.12 * w; crouch += at && at.y < this.groundY + 0.6 ? 0.2 : 0.08; twist = 0.4 * w;
    }
    if (this.state === 'flee' && !this.brave) { lean += 0.16; for (const s of SIDES) { const w = Math.sin(this.stateT * 13 + (s === 'L' ? 0 : 1.6)); this.arm(s, qmul(qz(0.6 + 0.3 * w), qx(-2.4 + 0.35 * w)), 0.4, 1.2); } }
    if (this.state === 'celebrate') {
      const w = Math.sin(this.stateT * 9) * 0.25;
      // Two good arms wave. A stump sprays, and it knows it.
      const stump = SIDES.find((s) => !this.armOk(s) && this.stumpOk(s));
      if (stump) { this.arm(stump, qmul(qz(1.7 + Math.sin(this.stateT * 7) * 0.7), qx(-0.3)), 0, 1.6); twist = Math.sin(this.stateT * 7) * 0.3; }
      else if (st.swagger > 0.6) for (const s of SIDES) this.arm(s, qmul(qz(2.1 + w), qx(-0.2)), 0.5, 1.2);
      else if (st.swagger > 0.25) for (const s of SIDES) this.arm(s, qmul(qy(-0.3), qx(-0.5)), 1.9, 1);
      else this.arm(this.armOk('R') ? 'R' : 'L', qx(-1.5 + w), 0.4, 1.2);
    }
    if (this.speaking && !fight && this.state === 'idle') this.arm(this.armOk('R') ? 'R' : 'L', qmul(qz(0.25), qx(-0.9 + Math.sin(T * 7) * 0.25)), 1.2 + Math.sin(T * 5) * 0.3, 1.1);

    // Head tracks whoever matters.
    const look = rival && (!this.pilot || dist(rival.rag.pos('pelvis'), this.rag.pos('pelvis')) < 3) ? rival.rag.pos('head') : this.sim.lookTarget(this);
    if (look) {
      const d = norm(rot(qinv(this.rag.quat('chest')), sub(look, this.rag.pos('head'))));
      this.set_('neck', qmul(qy(clamp(Math.atan2(d.x, d.z), -0.8, 0.8)), qx(clamp(-Math.asin(clamp(d.y, -1, 1)), -0.45, 0.45))), 1);
    }
    const kn = this.knock, soft = kn ? 1 - smooth(this.hitT / (0.26 + kn.k * 0.22)) : 0;
    if (kn && soft > 0.01) {
      const core = kn.part === 'chest' || kn.part === 'pelvis', g = 1 - 0.8 * soft, a = soft * kn.k;
      if (kn.part === 'head') { this.set_('neck', qmul(qy(clamp(kn.dir.x, -1, 1) * 0.8 * a), qx(clamp(-kn.dir.z, -1, 1) * 0.55 * a)), g); const w = this.rag.joints.get('waist'); if (w) w.gain *= 1 - 0.55 * soft; twist += kn.dir.x * 0.5 * a; lean += kn.dir.z * 0.16 * a; }
      else if (core) { lean += (kn.dir.z < 0 ? 0.5 : -0.3) * a; crouch += 0.09 * a; const n = this.rag.joints.get('neck'); if (n) n.gain *= g; if (kn.dir.z < 0 && kn.k > 0.6 && this.state !== 'stagger') for (const s of SIDES) if (!this.move || s !== this.moveSide) this.arm(s, qmul(qy(-0.7), qx(-0.35)), 1.9, 1.1); }
      else { const j = this.rag.joints.get((kn.part.startsWith('foreArm') ? 'elbow' : kn.part.startsWith('upper') ? 'shoulder' : kn.part.startsWith('thigh') ? 'hip' : 'knee') + kn.part.slice(-1) as SeamId); if (j) j.gain *= g; if (kn.part.startsWith('shin') || kn.part.startsWith('thigh')) crouch += 0.12 * a; }
    }
    this.legs_(dt);
    if (kn && soft > 0.01 && (kn.part.startsWith('shin') || kn.part.startsWith('thigh'))) { const s = kn.part.slice(-1), k = this.rag.joints.get(`knee${s}` as SeamId); if (k) k.gain *= 1 - 0.7 * soft; }
    if (kick) this.legTo(this.moveSide, kick.at, m!.gain);
    const strength = this.state === 'stagger' ? 0.55 : clamp(0.55 + this.balance * 0.6, 0.3, 1);
    this.tone = this.state === 'stagger' ? 0.65 : 1;
    this.assist(this.rag.rig.standHeight * (1 - crouch), this.support * strength, this.support * (this.state === 'stagger' ? 0.5 : 1), this.support * strength, lean, 0, twist, roll);
    this.rag.drive(this.tone, st.omega);
  }

  // ---- off their feet -------------------------------------------------------------------------------------------------

  private flail() {
    const T = this.stateT;
    this.tone = 0.3; this.assist(0, 0, 0, 0, 0);
    for (const s of SIDES) {
      const o = s === 'L' ? 0 : 2.1;
      this.arm(s, qmul(qz(0.9 + 0.5 * Math.sin(T * 9 + o)), qx(-0.8 + Math.sin(T * 8 + o))), 0.9 + 0.6 * Math.sin(T * 10 + o));
      this.set_(`hip${s}`, qx(-0.5 + 0.7 * Math.sin(T * 8.5 + o)));
      const kn = this.rag.joints.get(`knee${s}`); if (kn) kn.hinge = 0.9 + 0.7 * Math.sin(T * 9 + o);
    }
    this.set_('waist', Q_ID); this.set_('neck', Q_ID);
    this.rag.drive(this.tone, 14);
  }

  private lieDown() {
    // On the way down some go over like a plank and some fold up, but the hands go out either way. Then loose.
    const early = this.stateT < 0.55, t = this.stateT, v = rot(qy(-this.yaw), this.rag.parts.chest.vel), high = this.rag.pos('chest').y - this.groundY > 0.55, back = v.z < -0.3;
    this.tone = early && high ? 0.5 : t < 0.8 ? 0.22 : 0.12; this.assist(0, 0, 0, 0, 0);
    for (const s of SIDES) {
      if (early && high) { const w = Math.sin(t * 15 + (s === 'L' ? 0 : 2)) * 0.4; if (back) this.arm(s, qmul(qz(0.9 + w), qx(0.55)), 0.4, 1.3); else this.arm(s, qmul(qz(0.35 + w * 0.3), qx(-1.55)), 0.3, 1.5); }
      else this.arm(s, qmul(qz(0.5), qx(-0.8)), 1.1);
      this.set_(`hip${s}`, qx(this.plank && early ? (s === 'L' ? -0.3 : 0.05) : -0.6)); const kn = this.rag.joints.get(`knee${s}`); if (kn) kn.hinge = this.plank && early ? 0.12 : 0.85;
    }
    this.set_('waist', qx(back ? 0.35 : 0.1)); this.set_('neck', qx(back ? 0.5 : -0.35));
    this.rag.drive(this.tone, 12);
    if (this.stateT < this.downTime || this.support === 0) return;
    if (len(this.rag.parts.pelvis.vel) > 0.9 && this.stateT < this.downTime + 2) return;
    this.yaw = this.lyingYaw(); this.faceUp = rot(this.rag.quat('chest'), { x: 0, y: 0, z: 1 }).y > 0;
    this.set(this.canStand ? 'getup' : 'crawl');
  }
  /** Heading for someone on the floor: where the head points, flipped if they are on their back. */
  private lyingYaw() {
    const q = this.rag.quat('chest'), fwd = rot(q, { x: 0, y: 0, z: 1 });
    if (Math.abs(fwd.y) < 0.6) return Math.atan2(fwd.x, fwd.z);
    const up = mul(rot(q, { x: 0, y: 1, z: 0 }), fwd.y > 0 ? -1 : 1);
    return Math.atan2(up.x, up.z);
  }

  private getUp() {
    const T = 1.8 * this.style.getup, t = this.stateT / T, stand = this.rag.rig.standHeight, k = this.rag.rig.scale;
    const me = this.rag.pos('pelvis'), h = me.y - this.groundY;
    if (this.support === 0 && this.airT > 0.3) { this.set('down'); this.downTime = 0.6; return; }
    // On their back they sit up, rock over their feet and drive up. On their front they push up, bring a foot through and drive up.
    const keys = this.faceUp ? RISE_BACK : RISE_FRONT, [high, hips, chest, grip] = pose(keys, t);
    this.tone = lerp(0.6, 0.95, Math.min(1, t * 1.5));
    const lead: Side = this.rag.slot % 2 ? 'L' : 'R', onKnee = t > 0.52 && t < 0.84, f = rot(qy(this.yaw), { x: 0, y: 0, z: 1 });
    for (const s of SIDES) {
      if (s === lead && onKnee) this.reach(s, this.rag.point(`thigh${s}`, { x: 0, y: -0.2 * k, z: 0.1 }), 0.55, 1.2);
      else if (t < 0.45) { if (this.faceUp) this.arm(s, qmul(qz(0.35), qx(lerp(0.2, 0.95, smooth(t / 0.25)))), lerp(0.9, 0.15, smooth(t / 0.3)), 1.2); else this.arm(s, qmul(qz(0.2), qx(-1.35)), lerp(1.7, 0.25, smooth(t / 0.28)), 1.5); }
      else this.arm(s, qmul(qz(0.4), qx(-0.45 * (1 - smooth((t - 0.6) / 0.4)))), 0.5, 1);
    }
    this.set_('waist', qx(clamp(chest - hips, -0.4, 0.8))); this.set_('neck', qx(this.faceUp && t < 0.45 ? 0.45 : -0.35 * (1 - smooth((t - 0.6) / 0.35))));
    // Feet go to a spot on the floor and stay there. The body moves over them.
    for (const s of SIDES) {
      const ft = this.feet[s], first = s === lead; let z: number, move = 0.1;
      if (this.faceUp) { z = first ? 0.36 : 0.46; if (t > 0.34 && t < 0.86) move = 0; else if (t >= 0.86) z = 0; } else { z = first ? (t < 0.36 ? -0.55 : 0.2) : t < 0.7 ? -0.5 : 0; if (first && t > 0.56 && t < 0.86) move = 0; if (t >= 0.86) z = 0; }
      const i0 = this.footIdeal(s, 0), i = { x: i0.x + f.x * z * k, y: i0.y, z: i0.z + f.z * z * k }, gap = dist(ft.plant, i);
      if (gap > 0.9) ft.plant = i; else if (move) ft.plant = { x: lerp(ft.plant.x, i.x, move), y: i.y, z: lerp(ft.plant.z, i.z, move) };
      ft.swinging = false; this.legTo(s, { ...ft.plant, y: ft.plant.y + (0.075 + (move ? Math.min(0.08, gap * 0.3) : 0)) * k }, 1.3);
    }
    const over = add(mul(add(this.feet.L.plant, this.feet.R.plant), 0.5), mul(f, -0.05)), go = t > 0.42 ? smooth((t - 0.42) / 0.12) : 0; this.wantVel = { x: clamp((over.x - me.x) * 5, -1.3, 1.3) * go, y: 0, z: clamp((over.z - me.z) * 5, -1.3, 1.3) * go };
    const lean = (chest - hips) / 0.65;
    this.assist(high * stand, grip, 0.35 + 0.65 * go, 0.75 + 0.25 * smooth(t / 0.4), lean, hips - 0.35 * lean);
    this.rag.drive(this.tone, 16);
    const up = rot(this.rag.quat('chest'), { x: 0, y: 1, z: 0 }).y;
    if (t > 0.9 && h > stand * 0.86 && up > 0.85) {
      this.balance = 0.8; this.bad = 0; this.set(this.rival ? 'approach' : 'idle'); this.cooldown = 0.5;
      this.sim.emit('RECOVERED', this.id, this.id, 'none', {});
    } else if (t > 2.4) { this.set('down'); this.downTime = 0.4; }
  }

  /** Nobody crawls on their back. Throw an arm and a hip across and end up face down, heading wherever the head points. */
  private rollOver() {
    const q = this.rag.quat('chest'), f = rot(q, { x: 0, y: 0, z: 1 }), long = rot(q, { x: 0, y: 1, z: 0 }); if (f.y < (this.rolled ? -0.55 : -0.1) || Math.abs(long.y) > 0.85) return false;
    const side = rot(q, { x: 1, y: 0, z: 0 }), way = f.y > 0.9 ? (this.rag.slot % 2 ? 1 : -1) : side.y > 0 ? -1 : 1; this.yaw = this.wantYaw = Math.atan2(long.x, long.z);
    for (const id of ['chest', 'pelvis'] as const) { const b = this.rag.parts[id].body, av = b.angvel(), spin = av.x * long.x + av.y * long.y + av.z * long.z; b.applyTorqueImpulse(mul(long, clamp((-way * 5 - spin) * this.rag.parts[id].mass * 0.05, -5, 5)), true); }
    const over: Side = way > 0 ? 'L' : 'R'; for (const s of SIDES) { this.arm(s, s === over ? qmul(qy(s === 'L' ? -0.8 : 0.8), qx(-1.5)) : qz(0.15), 0.4, 1.2); this.set_(`hip${s}`, qx(s === over ? -0.7 : -0.1)); const k = this.rag.joints.get(`knee${s}`); if (k) k.hinge = s === over ? 1 : 0.2; }
    this.set_('waist', Q_ID); this.set_('neck', Q_ID); this.tone = 0.5; this.wantVel = { x: 0, y: 0, z: 0 }; this.assist(0, 0, 0, 0, 0); this.rag.drive(this.tone, 14); return true;
  }

  private crawl(dt: number) {
    if (this.support === 0) { this.relax(0.2); if (this.airT > 0.3) { this.set('down'); this.downTime = 0.5; } return; }
    if (this.stateT < dt * 1.5) this.rolled = 0; if (this.rolled < 0.55 && this.rollOver()) { this.rolled += dt; return; }
    const rival = this.foe(), P = this.pilot, steer = P && Math.hypot(P.x, P.z) > 0.15 ? P : null;
    const me = this.rag.pos('pelvis');
    const goal = steer ? add(me, { x: steer.x * 2, y: 0, z: steer.z * 2 }) : P ? null : rival && rival.alive ? this.sim.way(me, rival.rag.pos('pelvis')) : null;
    const gap = steer || P ? (rival ? len(flat(sub(rival.rag.pos('pelvis'), me))) : 9) : rival && goal ? len(flat(sub(rival.rag.pos('pelvis'), me))) + (Math.abs(rival.groundY - this.groundY) > 0.7 ? 2 : 0) : 9;
    if (goal) this.face(goal);
    this.yaw += clamp(wrapPi(this.wantYaw - this.yaw), -1.3 * dt, 1.3 * dt);
    // Count what is really bearing on the floor; the pull is only as strong as those contacts.
    const hand = this.handLocal();
    const contacts = SIDES.filter((s) => this.touching(`foreArm${s}`, hand, 0.16)).length + (this.arms === 0 ? 1 : 0) + 0.5 * SIDES.filter((s) => this.touching(`shin${s}`, { x: 0, y: -0.18, z: 0 }, 0.2)).length;
    this.crawlPhase += dt * 3.4;
    for (const s of SIDES) {
      const ph = Math.sin(this.crawlPhase + (s === 'L' ? 0 : Math.PI));
      this.arm(s, qmul(qz(0.35), qx(-1.9 - 0.65 * ph)), 0.9 - 0.6 * ph, 1.1);
      const thigh = this.rag.joints.get(`hip${s}`), kn = this.rag.joints.get(`knee${s}`);
      if (thigh) { thigh.target = qmul(qz(s === 'L' ? 0.4 : -0.4), qx(-0.45 + 0.45 * ph)); thigh.gain = 1; }
      if (kn) { kn.hinge = 0.7 - 0.5 * ph; kn.gain = 1; }
    }
    this.set_('waist', qx(-0.25)); this.set_('neck', qx(-0.5));
    const wants = steer ? true : P ? false : goal ? gap > 0.75 : this.stateT < 2.2;
    const f = rot(qy(this.yaw), { x: 0, y: 0, z: 1 });
    this.wantVel = mul(f, wants ? (this.arms > 0 ? 0.55 : 0.2) * (0.6 + 0.4 * Math.sin(this.crawlPhase * 2)) : 0); if (!P) this.wantVel = avoidSteel(me, this.wantVel);
    // Uphill takes more pull, and the body has to lie along the steps instead of into them.
    const hill = onStair(me.x, me.z) || onStair(f.x * 0.3 + me.x, f.z * 0.3 + me.z) ? -f.z * RAMP_TILT : 0; if (hill > 0.05) this.wantVel = mul(this.wantVel, 1 + hill * 5);
    if (rival && rival.conscious && gap < 1.15 && this.arms > 0 && this.cooldown <= 0 && !this.move && (!P || P.queue.length)) { if (P) P.queue = []; this.move = MOVES.crawlSwipe!; this.moveSide = this.armOk('R') ? 'R' : 'L'; this.moveHit = false; this.stateT = 0; }
    if (this.move && rival) {
      const swipe = this.stateT < this.move.windup + this.move.active;
      if (this.stateT > this.move.windup && swipe) { this.reach(this.moveSide, rival.rag.pos(rival.rag.has('shinL') ? 'shinL' : 'pelvis'), 0.1, 2.4); if (!this.moveHit) this.sim.resolveStrike(this, this.move); }
      if (!swipe) { if (!this.moveHit) this.sim.emit('ATTACK_WHIFF', this.id, this.id, 'fist', { target: rival.id }); this.move = null; this.cooldown = this.sim.rng.range(1.2, 2.4); }
    } else if (this.move) this.move = null;
    this.tone = 0.75;
    const up = Math.max(0, hill); this.assist(0.17 + up * 0.3, contacts > 0 ? 0.3 + up : 0, Math.min(1, contacts * 0.55) * (1 + up * 3), contacts > 0 ? 0.45 : 0.15, 0, 1.38 - hill);
    this.rag.drive(this.tone, 14);
    const pi = this.pendingInjury;
    if (pi) {
      if (!pi.from && contacts > 0) pi.from = { ...me };
      if (pi.from && contacts > 0 && len(flat(sub(me, pi.from))) > 0.22) this.recovered('crawl');
      else if (this.moveHit) this.recovered('attack');
    }
  }

  private checkInjuredStanding() {
    const pi = this.pendingInjury;
    if (!pi || pi.kind !== 'arm') return;
    if (this.moveHit && this.state === 'strike') this.recovered('attack');
    else if (this.sim.time - pi.t > 1.6 && this.state !== 'stagger' && this.balance > 0.6) this.recovered('brace');
  }
  private recovered(how: 'brace' | 'attack' | 'crawl') {
    const pi = this.pendingInjury!; this.pendingInjury = null;
    this.sim.emit('INJURED_RECOVERY', pi.by, this.id, 'none', { how, lostPartKind: pi.kind, detachSeq: pi.seq });
  }

  /** Influence is physical, so it is recorded for bodies too. Only the conscious react. */
  grabbed() { this.dropGrip(); this.letGo(); this.queue = []; this.move = null; this.influence = { by: OPERATOR, source: 'hand', t: this.sim.time }; if (this.conscious) this.set('held'); }
  released() { this.influence = { by: OPERATOR, source: 'hand', t: this.sim.time }; if (this.state === 'held') { this.set('down'); this.downTime = this.sim.rng.range(0.5, 0.9); } }
  dispose() { this.dropGrip(); this.letGo(); this.rag.dispose(); }
}
