// Pooled droplets, dust and floor splatter. Nothing here is allocated after start-up.
import * as THREE from 'three';
import { ARENA, RAMP_TILT } from '../sim/arena.ts';

const MAX_P = 220, MAX_D = 160;
const tmp = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p3 = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
interface P { on: boolean; x: number; y: number; z: number; vx: number; vy: number; vz: number; r: number; life: number; kind: 0 | 1 }

export class Gore {
  group = new THREE.Group(); private drops: THREE.InstancedMesh; private dust: THREE.InstancedMesh; private decals: THREE.InstancedMesh;
  private ps: P[] = Array.from({ length: MAX_P }, () => ({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 0, life: 0, kind: 0 })); private next = 0; private nextD = 0; private decalCount = 0;
  /** 0 off, 1 light, 2 full. The missing limb and its cap show at every level. */
  level = 2; budget = 1;
  constructor() {
    this.drops = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: '#7a0509', roughness: 0.18 }), MAX_P);
    this.dust = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#8c857a', transparent: true, opacity: 0.16, depthWrite: false }), MAX_P);
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!; g.fillStyle = '#fff'; let k = 9; const r = () => (k = (k * 16807) % 2147483647) / 2147483647;
    g.beginPath(); for (let i = 0; i <= 40; i++) { const a = (i / 40) * Math.PI * 2, d = 27 + r() * 12 + (r() > 0.82 ? r() * 14 : 0); g.lineTo(64 + Math.cos(a) * d, 64 + Math.sin(a) * d); } g.fill();
    for (let i = 0; i < 26; i++) { const a = r() * 7, d = 36 + r() * 25; g.beginPath(); g.ellipse(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 1 + r() * 4.5, 1 + r() * 2.5, a, 0, 7); g.fill(); }
    const t = new THREE.CanvasTexture(c), pl = new THREE.PlaneGeometry(1, 1); pl.rotateX(-Math.PI / 2);
    this.decals = new THREE.InstancedMesh(pl, new THREE.MeshStandardMaterial({ alphaMap: t, transparent: true, depthWrite: false, roughness: 0.22, color: '#fff', polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), MAX_D);
    this.decals.setColorAt(0, col.set('#4a0306'));
    for (const m of [this.drops, this.dust, this.decals]) { m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(m); }
    this.decals.receiveShadow = true; this.decals.renderOrder = 1; this.clear();
  }
  clear() { tmp.makeScale(0, 0, 0); for (const x of this.ps) x.on = false; for (let i = 0; i < MAX_P; i++) { this.drops.setMatrixAt(i, tmp); this.dust.setMatrixAt(i, tmp); } for (let i = 0; i < MAX_D; i++) this.decals.setMatrixAt(i, tmp); for (const m of [this.drops, this.dust, this.decals]) m.instanceMatrix.needsUpdate = true; this.nextD = 0; this.decalCount = 0; }
  private put(kind: 0 | 1, x: number, y: number, z: number, vx: number, vy: number, vz: number, r: number, life: number) { const o = this.ps[this.next]!; this.next = (this.next + 1) % MAX_P; Object.assign(o, { on: true, x, y, z, vx, vy, vz, r, life, kind }); }
  spray(at: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, power: number) {
    if (!this.level) return; const n = Math.round((this.level === 2 ? 15 : 5) * power * this.budget);
    for (let i = 0; i < n; i++) { const v = (1 + Math.random() * 3.2) * Math.min(1.5, power); this.put(0, at.x, at.y, at.z, dir.x * v + (Math.random() - 0.5) * 1.6, dir.y * v + 0.6 + Math.random() * 1.7, dir.z * v + (Math.random() - 0.5) * 1.6, 0.006 + Math.random() * 0.013, 2); }
  }
  puff(at: { x: number; y: number; z: number }, power: number) { const n = Math.round(7 * Math.min(1.5, power) * this.budget); for (let i = 0; i < n; i++) this.put(1, at.x + (Math.random() - 0.5) * 0.3, Math.max(0.05, at.y - 0.1), at.z + (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 1.6, Math.random() * 0.7, (Math.random() - 0.5) * 1.6, 0.05 + Math.random() * 0.08, 0.6 + Math.random() * 0.4); }
  splat(x: number, y: number, z: number, size: number, slope = 0) {
    const i = this.nextD; this.nextD = (this.nextD + 1) % MAX_D; this.decalCount = Math.min(MAX_D, this.decalCount + 1);
    q.setFromAxisAngle(Y, Math.random() * 7); if (slope) q.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), slope)); tmp.compose(p3.set(x, y + 0.004 + (i % 20) * 0.00025, z), q, s.set(size * (0.8 + Math.random() * 0.5), 1, size)); this.decals.setMatrixAt(i, tmp); this.decals.setColorAt(i, col.setRGB(0.09 + Math.random() * 0.09, 0.003, 0.006)); this.decals.instanceMatrix.needsUpdate = true; this.decals.instanceColor!.needsUpdate = true;
  }
  private floor(x: number, z: number): [number, number] {
    const L = ARENA.ledge; if (Math.abs(x - L.x) < 2.6 && Math.abs(z - L.z) < 2) return [L.top, 0]; if (Math.abs(z + 5.2) < 0.9 && x > -1.9 && x < 1.95) return [Math.max(0, 0.683 + (x - 0.02) * Math.tan(RAMP_TILT)), RAMP_TILT]; return [0, 0];
  }
  update(dt: number) {
    let any = false;
    this.ps.forEach((o, i) => {
      if (!o.on) return; any = true; o.life -= dt; const blood = o.kind === 0; o.vy -= (blood ? 9.8 : -0.3) * dt; if (!blood) { o.vx *= 1 - 3 * dt; o.vz *= 1 - 3 * dt; } o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt;
      const H = ARENA.half - 0.02; let done = o.life <= 0;
      if (blood) { const [f, sl] = this.floor(o.x, o.z); if (Math.abs(o.x) > H || Math.abs(o.z) > H) done = true; else if (o.y <= f) { if (o.y > f - 0.3) this.splat(o.x, f, o.z, o.r * (this.level === 2 ? 17 : 10), sl); done = true; } }
      if (done) o.on = false;
      const r = done ? 0 : blood ? o.r : o.r * (2 - o.life) * 1.5; q.identity(); tmp.compose(p3.set(o.x, o.y, o.z), q, s.set(r, blood ? r * 1.5 : r, r));
      (blood ? this.drops : this.dust).setMatrixAt(i, tmp); tmp.makeScale(0, 0, 0); (blood ? this.dust : this.drops).setMatrixAt(i, tmp);
    });
    if (any) { this.drops.instanceMatrix.needsUpdate = true; this.dust.instanceMatrix.needsUpdate = true; }
    this.drops.visible = this.dust.visible = any; this.decals.visible = this.decalCount > 0;
  }
  dispose() { for (const m of [this.drops, this.dust, this.decals]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); } }
}
