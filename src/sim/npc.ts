// One fighter: decisions, balance, poses and injury handling on top of the physical ragdoll.
import RAPIER from '@dimforge/rapier3d-compat';
import type { FighterProfile } from '../content/schema.ts';
import type { ActorId, Influence, Source } from './events.ts';
import { OPERATOR, WORLD } from './events.ts';
import { add, clamp, dist, flat, len, lerp, mul, norm, qFromTo, qinv, qmirror, qmul, qx, qy, qz, Q_ID, type Q4, rot, smooth, sub, type V3, wrapPi } from './math.ts';
import { type Move, MOVES } from './moves.ts';
import { motor, Ragdoll, RAY_GROUND } from './ragdoll.ts';
import { buildRig, isArmSeam, type JointId, type PartId, type SeamId, type Side } from './rig.ts';
import type { Loose, Sim } from './sim.ts';

export type NpcState = 'idle' | 'approach' | 'windup' | 'strike' | 'recover' | 'stagger' | 'down' | 'getup' | 'crawl' | 'held' | 'ko' | 'dead' | 'celebrate' | 'fetch' | 'throwing';
const UPRIGHT = new Set<NpcState>(['idle', 'approach', 'windup', 'strike', 'recover', 'stagger', 'celebrate', 'fetch', 'throwing']);
const DOWN_AXIS: V3 = { x: 0, y: -1, z: 0 };
const SIDES: Side[] = ['L', 'R'];
const G = 9.81;

interface Foot { plant: V3; from: V3; to: V3; t: number; swinging: boolean }

export class Npc {
  id: ActorId; name: string; profile: FighterProfile; rag: Ragdoll;
  state: NpcState = 'idle'; stateT = 0;
  stamina = 100; vitality = 100; balance = 1;
  rival: ActorId | null = null;
  influence: Influence | null = null;
  yaw: number; wantYaw: number;
  wantVel: V3 = { x: 0, y: 0, z: 0 };
  groundY = 0; supportY = 0; airT = 0; support = 1;
  move: Move | null = null; moveSide: Side = 'R'; moveHit = false; feinting = false;
  cooldown = 1; hitT = 99; bob = 0; tone = 1;
  grip: { joint: import('@dimforge/rapier3d-compat').ImpulseJoint; side: Side; item: Loose } | null = null;
  fetching: Loose | null = null;
  /** Anger toward the current rival, 0..1, written by the director so mood changes how they fight. */
  fury = 0;
  speaking = false; armsUp = 0;
  /** Set on limb loss and cleared by the first successful injured recovery. */
  pendingInjury: { seq: number; by: ActorId; t: number; kind: 'arm' | 'leg'; from: V3 | null } | null = null;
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
    p.body.applyImpulse(mul(impulse, 0.55), true);
    this.rag.parts[part === 'pelvis' ? 'chest' : 'pelvis'].body.applyImpulse(mul(impulse, 0.45), true);
    if (!this.alive) return;
    this.influence = { by, source, t: this.sim.time };
    this.hitT = 0;
    const head = part === 'head' ? 1.35 : 1;
    if (this.state === 'ko') { this.vitality -= damage * 0.8 * head; if (this.vitality <= 0) this.sim.kill(this, by, source); return; }
    this.stamina -= damage * head;
    this.vitality = Math.max(1, this.vitality - damage * 0.25);
    this.balance -= balance / this.style.poise;
    if (this.stamina <= 0) { this.sim.knockOut(this, by, source); return; }
    if (!this.upright) return;
    if (this.balance <= 0) this.fall(by, source);
    else if (balance > 0.22 && this.state !== 'stagger') { this.dropGrip(); this.set('stagger'); }
  }

  fall(by?: ActorId, source: Source = 'none') {
    if (!this.conscious || this.state === 'down') return;
    this.dropGrip(); this.move = null;
    const wasUp = this.upright;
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

  limbLost(seam: SeamId, by: ActorId, seq: number) {
    const kind = isArmSeam(seam) ? 'arm' : 'leg';
    if (this.grip && !this.armOk(this.grip.side)) this.dropGrip();
    // Whatever was being thrown is over, and a hit from before the cut must not count as recovering from it.
    this.moveHit = false;
    if (this.move) { this.move = null; if (this.state === 'windup' || this.state === 'strike') this.set('recover'); }
    if (!this.conscious) return;
    this.hitT = 0; this.stamina = Math.max(12, this.stamina - 18);
    this.influence = { by, source: 'saw', t: this.sim.time };
    this.pendingInjury = { seq, by, t: this.sim.time, kind, from: null };
    if (kind === 'leg') { if (this.upright) this.fall(by, 'saw'); }
    else if (this.upright) { this.balance = Math.min(this.balance, 0.45); this.set('stagger'); }
  }

  /** Forget the current opponent and anything being done to them. */
  standDown() {
    this.rival = null; this.dropGrip(); this.move = null; this.moveHit = false; this.feinting = false;
    if (this.upright && this.state !== 'stagger' && this.state !== 'celebrate') this.set('idle');
  }

  // ---- grip -------------------------------------------------------------------------------------------------------

  dropGrip() {
    this.fetching = null;
    if (!this.grip) return;
    if (this.grip.joint.isValid()) this.sim.world.removeImpulseJoint(this.grip.joint, true);
    this.grip.item.heldBy = null; this.grip = null;
  }
  private takeGrip(item: Loose, side: Side) {
    const hand = this.handLocal();
    const body = this.rag.parts[`foreArm${side}`].body;
    const world = this.rag.point(`foreArm${side}`, hand);
    const at = item.body.translation(), away = norm(sub(world, at));
    const local = rot(qinv(item.body.rotation()), mul(away, item.radius * 0.8));
    const joint = this.sim.world.createImpulseJoint(RAPIER.JointData.spherical(hand, local), body, item.body, true);
    joint.setContactsEnabled(false);
    this.grip = { joint, side, item }; item.heldBy = this.id;
    item.influence = { by: this.id, source: item.kind, t: this.sim.time };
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

    switch (this.state) {
      case 'ko': this.relax(0); if (this.stateT > 9) { this.stamina = 42; this.set('down'); this.downTime = 0.2; } return;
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
  private touching(id: PartId, tip: V3, r = 0.13) { return this.rag.has(id) && this.rag.point(id, tip).y - this.groundY < r; }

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

  private think(dt: number) {
    const rng = this.sim.rng, st = this.style;
    const rival = this.rival ? this.sim.npc(this.rival) : undefined;
    const me = this.rag.pos('pelvis');
    if (this.state === 'stagger') {
      // Run with the shove until the feet catch up.
      const v = flat(this.rag.parts.pelvis.vel);
      this.wantVel = mul(v, 0.82);
      if (this.stateT > 0.45 && len(v) < 0.7 && this.balance > 0.25) this.set(rival ? 'approach' : 'idle');
      return;
    }
    if (this.state === 'celebrate') { if (this.stateT > 2.6) this.set('idle'); return; }
    if (!rival) {
      if (this.state !== 'idle') { this.move = null; this.dropGrip(); this.set('idle'); }
      const look = this.sim.lookTarget(this);
      if (look) this.face(look);
      // Hold a spot. Without this the lean of the idle pose walks them slowly backwards.
      if (!this.home || this.stateT < 0.5 || dist(flat(this.home), flat(me)) > 0.45) this.home = { ...me };
      const back = flat(sub(this.home, me)); this.wantVel = mul(back, Math.min(2.5, 0.5 / Math.max(len(back), 0.01)));
      return;
    }
    const to = flat(sub(rival.rag.pos('pelvis'), me)), d = len(to), dir = norm(to);
    this.wantYaw = Math.atan2(dir.x, dir.z);
    switch (this.state) {
      case 'idle': this.set('approach'); break;
      case 'approach': {
        const down = !rival.upright;
        const range = down ? Math.max(1.25, st.preferredRange) : st.preferredRange;
        const gap = d - range;
        const speed = st.speed * (1 + this.fury * 0.35);
        let v = mul(dir, clamp(gap * 2.2, -0.8, 1) * speed);
        if (Math.abs(gap) < 0.6) {
          if (rng.next() < dt * 0.6) this.strafeDir *= -1;
          v = add(v, mul({ x: dir.z, y: 0, z: -dir.x }, st.strafe * this.strafeDir * speed));
        }
        this.wantVel = v;
        if (this.cooldown > 0 || !rival.conscious) break;
        if (down && rng.next() > 0.35 + this.fury * 0.5) { this.cooldown = 0.5; break; }
        if (d > 1.6 && this.arms > 0 && rng.next() < st.throwChance) {
          const item = this.sim.nearestThrowable(me, 2.6, this);
          if (item) { this.fetching = item; this.set('fetch'); break; }
          this.cooldown = 0.6;
        }
        if (d < 1.55) this.beginMove(this.chooseMove(d, down));
        break;
      }
      case 'windup':
        this.wantVel = mul(dir, d > (this.move?.range ?? 1) * 0.95 ? st.speed * 0.6 : 0);
        if (this.stateT > this.move!.windup * (1 - this.fury * 0.25)) {
          if (this.feinting) { this.feinting = false; this.cooldown = 0.12; this.set('approach'); } else { this.moveHit = false; this.set('strike'); }
        }
        break;
      case 'strike': {
        const m = this.move!;
        this.wantVel = mul(dir, d > 0.55 ? m.lunge : 0.2);
        if (!this.moveHit) this.sim.resolveStrike(this, m);
        if (this.stateT > m.active) {
          if (!this.moveHit) { this.sim.emit('ATTACK_WHIFF', this.id, this.id, this.strikeSource(m), { target: rival.id }); if (m.damage > 10) this.balance -= 0.45 / st.poise; }
          this.set('recover');
        }
        break;
      }
      case 'recover':
        this.wantVel = mul(dir, -st.speed * 0.25);
        if (this.stateT > (this.move?.recover ?? 0.3)) { this.move = null; this.cooldown = rng.range(st.cadence[0], st.cadence[1]) * (1 - this.fury * 0.5); this.set('approach'); if (this.balance < 0) this.fall(this.id); }
        break;
      case 'fetch': {
        const item = this.fetching;
        if (!item || item.heldBy || this.sim.grab?.item === item || this.arms === 0 || this.stateT > 3.5 || !this.sim.loose.includes(item)) { this.fetching = null; this.cooldown = 0.4; this.set('approach'); break; }
        const gap = flat(sub(item.body.translation(), me));
        this.wantYaw = Math.atan2(gap.x, gap.z);
        this.wantVel = mul(norm(gap), len(gap) > 0.45 ? st.speed : 0);
        if (len(gap) < 0.62) { this.fetching = null; this.takeGrip(item, this.armOk('R') ? 'R' : 'L'); this.set('throwing'); }
        break;
      }
      case 'throwing':
        if (!this.grip) { this.set('approach'); break; }
        if (this.stateT > 0.95) { const item = this.grip.item; this.dropGrip(); this.sim.launch(item, rival, this.id); this.cooldown = 0.9; this.set('recover'); }
        break;
      default: break;
    }
  }

  chooseMove(d: number, targetDown: boolean): Move {
    const pool: [Move, number][] = [];
    for (const [id, w] of Object.entries(this.style.moves)) {
      const m = MOVES[id]!;
      if (!this.moveAvailable(m)) continue;
      let k = w * (d < m.range + 0.35 ? 1 : 0.25) * (m.damage > 9 ? 1 + this.fury : 1);
      if (targetDown) k *= m.use === 'leg' ? 2.5 : 0.15;
      pool.push([m, k]);
    }
    if (this.arms === 0) pool.push([MOVES.headbutt!, 1.5]);
    const total = pool.reduce((a, [, w]) => a + w, 0);
    let r = this.sim.rng.next() * total;
    for (const [m, w] of pool) if ((r -= w) <= 0) return m;
    return MOVES.headbutt!;
  }
  beginMove(m: Move) {
    this.move = m; this.moveHit = false;
    const other: Side = this.moveSide === 'L' ? 'R' : 'L';
    this.moveSide = m.use === 'arm' ? (this.armOk(other) ? other : this.moveSide) : other;
    if (m.use === 'arm' && !this.armOk(this.moveSide)) this.moveSide = this.armOk('L') ? 'L' : 'R';
    this.feinting = m.use === 'arm' && this.sim.rng.next() < this.style.feint;
    this.set('windup');
  }
  strikeSource(m: Move): Source { return m.use === 'arm' ? 'fist' : m.use === 'leg' ? 'foot' : m.use === 'head' ? 'head' : 'body'; }
  /** The business end of the current strike. */
  strikeTip(m: Move): { at: V3; v: V3; reach: number } {
    const id: PartId = m.use === 'arm' ? `foreArm${this.moveSide}` : m.use === 'leg' ? `shin${this.moveSide}` : m.use === 'head' ? 'head' : 'chest';
    const k = this.rag.rig.scale;
    const local: V3 = m.use === 'arm' ? this.handLocal() : m.use === 'leg' ? { x: 0, y: -0.2 * k, z: 0.06 } : m.use === 'head' ? { x: 0, y: 0.03, z: 0.1 } : { x: 0, y: 0.1, z: 0.12 };
    return { at: this.rag.point(id, local), v: this.rag.parts[id].vel, reach: m.use === 'body' ? 0.16 : m.use === 'leg' ? 0.12 : 0.1 };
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
    const a = (j: typeof pelvis, x: number, y: number, z: number, k: number, max: number) => { motor(j, 3, x, 0, k, k * 0.14, max); motor(j, 4, y, 0, k, k * 0.14, max * 0.6); motor(j, 5, z, 0, k, k * 0.14, max); };
    a(pelvis, pitch + lean * 0.35, 0, roll * 0.5, 520, 260 * upright);
    a(chest, pitch + lean, chestTwist, roll, 420, 230 * upright);
  }

  private footIdeal(s: Side, lead: number): V3 {
    const w = 0.1 * this.rag.rig.scale * (1 + this.style.stanceWidth) * (s === 'L' ? 1 : -1);
    const stagger = (s === 'L' ? 1 : -1) * 0.09 * this.style.stanceWidth;
    const p = this.rag.pos('pelvis'), v = this.rag.parts.pelvis.vel;
    const o = rot(qy(this.yaw), { x: w, y: 0, z: stagger });
    return { x: p.x + o.x + v.x * lead, y: this.groundY, z: p.z + o.z + v.z * lead };
  }

  private legs_(dt: number) {
    const st = this.style, k = this.rag.rig.scale, rate = st.stepRate * (this.state === 'stagger' ? 1.35 : 1);
    const speed = len(flat(this.rag.parts.pelvis.vel));
    const err = (s: Side) => len(flat(sub(this.feet[s].plant, this.footIdeal(s, 0.1))));
    if (!this.feet.L.swinging && !this.feet.R.swinging) {
      const s: Side = err('L') > err('R') ? 'L' : 'R';
      if (err(s) > 0.11 + 0.05 * Math.min(1, speed)) { const f = this.feet[s]; f.swinging = true; f.t = 0; f.from = { ...f.plant }; }
    }
    for (const s of SIDES) {
      const f = this.feet[s];
      if (f.swinging) {
        f.t += dt * rate * (1 + speed * 0.35);
        f.to = this.footIdeal(s, 0.2);
        const t = smooth(f.t);
        f.plant = { x: lerp(f.from.x, f.to.x, t), y: this.groundY + Math.sin(Math.min(1, f.t) * Math.PI) * st.stepLift, z: lerp(f.from.z, f.to.z, t) };
        if (f.t >= 1) { f.swinging = false; f.plant.y = this.groundY; }
      } else { f.plant.y = this.groundY; if (err(s) > 0.6) f.plant = this.footIdeal(s, 0); }
      this.legTo(s, { x: f.plant.x, y: f.plant.y + 0.075 * k, z: f.plant.z });
    }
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
    const fight = this.rival && this.state !== 'idle';
    let crouch = st.crouch * (fight ? 1 : 0.4) + this.bob, lean = st.lean * (fight ? 1 : 0.3), twist = 0, roll = 0;
    // Guard, adjusted when an arm is gone: the remaining arm covers the middle.
    const armsN = this.arms;
    for (const s of SIDES) {
      const [gx, gy, gz] = st.guard;
      const cover = armsN === 1 && fight ? qmul(qy(-0.45), qx(-0.25)) : Q_ID;
      const idle = qmul(qz(0.12 + st.swagger * 0.1), qx(Math.sin(T * 1.3 + (s === 'L' ? 0 : 2)) * 0.05 * (1 + st.swagger)));
      const guard = qmul(cover, qmul(qy(gy), qmul(qz(gz), qx(gx + this.bob * 1.5))));
      if (fight) this.arm(s, guard, st.guardElbow, 1); else this.arm(s, idle, 0.25 + st.swagger * 0.3, 0.8);
    }
    this.set_('waist', Q_ID, 1); this.set_('neck', Q_ID, 1);
    let kick: { at: V3 } | null = null;
    const rival = this.rival ? this.sim.npc(this.rival) : undefined;
    if (m && rival && (this.state === 'windup' || this.state === 'strike' || this.state === 'recover')) {
      const aim = rival.rag.pos(m.aim === 'head' ? 'head' : m.aim === 'chest' ? 'chest' : rival.rag.has('shinL') ? 'shinL' : 'pelvis');
      const s = this.moveSide, sg = s === 'L' ? 1 : -1;
      const wind = this.state === 'windup' ? smooth(this.stateT / m.windup) : 0;
      if (this.state !== 'recover') {
        if (m.use === 'arm') {
          if (wind) { twist = 0.55 * sg * wind * (m.id === 'haymaker' ? 1.4 : 1); this.arm(s, qmul(qz(m.id === 'haymaker' ? 1.2 : 0.35), qx(0.55)), 2.1, 1.4); }
          else { twist = -0.55 * sg; lean += 0.14; this.reach(s, aim, 0.12, m.gain); }
        } else if (m.use === 'body') { lean += wind ? -0.12 * wind : 0.42; twist = 0.6 * sg; crouch += 0.07; for (const a of SIDES) this.arm(a, qmul(qy(-0.5), qx(-0.7)), 1.9, 1.3); }
        else if (m.use === 'head') lean += wind ? -0.35 * wind : 0.55;
        else { lean -= 0.18; kick = { at: wind ? add(this.rag.pos('pelvis'), rot(qy(this.yaw), { x: 0.1 * sg, y: -0.35, z: 0.32 })) : m.id === 'sweep' ? { ...aim, y: this.groundY + 0.25 } : aim }; }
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
    if (this.state === 'celebrate') {
      const w = Math.sin(this.stateT * 9) * 0.25;
      if (st.swagger > 0.6) for (const s of SIDES) this.arm(s, qmul(qz(2.1 + w), qx(-0.2)), 0.5, 1.2);
      else if (st.swagger > 0.25) for (const s of SIDES) this.arm(s, qmul(qy(-0.3), qx(-0.5)), 1.9, 1);
      else this.arm(this.armOk('R') ? 'R' : 'L', qx(-1.5 + w), 0.4, 1.2);
    }
    if (this.speaking && !fight && this.state === 'idle') this.arm(this.armOk('R') ? 'R' : 'L', qmul(qz(0.25), qx(-0.9 + Math.sin(T * 7) * 0.25)), 1.2 + Math.sin(T * 5) * 0.3, 1.1);

    // Head tracks whoever matters.
    const look = rival ? rival.rag.pos('head') : this.sim.lookTarget(this);
    if (look) {
      const d = norm(rot(qinv(this.rag.quat('chest')), sub(look, this.rag.pos('head'))));
      this.set_('neck', qmul(qy(clamp(Math.atan2(d.x, d.z), -0.8, 0.8)), qx(clamp(-Math.asin(clamp(d.y, -1, 1)), -0.45, 0.45))), 1);
    }
    this.legs_(dt);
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
    // Curl to protect the head on the way down, then go loose, then decide how to move again.
    const early = this.stateT < 0.35;
    this.tone = early ? 0.35 : 0.14; this.assist(0, 0, 0, 0, 0);
    for (const s of SIDES) { this.arm(s, qmul(qz(0.5), qx(-1.0)), 1.3); this.set_(`hip${s}`, qx(-0.5)); const kn = this.rag.joints.get(`knee${s}`); if (kn) kn.hinge = 0.7; }
    this.set_('waist', qx(0.25)); this.set_('neck', qx(0.3));
    this.rag.drive(this.tone, 12);
    if (this.stateT < this.downTime || this.support === 0) return;
    if (len(this.rag.parts.pelvis.vel) > 0.9 && this.stateT < this.downTime + 2) return;
    this.yaw = this.lyingYaw();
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
    const T = 1.5 * this.style.getup, t = this.stateT / T, stand = this.rag.rig.standHeight;
    const h = this.rag.pos('pelvis').y - this.groundY;
    if (this.support === 0 && this.airT > 0.3) { this.set('down'); this.downTime = 0.6; return; }
    const rise = smooth((t - 0.25) / 0.7), torso = smooth(t / 0.6);
    this.tone = lerp(0.5, 0.95, t > 1 ? 1 : t);
    // Hands plant first, then a knee, then the legs drive.
    for (const s of SIDES) this.arm(s, rise < 0.45 ? qx(-0.75) : qmul(qz(0.35), qx(-0.3)), rise < 0.45 ? 0.35 : 0.7, 1.1);
    this.set_('waist', qx(0.25 * (1 - rise))); this.set_('neck', Q_ID);
    for (const s of SIDES) { const f = this.feet[s]; const i = this.footIdeal(s, 0); f.swinging = false; f.plant = { x: lerp(f.plant.x, i.x, 0.12), y: this.groundY, z: lerp(f.plant.z, i.z, 0.12) }; if (dist(f.plant, i) > 0.7) f.plant = i; this.legTo(s, { ...f.plant, y: this.groundY + 0.075 }, 1.2); }
    this.assist(lerp(Math.max(0.2, stand * 0.35), stand * 0.98, rise), 0.4 + 0.6 * rise, 0.7, 0.25 + 0.75 * torso, 0.55 * (1 - rise));
    this.rag.drive(this.tone, 15);
    const up = rot(this.rag.quat('chest'), { x: 0, y: 1, z: 0 }).y;
    if (t > 0.9 && h > stand * 0.86 && up > 0.85) {
      this.balance = 0.8; this.bad = 0; this.set(this.rival ? 'approach' : 'idle'); this.cooldown = 0.5;
      this.sim.emit('RECOVERED', this.id, this.id, 'none', {});
    } else if (t > 2.4) { this.set('down'); this.downTime = 0.4; }
  }

  private crawl(dt: number) {
    if (this.support === 0) { this.relax(0.2); if (this.airT > 0.3) { this.set('down'); this.downTime = 0.5; } return; }
    const rival = this.rival ? this.sim.npc(this.rival) : undefined;
    const me = this.rag.pos('pelvis');
    const goal = rival && rival.alive ? rival.rag.pos('pelvis') : null;
    const gap = goal ? len(flat(sub(goal, me))) : 9;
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
    const wants = goal ? gap > 0.75 : this.stateT < 2.2;
    const f = rot(qy(this.yaw), { x: 0, y: 0, z: 1 });
    this.wantVel = mul(f, wants ? (this.arms > 0 ? 0.55 : 0.2) * (0.6 + 0.4 * Math.sin(this.crawlPhase * 2)) : 0);
    if (rival && rival.conscious && gap < 1.15 && this.arms > 0 && this.cooldown <= 0 && !this.move) { this.move = MOVES.crawlSwipe!; this.moveSide = this.armOk('R') ? 'R' : 'L'; this.moveHit = false; this.stateT = 0; }
    if (this.move && rival) {
      const swipe = this.stateT < this.move.windup + this.move.active;
      if (this.stateT > this.move.windup && swipe) { this.reach(this.moveSide, rival.rag.pos(rival.rag.has('shinL') ? 'shinL' : 'pelvis'), 0.1, 2.4); if (!this.moveHit) this.sim.resolveStrike(this, this.move); }
      if (!swipe) { if (!this.moveHit) this.sim.emit('ATTACK_WHIFF', this.id, this.id, 'fist', { target: rival.id }); this.move = null; this.cooldown = this.sim.rng.range(1.2, 2.4); }
    } else if (this.move) this.move = null;
    this.tone = 0.75;
    this.assist(0.17, contacts > 0 ? 0.3 : 0, Math.min(1, contacts * 0.55), contacts > 0 ? 0.45 : 0.15, 0, 1.38);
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
  grabbed() { this.dropGrip(); this.move = null; this.influence = { by: OPERATOR, source: 'hand', t: this.sim.time }; if (this.conscious) this.set('held'); }
  released() { this.influence = { by: OPERATOR, source: 'hand', t: this.sim.time }; if (this.state === 'held') { this.set('down'); this.downTime = this.sim.rng.range(0.5, 0.9); } }
  dispose() { this.dropGrip(); this.rag.dispose(); }
}
