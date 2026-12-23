// The dog. Two bodies and a bad attitude: legs are drawn, not simulated. It can be stunned, thrown and called off, never killed.
import RAPIER from '@dimforge/rapier3d-compat';
import type { Collider, ImpulseJoint, RigidBody } from '@dimforge/rapier3d-compat';
import { avoidSteel, DOG_DOOR, onStair } from './arena.ts';
import { type ActorId, OPERATOR } from './events.ts';
import { add, clamp, dist, flat, len, mul, norm, qinv, type Q4, qmul, qx, qy, rot, sub, type V3, wrapPi } from './math.ts';
import type { Npc } from './npc.ts';
import { DOG_GROUPS, motor, RAY_GROUND } from './ragdoll.ts';
import type { PartId, SeamId, Side } from './rig.ts';
import type { Loose, Sim } from './sim.ts';

export type DogState = 'chase' | 'leap' | 'latch' | 'back' | 'stun' | 'held' | 'thrown' | 'parade' | 'sit' | 'leave';
const HEIGHT = 0.47, DOWN: V3 = { x: 0, y: -1, z: 0 }, NECK: V3 = { x: 0, y: 0.09, z: 0.3 }, NAPE: V3 = { x: 0, y: -0.02, z: -0.1 }, MOUTH: V3 = { x: 0, y: -0.03, z: 0.19 };

export class Dog {
  torso: RigidBody; head: RigidBody; colliders: Collider[]; by: ActorId;
  state: DogState = 'chase'; stateT = 0; target: ActorId | null; prevT: { p: V3; q: Q4 }; prevH: { p: V3; q: Q4 }; vel: V3 = { x: 0, y: 0, z: 0 };
  /** Last time it was in the steel. Offended, never hurt. */ scalded = -9;
  yaw: number; speed = 0; groundY = 0; bites = 0; gone = false; /** How bloody the muzzle is, 0..1. */ gore = 0; barkT = 0;
  private neck: ImpulseJoint; private bite: { joint: ImpulseJoint; npc: ActorId; part: PartId; next: number; until: number } | null = null;
  private limb: { joint: ImpulseJoint; item: Loose } | null = null; private downT = 0; private bearing = 0; private sim: Sim;

  constructor(sim: Sim, by: ActorId, target: ActorId | null, at: V3 = DOG_DOOR) {
    this.sim = sim; this.by = by; this.target = target; this.yaw = Math.atan2(-at.x, -at.z); const q = qy(this.yaw), w = sim.world, body = (p: V3) => w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setRotation(q).setLinearDamping(0.1).setAngularDamping(1.5).setCcdEnabled(true));
    const hp = add(at, rot(q, sub(NECK, NAPE))); this.torso = body(at); this.head = body(hp);
    const flags = (d: RAPIER.ColliderDesc) => d.setFriction(0.5).setRestitution(0.05).setCollisionGroups(DOG_GROUPS).setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(120);
    this.colliders = [w.createCollider(flags(RAPIER.ColliderDesc.capsule(0.23, 0.15)).setRotation(qx(Math.PI / 2)).setMass(33), this.torso), w.createCollider(flags(RAPIER.ColliderDesc.ball(0.11)).setMass(5), this.head)];
    for (const c of this.colliders) sim.owners.set(c.handle, { kind: 'dog', dog: this });
    this.neck = w.createImpulseJoint(RAPIER.JointData.spherical(NECK, NAPE), this.torso, this.head, true); this.neck.setContactsEnabled(false);
    for (const a of [3, 4, 5]) { RAPIER.SphericalImpulseJoint.prototype.configureMotorModel.call(this.neck as never, a, RAPIER.MotorModel.ForceBased); motor(this.neck, a, 0, 0, 90, 9, 60); }
    this.prevT = { p: at, q }; this.prevH = { p: hp, q };
  }
  get pos() { return this.torso.translation(); }
  get mouth() { return add(this.head.translation(), rot(this.head.rotation(), MOUTH)); }
  get latched() { return !!this.bite; }
  get latchedTo() { return this.bite?.npc ?? null; }
  get awake() { return this.state !== 'stun' && this.state !== 'held' && this.state !== 'thrown'; }
  get carrying() { return this.limb?.item ?? null; }
  /** True while this fighter is the one it has picked out and it is in a state to do something about it. */
  hunting(id: ActorId) { return this.target === id && (this.state === 'chase' || this.state === 'leap' || this.state === 'latch' || this.state === 'back'); }
  private set(s: DogState) { this.state = s; this.stateT = 0; }
  capture() { this.prevT = { p: this.torso.translation(), q: this.torso.rotation() }; this.prevH = { p: this.head.translation(), q: this.head.rotation() }; this.vel = this.torso.linvel(); }

  /** Called off. It remembers that through being kicked, dropped or thrown on the way out. */
  off = false; private offT = 0;
  back() { this.off = false; if (this.state === 'leave') this.set('chase'); }
  sic(id: ActorId) { this.off = false; if (this.state === 'leave' || this.state === 'sit') this.set('chase'); if (this.target !== id) { this.unlatch(); this.target = id; if (this.state === 'latch') this.set('chase'); } }
  callOff() { this.unlatch(); this.drop(); this.off = true; this.offT = 0; if (this.awake) this.set('leave'); }
  /** A good kick, or a crate. It gets up angrier, and it knows who did it. */
  hurt(by: ActorId, push: V3) {
    this.unlatch(); this.drop(); this.torso.applyImpulse(push, true); this.torso.applyTorqueImpulse({ x: push.z * 0.05, y: 0, z: -push.x * 0.05 }, true);
    if (this.state !== 'held') { this.set('stun'); this.downT = this.sim.rng.range(1, 1.9); } if (!this.off && by !== OPERATOR && this.sim.npc(by)) this.target = by;
    this.sim.fx.push({ kind: 'yelp', at: this.pos, dir: push, power: 1 });
  }
  grabbed() { this.unlatch(); this.drop(); this.set('held'); }
  released() { if (this.state === 'held') this.set('thrown'); }
  /** Thrown at someone, teeth first. */
  touched(npc: Npc, part: PartId) { if ((this.state === 'thrown' && len(this.vel) > 2.5) || (this.state === 'leap' && npc.id === this.target)) { this.target = npc.id; if (this.state === 'thrown') this.by = OPERATOR; this.off = false; this.wantLatch = { npc: npc.id, part }; } }
  private wantLatch: { npc: ActorId; part: PartId } | null = null;

  unlatch() { const b = this.bite; if (!b) return; this.bite = null; if (b.joint.isValid()) this.sim.world.removeImpulseJoint(b.joint, true); }
  drop() { const l = this.limb; if (!l) return; this.limb = null; if (l.joint.isValid()) this.sim.world.removeImpulseJoint(l.joint, true); if (l.item.heldBy === 'dog') l.item.heldBy = null; }
  private latch(n: Npc, part: PartId) {
    this.unlatch(); const b = n.rag.parts[part]; if (!b.attached) return; const m = this.mouth, local = rot(qinv(b.body.rotation()), sub(m, b.body.translation())), L = len(local), cap = part === 'chest' || part === 'pelvis' ? 0.17 : 0.13;
    this.bite = { joint: this.sim.spring(this.head, MOUTH, b.body, L > cap ? mul(local, cap / L) : local, 9000, 300, 900), npc: n.id, part, next: 0.25, until: this.sim.rng.range(1.7, 3.1) }; this.set('latch'); this.bites++; this.gore = Math.min(1, this.gore + 0.25);
    this.sim.emit('DOG_BITE', this.by, n.id, 'dog', { part, strength: 9 }); this.chew(n, part, 7, 0.4);
  }
  private chew(n: Npc, part: PartId, damage: number, balance: number) {
    const dir = norm({ x: this.sim.rng.range(-1, 1), y: 0.5, z: this.sim.rng.range(-1, 1) }); this.sim.fx.push({ kind: 'blood', at: this.mouth, dir, power: 0.8 + this.sim.rng.next() * 0.5, npc: n.id, part }, { kind: 'chew', at: this.mouth, dir, power: 0.8 });
    n.impact(part, mul(dir, 14), damage, balance, this.by, 'dog');
  }
  private pickPart(n: Npc): PartId { const all = (['foreArmL', 'foreArmR', 'shinL', 'shinR', 'thighL', 'thighR', 'pelvis'] as PartId[]).filter((p) => n.rag.has(p)); const m = this.head.translation(); return all.map((p) => ({ p, d: dist(n.rag.pos(p), m) })).sort((a, b) => a.d - b.d)[0]!.p; }
  private nextTarget(): Npc | undefined {
    const now = this.target ? this.sim.npc(this.target) : undefined; if (now?.conscious) { this.downAt = 0; return now; }
    // It doesn't stop the moment they go limp.
    if (now?.alive) { this.downAt ||= this.sim.time; if (this.sim.time - this.downAt < 4) return now; } this.downAt = 0;
    const p = this.pos, rest = this.sim.npcs.filter((n) => n.conscious && n.id !== this.by).sort((a, b) => dist(a.rag.pos('pelvis'), p) - dist(b.rag.pos('pelvis'), p)); this.target = rest[0]?.id ?? null; return rest[0];
  }
  private downAt = 0;

  update(dt: number) {
    this.stateT += dt; this.barkT -= dt; if (this.off && (this.offT += dt) > 16 && this.state !== 'held') { this.gone = true; return; } const sim = this.sim, p = this.pos;
    const hit = sim.world.castRay(new RAPIER.Ray(p, DOWN), 6, true, undefined, RAY_GROUND, undefined, undefined, (c) => sim.owners.get(c.handle)?.kind === 'static'); this.groundY = hit ? p.y - hit.timeOfImpact : 0; const low = p.y - this.groundY < 0.75;
    if (this.wantLatch) { const n = sim.npc(this.wantLatch.npc); if (n && !this.bite) this.latch(n, n.rag.has(this.wantLatch.part) && this.wantLatch.part !== 'head' ? this.wantLatch.part : this.pickPart(n)); this.wantLatch = null; }
    let go: V3 = { x: 0, y: 0, z: 0 }, want = this.yaw, pitch = 0;
    const toward = (to: V3, speed: number) => { const step = flat(sub(sim.way(p, to), p)); want = Math.atan2(step.x, step.z); go = avoidSteel(p, mul(norm(step), Math.min(speed, onStair(p.x, p.z) ? 2.6 : 9))); };
    switch (this.state) {
      case 'held': return;
      case 'thrown': if (this.stateT > 0.35 && len(this.torso.linvel()) < 1.2 && low) this.set('stun'), (this.downT = 0.4); return;
      case 'stun': if (this.stateT > this.downT && low) { this.set(this.off ? 'leave' : 'chase'); } return;
      case 'chase': {
        const n = this.nextTarget(); if (!n) { this.set('sit'); break; } const to = n.rag.pos('pelvis'), d = len(flat(sub(to, p))); toward(to, 4.6); this.bark(0.9, d);
        if (d < 1.75 && Math.abs(to.y - p.y) < 1.1 && Math.abs(wrapPi(want - this.yaw)) < 0.5 && low) { this.set('leap'); const at = n.rag.pos(this.pickPart(n)), v = add(mul(norm(flat(sub(at, p))), 4.4), { x: 0, y: clamp((at.y - p.y) * 3.2 + 1.3, 1, 3), z: 0 }); this.torso.setLinvel(v, true); this.head.setLinvel(v, true); }
        break;
      }
      case 'leap': {
        const n = this.target ? sim.npc(this.target) : undefined; if (n) { const part = this.pickPart(n); if (dist(this.mouth, n.rag.pos(part)) < 0.34) { this.latch(n, part); break; } const f = flat(sub(n.rag.pos('pelvis'), p)); want = Math.atan2(f.x, f.z); }
        if (this.stateT > 0.75) this.set('chase'); this.turn(want, 0, 0.2); return;
      }
      case 'latch': {
        const b = this.bite, n = b && sim.npc(b.npc); if (!b || !n || !n.rag.has(b.part) || dist(this.mouth, n.rag.pos(b.part)) > 0.9) { this.unlatch(); this.set('chase'); break; }
        // Shake, tug, shake.
        const f = flat(sub(n.rag.pos('pelvis'), p)); if (len(f) > 0.15) want = Math.atan2(f.x, f.z); want += Math.sin(this.stateT * 26) * 0.55; pitch = 0.15; go = mul(norm(f), -(n.upright ? 1.4 : 1.9)); this.yaw += wrapPi(want - this.yaw) * 0.5;
        n.rag.parts[b.part].body.applyImpulse(mul(rot(qy(this.yaw), { x: Math.cos(this.stateT * 26), y: 0, z: 0 }), 2.2), true);
        b.next -= dt; if (b.next <= 0) { b.next = 0.42; this.chew(n, b.part, n.conscious ? 4.5 : 8, 0.32); this.gore = Math.min(1, this.gore + 0.06); if (!this.bite) break; }
        if (this.stateT > b.until) {
          const s = b.part.slice(-1) as Side, seam: SeamId | null = b.part.startsWith('foreArm') ? `elbow${s}` : b.part.startsWith('shin') ? `knee${s}` : b.part.startsWith('thigh') && !n.conscious ? `hip${s}` : null;
          if (seam && sim.rng.next() < 0.5) { const part = b.part; this.unlatch(); if (sim.detach(n, seam, this.by, 'dog')) { const item = sim.loose.find((l) => l.owner === n.id && l.root === part); if (item) this.carry(item); } this.gore = 1; this.set('parade'); this.bearing = sim.rng.range(-0.8, 0.8); }
          else { this.unlatch(); this.set('back'); }
        }
        break;
      }
      case 'back': { const n = this.target ? sim.npc(this.target) : undefined; if (n) { const f = flat(sub(n.rag.pos('pelvis'), p)); want = Math.atan2(f.x, f.z); go = mul(norm(f), -1.8); } this.bark(0.5, 3); if (this.stateT > 0.8) this.set('chase'); break; }
      // A lap of honour with whatever came off.
      case 'parade': { const r = Math.atan2(p.x, p.z) + 0.7 + this.bearing * 0.2, R = 3.6; toward({ x: Math.sin(r) * R, y: p.y, z: Math.cos(r) * R }, 3.6); pitch = -0.25; if (this.stateT > 3.4 || !this.limb) { this.drop(); this.set('chase'); } break; }
      case 'sit': { const n = this.nextTarget(); if (n?.conscious) { this.set('chase'); break; } const f = flat(sub(sim.operatorAt, p)); want = Math.atan2(f.x, f.z); pitch = -0.35; break; }
      case 'leave': if (dist(flat(p), flat(DOG_DOOR)) < 0.7 || this.stateT > 14) { this.gone = true; return; } toward(DOG_DOOR, 4); break;
    }
    if (this.state !== 'latch') go = avoidSteel(p, go);
    this.turn(want, pitch, this.state === 'latch' ? 0.4 : 0.22);
    // Bounded pushes toward the wanted speed and ride height, so hits, walls and heavy victims still win.
    const v = this.torso.linvel(), M = 38; this.speed = len(flat(v)); if (!low) return; const F = this.state === 'latch' ? 9 : 14;
    const dv = sub(go, flat(v)), L = len(dv), k = Math.min(1, (F * dt * 5) / Math.max(L, 1e-3)); this.torso.applyImpulse(add(mul(dv, M * k * 0.5), { x: 0, y: M * clamp((HEIGHT - (this.state === 'sit' ? 0.08 : 0) - (p.y - this.groundY)) * 9 - v.y, -1, 1.2) * 0.45 + M * 9.81 * dt * 0.8, z: 0 }), true);
  }
  private bark(vol: number, d: number) { if (this.barkT > 0 || this.bite) return; this.barkT = this.sim.rng.range(0.35, 1.1); this.sim.fx.push({ kind: 'bark', at: this.mouth, dir: DOWN, power: vol * (d < 2 ? 1 : 0.8) }); }
  private turn(want: number, pitch: number, k: number) {
    this.yaw += clamp(wrapPi(want - this.yaw), -0.2, 0.2); const e = qmul(qmul(qy(this.yaw), qx(pitch)), qinv(this.torso.rotation())), s = e.w < 0 ? -1 : 1, w = this.torso.angvel(), a = { x: e.x * s * 24, y: e.y * s * 24, z: e.z * s * 24 };
    this.torso.setAngvel({ x: w.x + (a.x - w.x) * k, y: w.y + (a.y - w.y) * k, z: w.z + (a.z - w.z) * k }, true);
  }
  private carry(item: Loose) { this.drop(); if (item.heldBy) return; item.heldBy = 'dog'; this.limb = { joint: this.sim.spring(this.head, MOUTH, item.body, { x: 0, y: 0, z: 0 }, 3000, 90, 260), item }; }
  dispose() { this.unlatch(); this.drop(); for (const c of this.colliders) this.sim.owners.delete(c.handle); this.sim.world.removeRigidBody(this.head); this.sim.world.removeRigidBody(this.torso); }
}
