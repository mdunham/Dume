// Pooled droplets, dust, bits, splatter, pools and trails. Nothing here is allocated after start-up.
import * as THREE from 'three';
import { ARENA, floorHeight, inSteel, onStair, RAMP_TILT } from '../sim/arena.ts';

const MAX_P = 420, MAX_D = 260, MAX_POOL = 16, MAX_C = 48, DROPS = [0, 5, 15, 32];
const tmp = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), s = new THREE.Vector3(), p3 = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
interface P { on: boolean; x: number; y: number; z: number; vx: number; vy: number; vz: number; r: number; life: number; kind: 0 | 1 | 2 }
interface Chunk { on: boolean; rest: boolean; p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; spin: THREE.Vector3; r: number }
interface Pool { key: string; x: number; y: number; z: number; r: number; a: number }

export class Gore {
  group = new THREE.Group(); private drops: THREE.InstancedMesh; private dust: THREE.InstancedMesh; private hot: THREE.InstancedMesh; private decals: THREE.InstancedMesh;
  private ps: P[] = Array.from({ length: MAX_P }, () => ({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 0, life: 0, kind: 0 })); private next = 0; private nextD = 0; private decalCount = 0;
  private bits: THREE.InstancedMesh; private cs: Chunk[] = Array.from({ length: MAX_C }, () => ({ on: false, rest: false, p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), spin: new THREE.Vector3(), r: 0 })); private nextC = 0; private pools: Pool[] = []; private nextPool = 0;
  onLand: (kind: 'drop' | 'splat', at: { x: number; y: number; z: number }, power: number) => void = () => {};
  /** 0 off, 1 light, 2 full, 3 extra: more of it, plus pools, trails, bits and walls. The missing limb and its cap show at every level. */
  level = 2; budget = 1;
  constructor() {
    this.drops = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: '#6b0408', roughness: 0.2 }), MAX_P);
    this.dust = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#8c857a', transparent: true, opacity: 0.16, depthWrite: false }), MAX_P);
    this.hot = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1), new THREE.MeshBasicMaterial({ color: '#ffb02e' }), MAX_P);
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!; g.fillStyle = '#fff'; let k = 9; const r = () => (k = (k * 16807) % 2147483647) / 2147483647;
    g.beginPath(); for (let i = 0; i <= 40; i++) { const a = (i / 40) * Math.PI * 2, d = 27 + r() * 12 + (r() > 0.82 ? r() * 14 : 0); g.lineTo(64 + Math.cos(a) * d, 64 + Math.sin(a) * d); } g.fill();
    for (let i = 0; i < 26; i++) { const a = r() * 7, d = 36 + r() * 25; g.beginPath(); g.ellipse(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 1 + r() * 4.5, 1 + r() * 2.5, a, 0, 7); g.fill(); }
    const t = new THREE.CanvasTexture(c), pl = new THREE.PlaneGeometry(1, 1); pl.rotateX(-Math.PI / 2);
    this.decals = new THREE.InstancedMesh(pl, new THREE.MeshStandardMaterial({ alphaMap: t, transparent: true, depthWrite: false, roughness: 0.42, envMapIntensity: 0.45, color: '#fff', polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), MAX_D + MAX_POOL);
    const lump = new THREE.IcosahedronGeometry(1, 1), lp = lump.getAttribute('position'); for (let i = 0; i < lp.count; i++) { const x = lp.getX(i), y = lp.getY(i), z = lp.getZ(i), k2 = 0.78 + 0.32 * Math.sin(x * 5.1 + y * 3.7) * Math.cos(z * 4.3 + x); lp.setXYZ(i, x * k2 * 1.35, y * k2 * 0.72, z * k2); } lump.computeVertexNormals();
    this.bits = new THREE.InstancedMesh(lump, new THREE.MeshStandardMaterial({ color: '#fff', roughness: 0.28 }), MAX_C); this.bits.setColorAt(0, col.set('#5a0a0c')); this.bits.castShadow = true;
    this.decals.setColorAt(0, col.set('#4a0306'));
    for (const m of [this.drops, this.dust, this.hot, this.decals, this.bits]) { m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(m); }
    this.decals.receiveShadow = true; this.decals.renderOrder = 1; this.clear();
  }
  clear() { tmp.makeScale(0, 0, 0); for (const x of this.ps) x.on = false; for (let i = 0; i < MAX_P; i++) { this.drops.setMatrixAt(i, tmp); this.dust.setMatrixAt(i, tmp); this.hot.setMatrixAt(i, tmp); } for (let i = 0; i < MAX_D + MAX_POOL; i++) this.decals.setMatrixAt(i, tmp); for (let i = 0; i < MAX_C; i++) this.bits.setMatrixAt(i, tmp); for (const c of this.cs) c.on = false; this.pools = []; this.nextPool = 0; for (const m of [this.drops, this.dust, this.hot, this.decals, this.bits]) m.instanceMatrix.needsUpdate = true; this.nextD = 0; this.decalCount = 0; }
  private put(kind: 0 | 1 | 2, x: number, y: number, z: number, vx: number, vy: number, vz: number, r: number, life: number) { const o = this.ps[this.next]!; this.next = (this.next + 1) % MAX_P; Object.assign(o, { on: true, x, y, z, vx, vy, vz, r, life, kind }); }
  spray(at: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, power: number) {
    if (!this.level) return; const n = Math.round(DROPS[this.level]! * power * this.budget);
    for (let i = 0; i < n; i++) { const v = (1 + Math.random() * 3.2) * Math.min(1.5, power); this.put(0, at.x, at.y, at.z, dir.x * v + (Math.random() - 0.5) * 1.6, dir.y * v + 0.6 + Math.random() * 1.7, dir.z * v + (Math.random() - 0.5) * 1.6, 0.004 + Math.random() ** 2.2 * 0.019, 2); }
  }
  /** Meat, fat and bone. They tumble, slap down and stay until the reset. */
  chunks(at: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, n: number) {
    if (this.level < 3) return; n = Math.max(1, Math.round(n * (0.4 + 0.6 * this.budget)));
    for (let k = 0; k < n; k++) { const i = this.nextC; this.nextC = (this.nextC + 1) % MAX_C; const c = this.cs[i]!, R = () => Math.random() - 0.5, kind = Math.random(); c.on = true; c.rest = false; c.p.set(at.x + R() * 0.08, at.y + R() * 0.08, at.z + R() * 0.08); c.v.set(dir.x * (0.6 + Math.random() * 1.8) + R() * 2.4, 1 + Math.random() * 2.4, dir.z * (0.6 + Math.random() * 1.8) + R() * 2.4); c.spin.set(R() * 18, R() * 18, R() * 18); c.r = 0.012 + Math.random() * 0.022; if (kind < 0.7) col.setRGB(0.2 + Math.random() * 0.16, 0.012, 0.016); else if (kind < 0.86) col.setRGB(0.62, 0.36, 0.17); else { col.setRGB(0.74, 0.66, 0.5); c.r *= 0.7; } this.bits.setColorAt(i, col); } this.bits.instanceColor!.needsUpdate = true;
  }
  private setDecal(i: number, x: number, y: number, z: number, sx: number, sz: number) { tmp.compose(p3.set(x, y, z), q, s.set(sx, 1, sz)); this.decals.setMatrixAt(i, tmp); this.decals.setColorAt(i, col.setRGB(0.042 + Math.random() * 0.035, 0.0015, 0.0025)); this.decals.instanceMatrix.needsUpdate = true; this.decals.instanceColor!.needsUpdate = true; this.decalCount = Math.max(1, this.decalCount); }
  private slot() { const i = this.nextD; this.nextD = (this.nextD + 1) % MAX_D; return i; }
  private lay(turn: number, slope: number) { q.setFromAxisAngle(Y, turn); if (slope) q.premultiply(q2.setFromAxisAngle(X, slope)); }
  /** A trail segment, stretched along the way it was dragged. */
  smear(x: number, y: number, z: number, dx: number, dz: number, len: number, width: number) { if (this.level < 3) return; const i = this.slot(); this.lay(Math.atan2(dx, dz), this.floor(x, z, y)[1]); this.setDecal(i, x, y + 0.004 + (i % 20) * 0.00025, z, width * (0.8 + Math.random() * 0.5), len * 2.4 + 0.05); }
  /** Grows while something keeps bleeding in one place; a new one starts when it moves on. */
  pool(key: string, x: number, y: number, z: number, grow: number) {
    if (this.level < 3) return; let k = this.pools.findIndex((o) => o?.key === key && Math.hypot(o.x - x, o.z - z) < 0.22); if (k < 0) { k = this.nextPool; this.nextPool = (this.nextPool + 1) % MAX_POOL; this.pools[k] = { key, x, y, z, r: 0.1, a: Math.random() * 7 }; }
    const o = this.pools[k]!; o.r = Math.min(1.15, o.r + grow * (1.2 - o.r)); this.lay(o.a, this.floor(o.x, o.z, o.y)[1]); this.setDecal(MAX_D + k, o.x, o.y + 0.0095 + k * 0.0002, o.z, o.r * 1.5, o.r * 1.35);
  }
  private wall(x: number, y: number, z: number, r: number) { const i = this.slot(), e = 0.006 + (i % 20) * 0.0004, W = ARENA.half; if (Math.abs(x) > Math.abs(z)) q.setFromUnitVectors(Y, p3.set(-Math.sign(x), 0, 0)); else q.setFromUnitVectors(Y, p3.set(0, 0, -Math.sign(z))); const onX = Math.abs(x) > Math.abs(z); this.setDecal(i, onX ? Math.sign(x) * (W - e) : x, y, onX ? z : Math.sign(z) * (W - e), onX ? r * 2.2 : r, onX ? r : r * 2.2); }
  floorAt(x: number, z: number, y?: number) { return this.floor(x, z, y)[0]; }
  slopeAt(x: number, z: number) { return onStair(x, z) ? RAMP_TILT : 0; }
  /** Molten splash. Not blood, so it shows at every gore level. */
  sparks(at: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, power: number) { const n = Math.round(46 * power * (0.4 + 0.6 * this.budget)); for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, v = 0.6 + Math.random() * 2.4; this.put(2, at.x + Math.cos(a) * 0.2, at.y + 0.05, at.z + Math.sin(a) * 0.2, Math.cos(a) * v + dir.x * 1.2, 2.4 + Math.random() * 4.2 * Math.min(1.3, power), Math.sin(a) * v + dir.z * 1.2, 0.007 + Math.random() ** 2 * 0.024, 0.7 + Math.random() * 0.8); } }
  puff(at: { x: number; y: number; z: number }, power: number) { const n = Math.round(7 * Math.min(1.5, power) * this.budget); for (let i = 0; i < n; i++) this.put(1, at.x + (Math.random() - 0.5) * 0.3, Math.max(0.05, at.y - 0.1), at.z + (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 1.6, Math.random() * 0.7, (Math.random() - 0.5) * 1.6, 0.05 + Math.random() * 0.08, 0.6 + Math.random() * 0.4); }
  splat(x: number, y: number, z: number, size: number, slope = 0) {
    const i = this.nextD; this.nextD = (this.nextD + 1) % MAX_D; this.decalCount = Math.min(MAX_D, this.decalCount + 1);
    q.setFromAxisAngle(Y, Math.random() * 7); if (slope) q.premultiply(q2.setFromAxisAngle(X, slope)); tmp.compose(p3.set(x, y + 0.004 + (i % 20) * 0.00025, z), q, s.set(size * (0.8 + Math.random() * 0.5), 1, size)); this.decals.setMatrixAt(i, tmp); this.decals.setColorAt(i, col.setRGB(0.05 + Math.random() * 0.055, 0.002, 0.003)); this.decals.instanceMatrix.needsUpdate = true; this.decals.instanceColor!.needsUpdate = true;
  }
  /** The surface under a point, and its slope. Things only land on what they were above. */
  private floor(x: number, z: number, y = 9): [number, number] { const h = floorHeight(x, z, y + 0.12); return [h, onStair(x, z) && h > 0.001 ? RAMP_TILT : 0]; }
  update(dt: number) {
    let any = false, hot = false;
    this.ps.forEach((o, i) => {
      if (!o.on) return; any = true; o.life -= dt; const blood = o.kind === 0, spark = o.kind === 2; o.vy -= (blood || spark ? 9.8 : -0.3) * dt; if (spark) { const f = this.floor(o.x, o.z, o.y - o.vy * dt)[0] + 0.01; if (o.y + o.vy * dt < f) { o.vy *= -0.35; o.vx *= 0.6; o.vz *= 0.6; } } else if (!blood) { o.vx *= 1 - 3 * dt; o.vz *= 1 - 3 * dt; } o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt;
      const H = ARENA.half - 0.02; let done = o.life <= 0;
      if (blood) { const [f, sl] = this.floor(o.x, o.z, o.y - o.vy * dt); if (Math.abs(o.x) > H || Math.abs(o.z) > H) { if (this.level === 3 && o.y > 0.05) this.wall(o.x, o.y, o.z, o.r * 17); done = true; } else if (o.y <= f) { if (o.y > f - 0.3 && !(f < 0.1 && inSteel(o.x, o.z))) { this.splat(o.x, f, o.z, o.r * [0, 12, 20, 26][this.level]!, sl); this.onLand('drop', p3.set(o.x, f, o.z), o.r * 45); } done = true; } }
      if (done) o.on = false;
      const r = done ? 0 : blood ? o.r : spark ? o.r * Math.min(1, o.life * 2) : o.r * (2 - o.life) * 1.5; q.identity(); const sp = (blood || spark) && !done ? Math.hypot(o.vx, o.vy, o.vz) : 0; if (sp > 0.5) q.setFromUnitVectors(Y, p3.set(o.vx / sp, o.vy / sp, o.vz / sp)); tmp.compose(p3.set(o.x, o.y, o.z), q, s.set(r, blood || spark ? r * (1.2 + sp * 0.4) : r, r)); /* fast drops stretch into streaks */
      const mine = blood ? this.drops : spark ? this.hot : this.dust; mine.setMatrixAt(i, tmp); tmp.makeScale(0, 0, 0); for (const m of [this.drops, this.dust, this.hot]) if (m !== mine) m.setMatrixAt(i, tmp); if (spark) hot = true;
    });
    let moved = false;
    this.cs.forEach((c, i) => {
      if (!c.on || c.rest) return; moved = true; c.v.y -= 9.8 * dt; c.p.addScaledVector(c.v, dt); const H = ARENA.half - 0.05; for (const k of ['x', 'z'] as const) if (Math.abs(c.p[k]) > H) { c.p[k] = Math.sign(c.p[k]) * H; c.v[k] *= -0.3; }
      const f = this.floor(c.p.x, c.p.z, c.p.y - c.v.y * dt)[0] + c.r * 0.5; if (c.p.y < 0.17 && inSteel(c.p.x, c.p.z)) { c.on = false; tmp.makeScale(0, 0, 0); this.bits.setMatrixAt(i, tmp); return; } if (c.p.y <= f) { const hit = -c.v.y; c.p.y = f; this.splat(c.p.x, f - c.r * 0.5, c.p.z, c.r * 4.5); if (hit > 1) { this.onLand('splat', c.p, hit / 9); c.v.set(c.v.x * 0.4, hit * 0.22, c.v.z * 0.4); c.spin.multiplyScalar(0.4); } else c.rest = true; }
      const w = c.spin.length() * dt; if (w > 1e-4 && !c.rest) c.q.premultiply(q2.setFromAxisAngle(p3.copy(c.spin).normalize(), w)); if (c.rest) c.q.setFromAxisAngle(Y, i * 1.7); tmp.compose(c.p, c.q, s.setScalar(c.r)); this.bits.setMatrixAt(i, tmp);
    });
    if (moved) this.bits.instanceMatrix.needsUpdate = true; this.bits.visible = this.cs.some((c) => c.on);
    if (any) { this.drops.instanceMatrix.needsUpdate = true; this.dust.instanceMatrix.needsUpdate = true; this.hot.instanceMatrix.needsUpdate = true; }
    this.hot.visible = hot; this.drops.visible = this.dust.visible = any; this.decals.visible = this.decalCount > 0;
  }
  dispose() { for (const m of [this.drops, this.dust, this.hot, this.decals, this.bits]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); } }
}
