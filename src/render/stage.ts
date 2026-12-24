// Owns the WebGL side: scene, camera, lights, per-fighter views, props, effects and resolution. Reads the sim, never writes it.
import * as THREE from 'three';
import type { Director } from '../dialogue/director.ts';
import { AdaptiveScale, autoTier, type QualityId, type Tier, TIERS } from '../app/quality.ts';
import type { Npc } from '../sim/npc.ts';
import { isArmSeam, SEAM_CHILD, SEAM_PARENT, type SeamId } from '../sim/rig.ts';
import type { Loose, Sim } from '../sim/sim.ts';
import { RAMP_TILT } from '../sim/arena.ts';
import { buildArena, makeProps, type Plant, propGeometry, type Skins } from './arena.ts';
import { CameraOperator } from './camera.ts';
import { DogView } from './dog.ts';
import { FighterLibrary, FighterView } from './fighter.ts';
import { Gore } from './gore.ts';

const tilt = new THREE.Matrix4().makeRotationX(RAMP_TILT), v = new THREE.Vector3(), w = new THREE.Vector3(), q = new THREE.Quaternion();
interface Bleed { npc: string; seam: SeamId; t: number; next: number; beat: number; trail: Partial<Record<'body' | 'limb', THREE.Vector3>> }
export type Wet = 'drop' | 'pulse' | 'splat' | 'smear' | 'stab' | 'bark' | 'chew' | 'yelp' | 'steel';

export class Stage {
  renderer: THREE.WebGLRenderer; scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(40, 1, 0.08, 60);
  lib: FighterLibrary; views = new Map<string, FighterView>(); gore = new Gore(); adaptive = new AdaptiveScale();
  private propMeshes = new Map<string, THREE.Mesh>(); private mats!: ReturnType<typeof makeProps>; private bleeds: Bleed[] = [];
  private blobs: THREE.InstancedMesh; private fit = 0; private sun: THREE.DirectionalLight; private ring: THREE.Mesh; private marker: THREE.Mesh; private plant!: Plant; private sight = new THREE.Ray(); private lines: THREE.LineSegments | null = null;
  tier: Tier = TIERS.medium; tierId = 'medium'; yaw = Math.PI - 0.42; pitch = 0.3; dist = 5.3; target = new THREE.Vector3(0, 0.95, 0.6); shot = new CameraOperator(); private tv = new THREE.Vector3(); private drift = 0; private t = 0;
  /** Wet things the player should hear: what, where, how hard. */
  onWet: (kind: Wet, at: { x: number; y: number; z: number }, power: number) => void = () => {}; private falls = new Map<string, number>(); private ndc = new THREE.Vector3();
  dog: DogView | null = null; private drip = 0; private follow = 0;
  lastOrbit = -9; private close = 0; private low = 0; selected: string | null = null; seamHint: { npc: Npc; seam: SeamId } | null = null; debug = false; w = 1; h = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: TIERS[autoTier()].antialias, powerPreference: 'high-performance', stencil: false });
    const r = this.renderer; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.12; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = true;
    this.lib = new FighterLibrary(r); this.scene.background = new THREE.Color('#0b0d0f'); this.scene.fog = new THREE.Fog('#14161a', 9, 34);
    this.scene.add(this.gore.group);
    this.sun = new THREE.DirectionalLight('#ffe9cc', 3); this.sun.position.set(-3.4, 8.4, -4.6); this.sun.target.position.set(0, 0, 0); this.sun.castShadow = true;
    const c = this.sun.shadow.camera; c.left = c.bottom = -6; c.right = c.top = 6; c.near = 1; c.far = 20; this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.04;
    const rim = new THREE.DirectionalLight('#ff8238', 0.95); rim.position.set(1.5, 2.6, 9); this.scene.add(this.sun, this.sun.target, rim, new THREE.HemisphereLight('#a9c0d0', '#3a2a20', 0.35));
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.455, 40), new THREE.MeshBasicMaterial({ color: '#ffb31f', transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 })); this.ring.rotation.x = -Math.PI / 2; this.ring.visible = false; this.ring.renderOrder = 2;
    this.marker = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.009, 6, 26), new THREE.MeshBasicMaterial({ color: '#ff3b22', depthTest: false, transparent: true })); this.marker.visible = false; this.marker.renderOrder = 9; this.scene.add(this.ring, this.marker);
    const bc = document.createElement('canvas'); bc.width = bc.height = 64; const g = bc.getContext('2d')!, gr = g.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, '#fff'); gr.addColorStop(0.45, '#777'); gr.addColorStop(1, '#000'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); const pg = new THREE.PlaneGeometry(1, 1); pg.rotateX(-Math.PI / 2);
    this.blobs = new THREE.InstancedMesh(pg, new THREE.MeshBasicMaterial({ color: '#000', alphaMap: new THREE.CanvasTexture(bc), transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), 48); this.blobs.frustumCulled = false; this.scene.add(this.blobs);
    this.gore.onLand = (kind, at, power) => this.onWet(kind, at, power); this.setQuality('auto');
  }
  /** Everything that needs the scanned surfaces. Has to run before the first frame. */
  dress(k: Skins) {
    const pm = new THREE.PMREMGenerator(this.renderer); this.scene.environment = pm.fromEquirectangular(k.probe).texture; this.scene.environmentIntensity = 0.5; pm.dispose(); k.probe.dispose();
    this.plant = buildArena(k); this.scene.add(this.plant.group); this.mats = makeProps(k);
  }
  setQuality(id: QualityId) {
    const k = id === 'auto' ? autoTier() : id; this.tierId = k; this.tier = TIERS[k]; this.adaptive.enabled = true; this.adaptive.min = this.tier.minScale; this.adaptive.reset(); this.gore.budget = this.tier.budget; if (this.plant) this.plant.glow.visible = this.plant.haze.visible = k !== 'low';
    this.sun.shadow.mapSize.set(this.tier.shadow, this.tier.shadow); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; this.resize();
  }
  resize(w0 = this.w, h0 = this.h) { this.w = Math.max(1, w0); this.h = Math.max(1, h0); this.applyScale(); this.camera.aspect = this.w / this.h; this.camera.fov = this.camera.aspect < 0.8 ? 56 : 40; this.camera.updateProjectionMatrix(); }
  private applyScale() { this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, this.tier.dprCap) * this.adaptive.scale); this.renderer.setSize(this.w, this.h, false); }
  /** 1 puts the action beside the title (above it on an upright phone), 0 in the middle. */
  aside = 0; asideTo = 0;
  private lean(dt: number) { if (!this.aside && !this.asideTo) return; this.aside += (this.asideTo - this.aside) * (1 - Math.exp(-dt * 4)); if (Math.abs(this.aside - this.asideTo) < 0.004) this.aside = this.asideTo; if (!this.aside) { this.camera.clearViewOffset(); return; } const up = this.w < this.h * 0.9; this.camera.setViewOffset(this.w, this.h, up ? 0 : -this.w * 0.2 * this.aside, up ? this.h * 0.235 * this.aside : 0, this.w, this.h); }
  /** Back to where a new shift starts. */
  home() { this.yaw = Math.PI - 0.42; this.pitch = 0.3; this.dist = 5.3; this.asideTo = this.fit = this.close = this.low = this.drift = 0; this.target.set(0, 0.95, 0.6); }
  /** Where the player is standing, near enough. Without shake or beats and on a coarse grid, because people in the simulation look at it. */
  get stand() { const c = Math.cos(this.pitch) * this.dist, r = (x: number) => Math.round(x * 2) / 2; return { x: r(this.target.x + Math.sin(this.yaw) * c), y: r(this.target.y + Math.sin(this.pitch) * this.dist), z: r(this.target.z + Math.cos(this.yaw) * c) }; }
  /** Feed real frame times; only the 3D buffer changes size, the HUD is DOM and stays sharp. */
  sampleFrame(ms: number) { if (this.adaptive.push(ms)) this.applyScale(); }

  private px = (at: THREE.Vector3, metres: number) => { const d = Math.max(0.1, at.distanceTo(this.camera.position)); return (metres * this.h * this.renderer.getPixelRatio()) / (2 * d * Math.tan((this.camera.fov * Math.PI) / 360)); };

  /** Bodies are expensive to build and cheap to keep, so a cleared fighter waits here for the next one with the same face. */
  private spare = new Map<string, FighterView[]>(); private kennel: DogView | null = null;
  private body(n: Npc) { const x = this.spare.get(n.profile.id)?.pop(); if (x) x.reuse(n); return x ?? new FighterView(n, this.lib); }
  private retire(x: FighterView) { const id = x.npc.profile.id, s = this.spare.get(id) ?? []; this.spare.set(id, s); if (s.length < 2) { x.root.removeFromParent(); s.push(x); } else x.dispose(); }
  /** Draw one of everything while the loading bar is up, so nothing has to be compiled or uploaded in the middle of a punch. */
  async warm(sim: Sim, dir: Director, pause: () => Promise<void>) {
    const level = this.gore.level; this.gore.level = 3; this.gore.sparks({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 0 }, 1); this.gore.spray({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 0 }, 1); this.gore.chunks({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 0 }, 4); this.gore.puff({ x: 0, y: 1, z: 0 }, 1); this.gore.splat(0, 0, 0, 0.2); this.selected = sim.npcs[0]?.id ?? null;
    this.frame(sim, dir, 1, 0.016, 0.016); await pause(); this.ring.visible = this.marker.visible = true;
    for (const lod of ['far', 'fight'] as const) { for (const x of this.views.values()) x.pose(lod); this.renderer.render(this.scene, this.camera); await pause(); }
    this.selected = null; this.gore.level = level; this.clear();
  }

  clear() { this.shot.clear(); this.tv.set(0, 0, 0); for (const x of this.views.values()) this.retire(x); this.views.clear(); for (const m of this.propMeshes.values()) m.removeFromParent(); this.propMeshes.clear(); this.gore.clear(); this.bleeds = []; this.falls.clear(); this.seamHint = null; this.dog?.root.removeFromParent(); this.dog = null; }

  /** Drain visual events produced by the steps that just ran. */
  effects(sim: Sim) {
    for (const f of sim.fx.splice(0)) {
      const view = f.npc ? this.views.get(f.npc) : undefined;
      if (f.kind === 'dust') { this.gore.puff(f.at, f.power); this.shot.bump(f.power * 0.16); }
      if (f.kind === 'bark' || f.kind === 'chew' || f.kind === 'yelp') this.onWet(f.kind, f.at, f.power);
      if (f.kind === 'steel') { this.gore.sparks(f.at, f.dir, f.power); this.gore.puff({ x: f.at.x, y: f.at.y + 0.3, z: f.at.z }, f.power * 1.4); this.shot.bump(0.4); this.onWet('steel', f.at, f.power); }
      if (f.kind === 'stab') { const back = { x: -f.dir.x, y: 0.5, z: -f.dir.z }; for (let i = 0; i < 2; i++) this.gore.spray(f.at, back, f.power); this.gore.spray(f.at, f.dir, 0.6); if (this.gore.level && f.part) view?.stain(f.part, f.at, 0.1); if (this.gore.level === 3) this.splash(f.at, f.npc); this.shot.bump(0.2); this.onWet('stab', f.at, f.power); }
      // Hit someone hard enough in the face and you end up wearing it.
      if (f.kind === 'blood' && f.part === 'head' && f.power > 1.15 && this.gore.level > 1) { this.gore.spray(f.at, { x: -f.dir.x, y: 0.35, z: -f.dir.z }, 0.7); this.splash(f.at, f.npc); }
      if (f.kind === 'blood') { this.gore.spray(f.at, f.dir, f.power); if (f.power > 1.05) this.gore.chunks(f.at, f.dir, 2); if (this.gore.level && f.part) view?.stain(f.part, f.at, 0.045 + f.power * 0.03);  }
      if (f.kind === 'spurt') {
        this.gore.spray(f.at, f.dir, f.power); this.gore.spray(f.at, { x: -f.dir.x, y: 0.4, z: -f.dir.z }, f.power * 0.7); this.shot.bump(0.4); if (this.gore.level === 3) this.splash(f.at, f.npc); this.gore.chunks(f.at, f.dir, 9);
        const n = sim.npc(f.npc!), seam = n && (Object.keys(SEAM_CHILD) as SeamId[]).filter((s) => SEAM_CHILD[s] === f.part)[0];
        if (seam) { this.bleeds.push({ npc: f.npc!, seam, t: 0, next: 0, beat: 0, trail: {} }); if (this.gore.level && view) { view.stain(SEAM_PARENT[seam], f.at, 0.13); view.stain(SEAM_CHILD[seam], f.at, 0.12); } }
      }
    }
  }

  /** Whoever stands too close wears it. */
  private splash(at: { x: number; y: number; z: number }, from?: string) {
    for (const x of this.views.values()) if (x.npc.id !== from) for (const id of ['head', 'chest', 'pelvis'] as const) { const p = x.partGroup(id).position; w.set(at.x, at.y, at.z).sub(p); const d = w.length(); if (d < 1.3) for (let i = 0; i < 2; i++) x.stain(id, v.copy(p).addScaledVector(w, 0.13 / d).add(new THREE.Vector3((Math.random() - 0.5) * 0.16, (Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 0.16)), 0.03 + Math.random() * 0.03); }
  }
  /** One pull of the saw: spray to the side, a deeper stain, and a few bits once it's into the joint. */
  sawStroke(n: Npc, seam: SeamId, at: { x: number; y: number; z: number }, deep: number) {
    const a = Math.random() * 7, d = { x: Math.cos(a) * 0.7, y: 0.5, z: Math.sin(a) * 0.7 }, view = this.views.get(n.id); this.gore.spray(at, d, 0.45 + deep * 0.6); if (deep > 0.3) this.gore.chunks(at, d, 1); this.shot.bump(0.1);
    if (this.gore.level && view) { view.stain(SEAM_PARENT[seam], at, 0.05 + deep * 0.05); view.stain(SEAM_CHILD[seam], at, 0.05 + deep * 0.05); }
  }
  /** Stumps pump, then dribble. On the floor they pool, and dragged they leave a trail. */
  private bleed(sim: Sim, simDt: number) {
    if (!(simDt > 0)) return; const full = this.gore.level === 3, dur = full ? 24 : 9;
    // Open stab wounds dribble, and a stump raised in victory is a sprinkler.
    this.drip -= simDt; if (this.drip <= 0) { this.drip = 0.3; for (const n of sim.npcs) if (sim.time < n.bleedUntil && this.gore.level) { const k = sim.loose.find((l) => l.stuck?.npc === n.id), p = k ? k.body.translation() : n.rag.pos('chest'); this.gore.spray(p, { x: Math.random() - 0.5, y: 0.2, z: Math.random() - 0.5 }, 0.3); }
      for (const b of this.bleeds) { const x = this.views.get(b.npc); if (x?.npc.state === 'celebrate' && isArmSeam(b.seam) && x.stump(b.seam, 'body', v, w)) { this.gore.spray(v, w, 1.1); this.onWet('pulse', v, 0.9); } } }
    for (const b of this.bleeds) {
      b.t += simDt; b.next -= simDt; b.beat -= simDt; const x = this.views.get(b.npc); if (!x) continue; const spray = b.t < dur && b.next <= 0, beat = full && b.t < 9 && b.beat <= 0;
      if (spray) b.next = 0.09 + Math.min(0.55, b.t * 0.06); if (beat) b.beat = 0.55 + b.t * 0.05;
      for (const end of ['body', 'limb'] as const) {
        if (!x.stump(b.seam, end, v, w)) continue; const lively = end === 'body' || b.t < 2.5;
        if (spray && lively) this.gore.spray(v, w, Math.max(0.08, 0.42 - b.t * 0.05)); if (beat && lively) { this.gore.spray(v, w, Math.max(0.25, 1 - b.t * 0.09)); if (end === 'body') this.onWet('pulse', v, 1 - b.t * 0.1); }
        if (!full) continue; const f = this.gore.floorAt(v.x, v.z, v.y), low = v.y - f < 0.24, last = b.trail[end]; if (!low) { delete b.trail[end]; continue; }
        if (b.t < dur) this.gore.pool(`${b.npc}${b.seam}${end}`, v.x, f, v.z, simDt * (end === 'body' ? 0.05 : 0.025));
        if (!last) b.trail[end] = v.clone(); else { const dx = v.x - last.x, dz = v.z - last.z, L = Math.hypot(dx, dz); if (L > 0.07) { if (L < 0.8) { this.gore.smear((v.x + last.x) / 2, f, (v.z + last.z) / 2, dx, dz, L, b.t < 60 ? 0.15 : 0.08); this.onWet('smear', v, L / simDt / 5); } last.copy(v); } }
      }
    }
    // Loose limbs slap down wetly.
    for (const l of sim.loose) if (l.kind === 'limb') { const vy = l.body.linvel().y, was = this.falls.get(l.id) ?? 0; this.falls.set(l.id, vy); if (was < -1.5 && vy > -0.6) { const p = l.body.translation(); if (this.gore.level) { this.gore.spray(p, { x: 0, y: 0.6, z: 0 }, Math.min(0.8, -was / 7)); this.gore.splat(p.x, this.gore.floorAt(p.x, p.z, p.y), p.z, 0.22, this.gore.slopeAt(p.x, p.z)); } this.onWet('splat', p, -was / 6); } }
  }

  private syncViews(sim: Sim) {
    for (const n of sim.npcs) if (!this.views.has(n.id)) { const x = this.body(n); this.views.set(n.id, x); this.scene.add(x.root); }
    for (const [id, x] of this.views) if (!sim.npcs.includes(x.npc)) { this.retire(x); this.views.delete(id); this.bleeds = this.bleeds.filter((b) => b.npc !== id); }
    if (sim.dog && !this.dog) { this.dog = this.kennel ??= new DogView(); this.dog.wash(); this.scene.add(this.dog.root); } else if (!sim.dog && this.dog) { this.dog.root.removeFromParent(); this.dog = null; }
    const live = new Set<string>();
    for (const l of sim.loose) if (l.kind !== 'limb') { live.add(l.id); if (!this.propMeshes.has(l.id)) { const m = new THREE.Mesh(propGeometry[l.kind]!, this.mats[l.kind]); m.castShadow = m.receiveShadow = true; this.propMeshes.set(l.id, m); this.scene.add(m); } }
    for (const id of this.falls.keys()) if (!sim.loose.some((l) => l.id === id)) this.falls.delete(id);
    for (const [id, m] of this.propMeshes) if (!live.has(id)) { m.removeFromParent(); this.propMeshes.delete(id); }
  }
  private place(o: THREE.Object3D, l: Loose, a: number) { const t = l.body.translation(), r = l.body.rotation(), p = l.prev; o.position.set(p.p.x, p.p.y, p.p.z).lerp(v.set(t.x, t.y, t.z), a); o.quaternion.set(p.q.x, p.q.y, p.q.z, p.q.w).slerp(q.set(r.x, r.y, r.z, r.w), a); }

  /** Soft contact shadows. They ground boots and bodies on every tier, including where the shadow map is coarse. */
  private contact(sim: Sim) {
    let i = 0; const m = new THREE.Matrix4(), under = (p: THREE.Vector3, y: number) => (Math.abs(this.gore.floorAt(p.x, p.z, y + 0.4) - y) < 0.4 ? this.gore.floorAt(p.x, p.z, y + 0.4) : y), put = (p: THREE.Vector3, ground: number, r: number, reach: number) => { const h = p.y - ground, k = Math.max(0, 1 - h / reach); if (k <= 0 || h < -0.1 || i >= 48) return; const s = r * (0.55 + 0.45 * k); m.makeScale(s, 1, s); if (this.gore.slopeAt(p.x, p.z)) m.premultiply(tilt); m.setPosition(p.x, ground + 0.003, p.z); this.blobs.setMatrixAt(i++, m); };
    for (const x of this.views.values()) { const n = x.npc; for (const id of ['shinL', 'shinR'] as const) { const g = x.partGroup(id); v.set(0, -0.28 * n.rag.rig.scale, 0.03).applyQuaternion(g.quaternion).add(g.position); put(v, under(v, n.groundY), 0.42, 0.3); } put(x.partGroup('pelvis').position, n.groundY, 0.75, 0.45); put(x.partGroup('chest').position, n.groundY, 0.75, 0.45); }
    for (const l of sim.loose) { const o = this.propMeshes.get(l.id); if (o) put(v.copy(o.position).setY(o.position.y - l.radius * 0.9), this.gore.floorAt(o.position.x, o.position.z, o.position.y), l.kind === 'crate' ? 0.9 : l.kind === 'knife' ? 0.2 : 0.44, 0.5); }
    if (this.dog && sim.dog) put(v.copy(this.dog.at).setY(this.dog.at.y - 0.3), sim.dog.groundY, 0.95, 0.6);
    this.blobs.count = i; this.blobs.instanceMatrix.needsUpdate = true;
  }
  /** Critically damped follow: it leads out and settles instead of chasing. */
  private settle(to: THREE.Vector3, time: number, dt: number) {
    const o = 2 / time, x = o * dt, d = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x); for (const a of ['x', 'y', 'z'] as const) { const c = this.target[a] - to[a], u = (this.tv[a] + o * c) * dt; this.tv[a] = (this.tv[a] - o * u) * d; this.target[a] = to[a] + (c + u) * d; }
  }
  private frameCamera(sim: Sim, dt: number) {
    const shot = this.shot; shot.update(dt);
    const me = sim.piloted, mine = me && this.views.get(me.id);
    if (me && mine) { // Over the shoulder of whoever the player is driving, leaning toward the one they're facing.
      const f = me.focus ? this.views.get(me.focus) : undefined; v.copy(mine.partGroup('pelvis').position); if (f) v.lerp(f.partGroup('pelvis').position, 0.3); v.y = me.groundY + 0.95; this.follow = Math.min(1, this.follow + dt * 1.5); this.target.lerp(v, 1 - Math.exp(-dt * (3 + 5 * this.follow)));
      const want = Math.max(2.4, Math.min(6.5, this.dist * 0.8)) * (this.camera.aspect < 0.8 ? 1.15 : 1); this.fit += (0 - this.fit) * (1 - Math.exp(-dt * 3)); this.place3(want + this.fit); return;
    }
    this.follow = 0;
    const sel = this.selected ? this.views.get(this.selected) : undefined; v.set(0, 0, 0); let k = 0;
    for (const x of this.views.values()) if (x.npc.conscious || this.views.size < 3) { const g = x.partGroup('pelvis').position, wt = x.npc.rival || x === sel ? 2.4 : 1; v.addScaledVector(g, wt); v.y += (0.5 - 0.55 * (g.y - Math.max(0, x.npc.groundY))) * wt; k += wt; }
    if (k) v.multiplyScalar(1 / k); else v.set(0, 0.9, 0.6); v.x = Math.max(-7.5, Math.min(7.5, v.x)); v.z = Math.max(-8, Math.min(6.6, v.z));
    if (sel) { const c = 1 - Math.min(1, Math.max(0, (this.dist - 2.2) / 2.6)); if (c > 0) v.lerp(w.copy(sel.partGroup('head').position).lerp(sel.partGroup('chest').position, Math.min(1, Math.max(0, this.dist - 1.1))), c); }
    // While something is in the operator's hand the frame holds still, so the drag plane doesn't drift.
    const mark = shot.focus === 'dog' ? this.dog?.at : shot.focus ? this.views.get(shot.focus)?.partGroup('chest').position : undefined; if (mark && !sim.grab) v.lerp(w.set(mark.x, Math.max(0.45, mark.y), mark.z), shot.m * (shot.focus === 'dog' ? 0.5 : 0.72));
    if (sim.grab) { this.tv.set(0, 0, 0); this.target.lerp(v, 1 - Math.exp(-dt * 0.5)); } else this.settle(v, shot.m > 0.05 ? 0.45 : 0.7, dt);
    // In a fight, push in a little and drift side-on so neither fighter hides the other. Any orbit by the player wins.
    const f = sim.activeFights.at(-1), a = f && this.views.get(f.a), b = f && this.views.get(f.b); this.close += ((a && b ? 1 : 0) - this.close) * (1 - Math.exp(-dt * 1.6));
    const auto = !sim.grab && this.t - this.lastOrbit > 5; let turn = 0;
    if (a && b && auto) { const p = a.partGroup('pelvis').position, q2 = b.partGroup('pelvis').position; if (p.distanceTo(q2) > 0.35) { let off = Math.atan2(q2.x - p.x, q2.z - p.z) + Math.PI / 2 - this.yaw; off -= Math.PI * Math.round(off / Math.PI); turn = Math.abs(off) > 0.4 ? Math.max(-0.7, Math.min(0.7, off)) : off * 0.12; } }
    this.drift += (turn - this.drift) * (1 - Math.exp(-dt * 2.2)); if (auto) this.yaw += this.drift * dt; else this.drift = 0;
    // Fights are better from hip height. Whatever angle the player last chose is where it goes back to.
    this.low += ((a && b && auto && this.pitch > 0.12 && this.pitch < 0.6 ? 0.13 : 0) - this.low) * (1 - Math.exp(-dt * 1.2));
    const cp = Math.cos(this.pitch), base = this.dist > 3 ? this.dist * (1 - this.close * 0.34) : this.dist;
    // Back off far enough to keep everyone who is awake in frame. Zooming in past 3 m turns this off.
    let need = 0; if (this.dist > 3) { const th = Math.tan((this.camera.fov * Math.PI) / 360) * Math.min(1.5, this.camera.aspect) * 0.86, sx = Math.cos(this.yaw), sz = -Math.sin(this.yaw), fx = Math.sin(this.yaw), fz = Math.cos(this.yaw); for (const x of this.views.values()) if (x.npc.conscious) { const g = x.partGroup('chest').position, dx = g.x - this.target.x, dz = g.z - this.target.z; need = Math.max(need, (Math.abs(dx * sx + dz * sz) + 0.35) / th + (dx * fx + dz * fz) * cp); } if (this.dog && sim.dog && sim.dog.state !== 'leave') { const g = this.dog.at, dx = g.x - this.target.x, dz = g.z - this.target.z; need = Math.max(need, (Math.abs(dx * sx + dz * sz) + 0.3) / th + (dx * fx + dz * fz) * cp); } need = Math.min(need, this.camera.aspect < 0.8 ? 26 : 14) * (1 - 0.75 * shot.m); }
    this.fit += (Math.max(0, need - base) - this.fit) * (1 - Math.exp(-dt * (sim.grab ? 0.6 : shot.m > 0.1 ? 4 : 2)));
    this.place3(Math.max(1.6, (base + this.fit) * (1 - shot.push)), Math.max(0.05, this.pitch - this.low - shot.dip), this.yaw + shot.swing, sim.grab ? 0 : 1);
  }
  private place3(d: number, pitch = this.pitch, yaw = this.yaw, hold = 1) {
    const cp = Math.cos(pitch); this.camera.position.set(this.target.x + Math.sin(yaw) * cp * d, Math.max(0.25, this.target.y + Math.sin(pitch) * d), this.target.z + Math.cos(yaw) * cp * d);
    this.camera.lookAt(this.target); this.shot.touch(this.camera, hold); this.camera.updateMatrixWorld();
  }

  frame(sim: Sim, dir: Director, alpha: number, dt: number, simDt: number) {
    this.t += dt; this.lean(dt); this.syncViews(sim); this.frameCamera(sim, dt); const cam = this.camera.position;
    for (const x of this.views.values()) {
      const n = x.npc, foe = n.pilot ? n.focus : n.rival, r = foe ? this.views.get(foe) : undefined, lk = sim.lookTarget(n), look = r ? r.partGroup('head').position : lk ? w.set(lk.x, lk.y, lk.z) : null;
      x.sync(alpha, simDt, { anger: dir.peak(n.id).value / 100, talking: n.speaking, look, selected: this.selected === n.id }); x.updateLod(this.px, this.tier.lodBias);
    }
    for (const l of sim.loose) { const m = this.propMeshes.get(l.id); if (m) this.place(m, l, alpha); }
    if (this.dog && sim.dog) this.dog.sync(sim.dog, alpha, simDt);
    this.bleed(sim, simDt); this.gore.update(simDt);
    const s = this.selected ? this.views.get(this.selected) : undefined; this.ring.visible = !!s; if (s) { const p = s.partGroup('pelvis').position; this.ring.position.set(p.x, s.npc.groundY + 0.012, p.z); this.ring.scale.setScalar(1 + Math.sin(this.t * 4) * 0.03); }
    this.stepAside(cam); this.plant.tick(this.t);
    this.contact(sim); const sx = Math.round(Math.max(-6, Math.min(6, this.target.x)) * 4) / 4, sz2 = Math.round(Math.max(-6, Math.min(6, this.target.z)) * 4) / 4; this.sun.position.set(sx - 3.4, 8.4, sz2 - 4.6); this.sun.target.position.set(sx, 0, sz2);
    this.marker.visible = false; if (this.seamHint) { const { npc, seam } = this.seamHint, j = npc.rag.joints.get(seam); if (j) { const p = npc.rag.point(j.spec.parent, j.a1); this.marker.visible = true; this.marker.position.set(p.x, p.y, p.z); this.marker.quaternion.copy(this.camera.quaternion); } }
    this.plant.lamps.forEach((l, i) => { l.rotation.z = Math.sin(this.t * 0.9 + i * 2) * 0.013; });
    this.drawDebug(sim); this.renderer.render(this.scene, this.camera);
  }
  /** Whatever stands between the camera and the action goes. Walls take their fittings with them. */
  private stepAside(cam: THREE.Vector3) {
    const { screens, walls, roof } = this.plant, d = cam.distanceTo(this.target); this.sight.origin.copy(cam); this.sight.direction.copy(this.target).sub(cam).normalize();
    for (const s of screens) { let hide = s.box.distanceToPoint(cam) < 0.25; if (!hide && this.sight.intersectBox(s.box, w)) hide = w.distanceTo(cam) < d - 0.7 && !s.box.containsPoint(this.target); s.mesh.visible = !hide; }
    walls.n.visible = cam.z > -9.2; walls.s.visible = cam.z < 9.2; walls.e.visible = cam.x < 9.2; walls.w.visible = cam.x > -9.2; roof.visible = cam.y < 5.9;
  }
  private drawDebug(sim: Sim) {
    if (!this.debug) { if (this.lines) this.lines.visible = false; return; }
    if (!this.lines) { this.lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true })); this.lines.frustumCulled = false; this.lines.renderOrder = 10; this.scene.add(this.lines); }
    const b = sim.world.debugRender(), g = this.lines.geometry; g.dispose(); g.setAttribute('position', new THREE.BufferAttribute(b.vertices, 3)); g.setAttribute('color', new THREE.BufferAttribute(b.colors, 4)); this.lines.visible = true;
  }
  orbited() { this.lastOrbit = this.t; this.shot.yield(); }
  /** Screen position of a world point in CSS pixels; null when behind the camera. */
  project(p: { x: number; y: number; z: number }): { x: number; y: number } | null { const o = this.ndc.set(p.x, p.y, p.z).project(this.camera); return o.z > 1 ? null : { x: (o.x * 0.5 + 0.5) * this.w, y: (-o.y * 0.5 + 0.5) * this.h }; }
  ray(x: number, y: number) { const r = new THREE.Raycaster(); r.setFromCamera(new THREE.Vector2((x / this.w) * 2 - 1, -(y / this.h) * 2 + 1), this.camera); return r.ray; }
  stats() { const i = this.renderer.info; return { calls: i.render.calls, tris: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures, scale: this.adaptive.scale, pixelRatio: this.renderer.getPixelRatio(), tier: this.tierId, lods: [...this.views.values()].map((x) => `${x.npc.name}:${x.lod}`) }; }
}
