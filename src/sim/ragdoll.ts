// Physical layer of a fighter: bodies, joints, motors, attachment graph and the seam detach transition.
import RAPIER from '@dimforge/rapier3d-compat';
import type { ImpulseJoint, RigidBody, World, Collider } from '@dimforge/rapier3d-compat';
import { type Q4, type V3, add, clamp, dist, qinv, qmul, qslerp, qy, rot, sub, Q_ID } from './math.ts';
import { type JointId, type JointSpec, type PartId, PART_IDS, type RigSpec, SEAM_CHILD, SEAM_IDS, type SeamId } from './rig.ts';

// Collision groups: membership in the high 16 bits, filter in the low 16.
export const G_STATIC = 1, G_PROP = 2, G_DEBRIS = 4;
export const MAX_SLOTS = 6;
const coreBit = (slot: number) => 1 << (3 + slot * 2);
const limbBit = (slot: number) => 1 << (4 + slot * 2);
const groups = (member: number, filter: number) => (((member & 0xffff) << 16) | (filter & 0xffff)) >>> 0;
/** The one bit fighters, props and debris leave free. */
export const DOG_GROUPS = groups(1 << 15, 0xffff);
export const PROP_GROUPS = groups(G_PROP, 0xffff);
export const STATIC_GROUPS = groups(G_STATIC, 0xffff);
export const RAY_GROUND = groups(0xffff, G_STATIC | G_PROP);

// Rapier 0.21 reports spherical and free joints as Generic from JS, so `createImpulseJoint` hands back the base class.
// The per-axis motor methods live on SphericalImpulseJoint and are safe on any joint with that raw set.
const S = RAPIER.SphericalImpulseJoint.prototype;
const AX = [3, 4, 5] as const;
type RawJoint = { rawSet: { jointSetLimits(h: number, axis: number, min: number, max: number): void } };
/** Hard per-axis limits on a ball joint. The typed API only exposes them for hinges; tests/rapier-contract pins this. */
export function setBallLimits(j: ImpulseJoint, limits: [number, number][]) {
  const raw = (j as unknown as RawJoint).rawSet;
  limits.forEach(([a, b], i) => raw.jointSetLimits(j.handle, AX[i]!, a, b));
}
export function motor(j: ImpulseJoint, axis: number, pos: number, vel: number, k: number, c: number, max: number) {
  // A motor with zero stiffness and zero damping acts as a hard lock in Rapier, so damping never reaches zero.
  S.configureMotor.call(j as never, axis, pos, vel, k, Math.max(c, 1e-3));
  S.setMotorMaxForce.call(j as never, axis, max);
}

export interface Part {
  id: PartId; body: RigidBody; mass: number; attached: boolean;
  prev: { p: V3; q: Q4 }; vel: V3; ang: V3; colliders: Collider[];
}
export interface Joint { spec: JointSpec; joint: ImpulseJoint; a1: V3; a2: V3; target: Q4; hinge: number; gain: number;
  /** Targets are eased so a change of pose never asks a motor for an instant jump. */
  eased: Q4; easedHinge: number }

export interface DetachResult { seam: SeamId; root: PartId; parts: PartId[]; anchor: V3 }

export class Ragdoll {
  parts = {} as Record<PartId, Part>;
  joints = new Map<JointId, Joint>();
  /** Kinematic frame at the desired heading. Bounded motors from here are the balance assist. */
  ref: RigidBody;
  hold: { pelvis: ImpulseJoint; chest: ImpulseJoint };
  world: World; rig: RigSpec; slot: number;
  /** Parts whose collisions with their former owner are muted until they clear the cut. */
  private clearing: { parts: PartId[]; from: number }[] = [];
  private ticks = 0;

  constructor(world: World, rig: RigSpec, slot: number, at: V3, yaw: number, tag: (c: Collider, part: PartId) => void) {
    this.world = world; this.rig = rig; this.slot = slot;
    const q = qy(yaw);
    for (const id of PART_IDS) {
      const spec = rig.parts[id];
      const p = add(at, rot(q, spec.center));
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setRotation(q)
        .setLinearDamping(0.05).setAngularDamping(0.4).setCanSleep(true).setCcdEnabled(id === 'head' || id === 'chest' || id === 'pelvis'));
      const colliders = spec.colliders.map((c, i) => {
        const d = c.shape === 'capsule' ? RAPIER.ColliderDesc.capsule(c.hh!, c.r!) : c.shape === 'ball' ? RAPIER.ColliderDesc.ball(c.r!) : RAPIER.ColliderDesc.roundCuboid(c.half!.x - 0.03, c.half!.y - 0.03, c.half!.z - 0.03, 0.03);
        d.setTranslation(c.offset.x, c.offset.y, c.offset.z).setMass(spec.mass * (spec.colliders.length === 1 ? 1 : i === 0 ? 0.8 : 0.2 / (spec.colliders.length - 1)))
          .setFriction(id.startsWith('shin') ? 1.1 : 0.7).setRestitution(0.05)
          .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(120)
          .setCollisionGroups(this.attachedGroups(id));
        const col = world.createCollider(d, body);
        tag(col, id);
        return col;
      });
      this.parts[id] = { id, body, mass: spec.mass, attached: true, prev: { p, q }, vel: { x: 0, y: 0, z: 0 }, ang: { x: 0, y: 0, z: 0 }, colliders };
    }
    for (const spec of rig.joints) {
      const a1 = sub(spec.anchor, rig.parts[spec.parent].center), a2 = sub(spec.anchor, rig.parts[spec.child].center);
      const data = spec.kind === 'ball' ? RAPIER.JointData.spherical(a1, a2) : RAPIER.JointData.revolute(a1, a2, { x: 1, y: 0, z: 0 });
      const joint = world.createImpulseJoint(data, this.parts[spec.parent].body, this.parts[spec.child].body, true);
      joint.setContactsEnabled(false);
      if (spec.kind === 'ball') for (const a of AX) S.configureMotorModel.call(joint as never, a, RAPIER.MotorModel.ForceBased);
      else (joint as unknown as { configureMotorModel(m: number): void }).configureMotorModel(RAPIER.MotorModel.ForceBased);
      if (spec.kind === 'ball') setBallLimits(joint, spec.limits);
      else (joint as unknown as { setLimits(a: number, b: number): void }).setLimits(spec.limits[0]![0], spec.limits[0]![1]);
      this.joints.set(spec.id, { spec, joint, a1, a2, target: Q_ID, hinge: 0, gain: 1, eased: Q_ID, easedHinge: 0 });
    }
    this.ref = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(at.x, 0, at.z).setRotation(q));
    const free = () => RAPIER.JointData.generic({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, 0 as never);
    this.hold = { pelvis: world.createImpulseJoint(free(), this.ref, this.parts.pelvis.body, true), chest: world.createImpulseJoint(free(), this.ref, this.parts.chest.body, true) };
    for (const j of [this.hold.pelvis, this.hold.chest]) for (let a = 0; a < 6; a++) {
      S.configureMotorModel.call(j as never, a, RAPIER.MotorModel.ForceBased);
      motor(j, a, 0, 0, 0, 0.001, 0);
    }
  }

  private isCore(id: PartId) { return this.rig.parts[id].core; }
  private attachedGroups(id: PartId) {
    const own = coreBit(this.slot) | limbBit(this.slot);
    const outer = id.startsWith('foreArm') || id.startsWith('shin');
    const member = this.isCore(id) ? coreBit(this.slot) : limbBit(this.slot);
    // Forearms and shins still touch their own trunk so limp poses don't sink through the body.
    const filter = (0xffff & ~own) | (outer ? coreBit(this.slot) : this.isCore(id) ? limbBit(this.slot) : 0);
    const upper = id.startsWith('upperArm') || id.startsWith('thigh');
    // Upper segments overlap the trunk by design, so they opt out of both own bits.
    return groups(member, upper ? 0xffff & ~own : filter);
  }

  has(id: PartId) { return this.parts[id].attached; }
  pos(id: PartId): V3 { return this.parts[id].body.translation(); }
  quat(id: PartId): Q4 { return this.parts[id].body.rotation(); }
  /** World position of a point given in a part's local frame. */
  point(id: PartId, local: V3): V3 { return add(this.pos(id), rot(this.quat(id), local)); }
  /** Rotation of a part relative to another, in the parent frame. */
  rel(parent: PartId, child: PartId): Q4 { return qmul(qinv(this.quat(parent)), this.quat(child)); }
  get mass() { let m = 0; for (const id of PART_IDS) if (this.parts[id].attached) m += this.parts[id].mass; return m; }
  com(): V3 {
    let m = 0; const c = { x: 0, y: 0, z: 0 };
    for (const id of PART_IDS) { const p = this.parts[id]; if (!p.attached) continue; const t = p.body.translation(); c.x += t.x * p.mass; c.y += t.y * p.mass; c.z += t.z * p.mass; m += p.mass; }
    return { x: c.x / m, y: c.y / m, z: c.z / m };
  }

  /** Record transforms and velocities before the step for interpolation and impact speed. */
  capture() {
    for (const id of PART_IDS) {
      const p = this.parts[id];
      p.prev = { p: p.body.translation(), q: p.body.rotation() };
      p.vel = p.body.linvel(); p.ang = p.body.angvel();
    }
  }

  /** Drive every live joint toward its target. tone 0 leaves only light joint friction. */
  drive(tone: number, omega: number) {
    for (const [, j] of this.joints) {
      if (!this.parts[j.spec.parent].attached) continue; // a severed limb keeps its joint but never its muscles
      const gain = j.gain, w = Math.min(34, omega * gain), I = j.spec.inertia, k = tone > 0.01 ? I * w * w * tone : 0, c = tone > 0.01 ? 2 * 0.9 * I * w * Math.sqrt(tone) : 0.6;
      const max = tone > 0.01 ? j.spec.torque * tone * Math.max(1, gain) : 2.5;
      if (j.spec.kind === 'hinge') {
        const h = j.joint as unknown as { configureMotor(p: number, v: number, k: number, c: number): void; setMotorMaxForce(f: number): void };
        const [lo, hi] = j.spec.limits[0]!;
        j.easedHinge += (j.hinge - j.easedHinge) * 0.4;
        h.configureMotor(clamp(j.easedHinge, lo + 0.03, hi - 0.03), 0, k, c); h.setMotorMaxForce(max);
      } else {
        // Rapier compares sin(half angle) per axis, so this conversion reaches the exact quaternion.
        j.eased = qslerp(j.eased, j.target, 0.4);
        const t = j.eased, s = t.w < 0 ? -1 : 1, v = [t.x * s, t.y * s, t.z * s];
        for (let i = 0; i < 3; i++) {
          const [lo, hi] = j.spec.limits[i]!;
          motor(j.joint, AX[i]!, clamp(2 * Math.asin(clamp(v[i]!, -1, 1)), lo + 0.02, hi - 0.02), 0, k, c, max);
        }
      }
    }
  }

  /** Disconnect one authored seam. Idempotent: a seam that is already open, or already part of a detached piece, returns null. */
  detach(seam: SeamId): DetachResult | null {
    const j = this.joints.get(seam);
    const root = SEAM_CHILD[seam];
    if (!j || !this.parts[root].attached) return null;
    const anchor = this.point(j.spec.parent, j.a1);
    const parts: PartId[] = [root];
    for (const s of SEAM_IDS) { const o = this.joints.get(s); if (s !== seam && o && o.spec.parent === root) parts.push(o.spec.child); }
    // Removing the joint leaves each body's pose and velocity untouched.
    this.world.removeImpulseJoint(j.joint, true);
    this.joints.delete(seam);
    for (const id of parts) {
      const p = this.parts[id];
      p.attached = false;
      for (const c of p.colliders) c.setCollisionGroups(groups(G_DEBRIS, 0xffff & ~(coreBit(this.slot) | limbBit(this.slot))));
      p.body.wakeUp();
    }
    // A detached subtree keeps its own inner joint, now limp.
    for (const id of parts) for (const [, o] of this.joints) if (o.spec.parent === id) {
      const h = o.joint as unknown as { configureMotor(p: number, v: number, k: number, c: number): void; setMotorMaxForce(f: number): void };
      h.configureMotor(o.hinge, 0, 0, 0.6); h.setMotorMaxForce(1.5);
    }
    this.parts[j.spec.parent].body.wakeUp();
    this.clearing.push({ parts, from: this.ticks + 6 });
    return { seam, root, parts, anchor };
  }

  /** Restore collisions between a cut piece and its former owner once their real shapes no longer overlap. */
  /** Pieces ignore their old owner until they have slid clear. One that settles against the body gets nudged off it. */
  updateClearing() {
    this.ticks++;
    if (!this.clearing.length) return;
    this.clearing = this.clearing.filter((c) => {
      if (this.ticks < c.from || this.ticks % 4) return true;
      for (const id of c.parts) for (const mine of this.parts[id].colliders) for (const o of PART_IDS) {
        if (!this.parts[o].attached) continue;
        for (const other of this.parts[o].colliders) { const hit = mine.contactCollider(other, 0); if (hit && hit.distance < -0.01) { if (this.ticks > c.from + 90) { const b = this.parts[id].body, p = b.translation(), q = this.parts[o].body.translation(), d = { x: p.x - q.x, y: 0, z: p.z - q.z }, k = (b.mass() * 0.35) / Math.max(0.05, Math.hypot(d.x, d.z)); b.applyImpulse({ x: d.x * k, y: b.mass() * 0.3, z: d.z * k }, true); } return true; } }
      }
      for (const id of c.parts) for (const col of this.parts[id].colliders) col.setCollisionGroups(groups(G_DEBRIS, 0xffff));
      return false;
    });
  }
  get muted() { return this.clearing.flatMap((c) => c.parts); }

  /** Largest gap between the two anchors of any live joint, in metres. */
  drift(): number {
    let d = 0;
    for (const [, j] of this.joints) d = Math.max(d, dist(this.point(j.spec.parent, j.a1), this.point(j.spec.child, j.a2)));
    return d;
  }
  /** Worst excess beyond an authored limit over all live joints, in radians. */
  limitExcess(): { hinge: number; ball: number } {
    const out = { hinge: 0, ball: 0 };
    for (const [, j] of this.joints) {
      const r = this.rel(j.spec.parent, j.spec.child), s = r.w < 0 ? -1 : 1;
      if (j.spec.kind === 'hinge') { const a = 2 * Math.atan2(r.x * s, r.w * s), [lo, hi] = j.spec.limits[0]!; out.hinge = Math.max(out.hinge, lo - a, a - hi); }
      else [r.x, r.y, r.z].forEach((v, i) => { const a = 2 * Math.asin(clamp(v * s, -1, 1)), [lo, hi] = j.spec.limits[i]!; out.ball = Math.max(out.ball, lo - a, a - hi); });
    }
    return out;
  }
  seamLive(s: SeamId) { return this.joints.has(s) && this.parts[SEAM_CHILD[s]].attached; }
  dispose() {
    for (const id of PART_IDS) this.world.removeRigidBody(this.parts[id].body);
    this.world.removeRigidBody(this.ref);
    this.joints.clear();
  }
}
