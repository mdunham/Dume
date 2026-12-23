// Pooled droplets, dust, bits, splatter, pools and trails. Nothing here is allocated after start-up.
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ARENA, floorHeight, inSteel, onStair, RAMP_TILT } from '../sim/arena.ts';

const MAX_P = 640, MAX_D = 320, MAX_POOL = 16, MAX_C = 48, DROPS = [0, 8, 26, 54];
/** Cells of the effects sheet: 0 to 3 splats, 4 pool, 5 drag smear, 6 wall run, 7 smoke. */
const POOL = 4, SMEAR = 5, RUN = 6;
const CELL = `vec2 cell(vec2 u,float c){return vec2((mod(c,4.)+u.x*.97+.015)*.25,1.-(floor(c/4.)+(1.-u.y)*.97+.015)*.5);}`;
const tmp = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), s = new THREE.Vector3(), p3 = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
type Kind = 0 | 1 | 2 | 3;
interface P { on: boolean; x: number; y: number; z: number; vx: number; vy: number; vz: number; r: number; life: number; kind: Kind; seed: number }
interface Chunk { on: boolean; rest: boolean; p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; spin: THREE.Vector3; r: number }
interface Pool { key: string; x: number; y: number; z: number; r: number; a: number }

export class Gore {
  group = new THREE.Group(); private drops: THREE.InstancedMesh; private dust: THREE.InstancedMesh; private hot: THREE.InstancedMesh; private decals: THREE.InstancedMesh; private cell: THREE.InstancedBufferAttribute; private puffs: THREE.InstancedBufferAttribute; private mine: THREE.InstancedMesh[];
  private ps: P[] = Array.from({ length: MAX_P }, () => ({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 0, life: 0, kind: 0 as Kind, seed: Math.random() })); private next = 0; private nextD = 0; private decalCount = 0;
  private bits: THREE.InstancedMesh; private cs: Chunk[] = Array.from({ length: MAX_C }, () => ({ on: false, rest: false, p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), spin: new THREE.Vector3(), r: 0 })); private nextC = 0; private pools: Pool[] = []; private nextPool = 0;
  onLand: (kind: 'drop' | 'splat', at: { x: number; y: number; z: number }, power: number) => void = () => {};
  /** 0 off, 1 light, 2 full, 3 extra: more of it, plus pools, trails, bits and walls. The missing limb and its cap show at every level. */
  level = 2; budget = 1;
  constructor() {
    const fx = { value: new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}assets/fx/fx.webp`) };
    this.drops = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: '#7a060b', roughness: 0.22, emissive: '#160002' }), MAX_P);
    this.hot = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 2.1, 0.35) }), MAX_P);
    // Dust and blood mist are soft sprites that always face the camera.
    const quad = new THREE.PlaneGeometry(2, 2); this.puffs = new THREE.InstancedBufferAttribute(new Float32Array(MAX_P * 2), 2); quad.setAttribute('aPuff', this.puffs);
    const soft = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }); soft.onBeforeCompile = (m) => {
      m.uniforms.uFx = fx; m.vertexShader = m.vertexShader.replace('#include <common>', `#include <common>\nattribute vec2 aPuff; varying vec2 vC; varying float vA; ${CELL}`).replace('#include <project_vertex>', 'vC=cell(uv,7.); vA=aPuff.x; vec4 mvPosition=modelViewMatrix*instanceMatrix*vec4(0.,0.,0.,1.); float sz=length(instanceMatrix[0].xyz),ca=cos(aPuff.y),sa=sin(aPuff.y); mvPosition.xy+=mat2(ca,sa,-sa,ca)*position.xy*sz; gl_Position=projectionMatrix*mvPosition;');
      m.fragmentShader = m.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uFx; varying vec2 vC; varying float vA;').replace('#include <map_fragment>', 'diffuseColor.a*=texture2D(uFx,vC).b*vA;'); };
    this.dust = new THREE.InstancedMesh(quad, soft, MAX_P); this.dust.setColorAt(0, col.set('#fff')); this.dust.renderOrder = 3;
    const pl = new THREE.PlaneGeometry(1, 1); pl.rotateX(-Math.PI / 2); this.cell = new THREE.InstancedBufferAttribute(new Float32Array(MAX_D + MAX_POOL), 1); pl.setAttribute('aCell', this.cell);
    const wet = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, roughness: 1, envMapIntensity: 0.4, color: '#fff', polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); wet.onBeforeCompile = (m) => {
      m.uniforms.uFx = fx; m.vertexShader = m.vertexShader.replace('#include <common>', `#include <common>\nattribute float aCell; varying vec2 vC; ${CELL}`).replace('#include <begin_vertex>', '#include <begin_vertex>\nvC=cell(uv,aCell);');
      m.fragmentShader = m.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uFx; varying vec2 vC; vec4 fx;').replace('#include <map_fragment>', 'fx=texture2D(uFx,vC); diffuseColor.a*=smoothstep(.05,.24,fx.b)*.97; if(diffuseColor.a<.02)discard; diffuseColor.rgb*=mix(1.12,.8,smoothstep(.1,.8,fx.b));')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(.5,.2,smoothstep(.15,.6,fx.b));')
        // A sheen, never a mirror: a pool that catches a lamp should still read as blood.
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular=min(reflectedLight.directSpecular*.3,vec3(.16,.1,.09)); reflectedLight.indirectSpecular=min(reflectedLight.indirectSpecular*.6,vec3(.05));')
        .replace('#include <normal_fragment_maps>', '{ vec3 e=-vViewPosition,q0=dFdx(e),q1=dFdy(e); vec2 s0=dFdx(vC),s1=dFdy(vC); vec3 T=cross(q1,normal)*s0.x+cross(normal,q0)*s1.x,D=cross(q1,normal)*s0.y+cross(normal,q0)*s1.y; float k=max(dot(T,T),dot(D,D)); if(k>0.){k=inversesqrt(k); vec2 n2=(fx.rg*2.-1.)*.9; normal=normalize(normal+T*k*n2.x+D*k*n2.y);} }'); };
    this.decals = new THREE.InstancedMesh(pl, wet, MAX_D + MAX_POOL);
    const ico = new THREE.IcosahedronGeometry(1, 3); ico.deleteAttribute('uv'); ico.deleteAttribute('normal'); const lump = mergeVertices(ico, 1e-4), lp = lump.getAttribute('position'), lc = new Float32Array(lp.count * 3);
    for (let i = 0; i < lp.count; i++) { const x = lp.getX(i), y = lp.getY(i), z = lp.getZ(i), f = 0.8 + 0.22 * Math.sin(x * 4.1 + y * 3.7) * Math.cos(z * 3.3 + x * 2) + 0.12 * Math.sin(x * 9 + z * 7) * Math.sin(y * 11 + 1), fat = Math.max(0, Math.sin(x * 7 + y * 9 + z * 3) - 0.55) * 1.6; lp.setXYZ(i, x * f * 1.4, y * f * 0.7, z * f); lc.set([0.75 + fat, 0.75 + fat * 9, 0.75 + fat * 5], i * 3); }
    lump.computeVertexNormals(); lump.setAttribute('color', new THREE.BufferAttribute(lc, 3)); this.bits = new THREE.InstancedMesh(lump, new THREE.MeshStandardMaterial({ color: '#fff', roughness: 0.24, vertexColors: true }), MAX_C); this.bits.setColorAt(0, col.set('#5a0a0c')); this.bits.castShadow = true; this.mine = [this.drops, this.dust, this.hot, this.dust];
    this.decals.setColorAt(0, col.set('#4a0306'));
    for (const m of [this.drops, this.dust, this.hot, this.decals, this.bits]) { m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(m); }
    this.decals.receiveShadow = true; this.decals.renderOrder = 1; this.clear();
  }
  clear() { tmp.makeScale(0, 0, 0); for (const x of this.ps) x.on = false; for (let i = 0; i < MAX_P; i++) { this.drops.setMatrixAt(i, tmp); this.dust.setMatrixAt(i, tmp); this.hot.setMatrixAt(i, tmp); } for (let i = 0; i < MAX_D + MAX_POOL; i++) this.decals.setMatrixAt(i, tmp); for (let i = 0; i < MAX_C; i++) this.bits.setMatrixAt(i, tmp); for (const c of this.cs) c.on = false; this.pools = []; this.nextPool = 0; for (const m of [this.drops, this.dust, this.hot, this.decals, this.bits]) m.instanceMatrix.needsUpdate = true; this.nextD = 0; this.decalCount = 0; }
  private put(kind: Kind, x: number, y: number, z: number, vx: number, vy: number, vz: number, r: number, life: number) { const o = this.ps[this.next]!; { const m = this.mine[o.kind]!; if (m !== this.mine[kind]) { tmp.makeScale(0, 0, 0); m.setMatrixAt(this.next, tmp); } } this.next = (this.next + 1) % MAX_P; Object.assign(o, { on: true, x, y, z, vx, vy, vz, r, life, kind }); }
  spray(at: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, power: number) {
    if (!this.level) return; const n = Math.round(DROPS[this.level]! * power * this.budget);
    for (let i = 0; i < n; i++) { const v = (1 + Math.random() * 3.2) * Math.min(1.5, power); this.put(0, at.x, at.y, at.z, dir.x * v + (Math.random() - 0.5) * 1.6, dir.y * v + 0.6 + Math.random() * 1.7, dir.z * v + (Math.random() - 0.5) * 1.6, 0.0016 + Math.random() ** 2.6 * 0.0095, 2); }
    for (let i = Math.min(5, Math.ceil(power * 3 * this.budget)); i > 0; i--) { const v = (0.4 + Math.random() * 1.6) * Math.min(1.5, power); this.put(3, at.x + dir.x * 0.03 * i, at.y + dir.y * 0.03 * i, at.z + dir.z * 0.03 * i, dir.x * v + (Math.random() - 0.5) * 0.7, dir.y * v + 0.25, dir.z * v + (Math.random() - 0.5) * 0.7, 0.035 + Math.random() * 0.07 * Math.min(1.4, power), 0.3 + Math.random() * 0.3); }
  }
  /** Meat, fat and bone. They tumble, slap down and stay until the reset. */
  chunks(at: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, n: number) {
    if (this.level < 3) return; n = Math.max(1, Math.round(n * (0.4 + 0.6 * this.budget)));
    for (let k = 0; k < n; k++) { const i = this.nextC; this.nextC = (this.nextC + 1) % MAX_C; const c = this.cs[i]!, R = () => Math.random() - 0.5, kind = Math.random(); c.on = true; c.rest = false; c.p.set(at.x + R() * 0.08, at.y + R() * 0.08, at.z + R() * 0.08); c.v.set(dir.x * (0.6 + Math.random() * 1.8) + R() * 2.4, 1 + Math.random() * 2.4, dir.z * (0.6 + Math.random() * 1.8) + R() * 2.4); c.spin.set(R() * 18, R() * 18, R() * 18); c.r = 0.009 + Math.random() ** 1.6 * 0.024; if (kind < 0.7) col.setRGB(0.2 + Math.random() * 0.16, 0.012, 0.016); else if (kind < 0.86) col.setRGB(0.42, 0.045, 0.035); else { col.setRGB(0.5, 0.11, 0.1); c.r *= 0.6; } this.bits.setColorAt(i, col); } this.bits.instanceColor!.needsUpdate = true;
  }
  private setDecal(i: number, x: number, y: number, z: number, sx: number, sz: number, cell: number) { this.cell.setX(i, cell); this.cell.needsUpdate = true; tmp.compose(p3.set(x, y, z), q, s.set(sx, 1, sz)); this.decals.setMatrixAt(i, tmp); this.decals.setColorAt(i, col.setRGB(0.05 + Math.random() * 0.022, 0.0012, 0.0018)); this.decals.instanceMatrix.needsUpdate = true; this.decals.instanceColor!.needsUpdate = true; this.decalCount++; }
  private slot() { const i = this.nextD; this.nextD = (this.nextD + 1) % MAX_D; return i; }
  private lay(turn: number, slope: number) { q.setFromAxisAngle(Y, turn); if (slope) q.premultiply(q2.setFromAxisAngle(X, slope)); }
  /** A trail segment, stretched along the way it was dragged. */
  smear(x: number, y: number, z: number, dx: number, dz: number, len: number, width: number) { if (this.level < 3) return; const i = this.slot(); this.lay(Math.atan2(dx, dz), this.floor(x, z, y)[1]); this.setDecal(i, x, y + 0.004 + (i % 20) * 0.00025, z, width * (1.2 + Math.random() * 0.5), len * 2.4 + 0.08, SMEAR); }
  /** Grows while something keeps bleeding in one place; a new one starts when it moves on. */
  pool(key: string, x: number, y: number, z: number, grow: number) {
    if (this.level < 3) return; let k = this.pools.findIndex((o) => o?.key === key && Math.hypot(o.x - x, o.z - z) < 0.22); if (k < 0) { k = this.nextPool; this.nextPool = (this.nextPool + 1) % MAX_POOL; this.pools[k] = { key, x, y, z, r: 0.1, a: Math.random() * 7 }; }
    const o = this.pools[k]!; o.r = Math.min(1.15, o.r + grow * (1.2 - o.r)); this.lay(o.a, this.floor(o.x, o.z, o.y)[1]); this.setDecal(MAX_D + k, o.x, o.y + 0.0095 + k * 0.0002, o.z, o.r * 1.5, o.r * 1.35, POOL);
  }
  private wall(x: number, y: number, z: number, r: number) { const i = this.slot(), e = 0.006 + (i % 20) * 0.0004, W = ARENA.half, onX = Math.abs(x) > Math.abs(z); s.set(onX ? -Math.sign(x) : 0, 0, onX ? 0 : -Math.sign(z)); q.setFromRotationMatrix(tmp.makeBasis(p3.set(0, -1, 0).cross(s).negate(), s, p3.clone().set(0, -1, 0))); this.setDecal(i, onX ? Math.sign(x) * (W - e) : x, y, onX ? z : Math.sign(z) * (W - e), r * 1.2, r * 1.9, RUN); }
  floorAt(x: number, z: number, y?: number) { return this.floor(x, z, y)[0]; }
  slopeAt(x: number, z: number) { return onStair(x, z) ? RAMP_TILT : 0; }
  /** Molten splash. Not blood, so it shows at every gore level. */
  sparks(at: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, power: number) { const n = Math.round(46 * power * (0.4 + 0.6 * this.budget)); for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, v = 0.6 + Math.random() * 2.4; this.put(2, at.x + Math.cos(a) * 0.2, at.y + 0.05, at.z + Math.sin(a) * 0.2, Math.cos(a) * v + dir.x * 1.2, 2.4 + Math.random() * 4.2 * Math.min(1.3, power), Math.sin(a) * v + dir.z * 1.2, 0.007 + Math.random() ** 2 * 0.024, 0.7 + Math.random() * 0.8); } }
  puff(at: { x: number; y: number; z: number }, power: number) { const n = Math.round(7 * Math.min(1.5, power) * this.budget); for (let i = 0; i < n; i++) this.put(1, at.x + (Math.random() - 0.5) * 0.3, Math.max(0.05, at.y - 0.1), at.z + (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 1.6, Math.random() * 0.7, (Math.random() - 0.5) * 1.6, 0.05 + Math.random() * 0.08, 0.6 + Math.random() * 0.4); }
  splat(x: number, y: number, z: number, size: number, slope = 0) {
    const i = this.slot(); this.lay(Math.random() * 7, slope); this.setDecal(i, x, y + 0.004 + (i % 20) * 0.00025, z, size * (0.8 + Math.random() * 0.5), size, Math.floor(Math.random() * 4));
  }
  /** The surface under a point, and its slope. Things only land on what they were above. */
  private floor(x: number, z: number, y = 9): [number, number] { const h = floorHeight(x, z, y + 0.12); return [h, onStair(x, z) && h > 0.001 ? RAMP_TILT : 0]; }
  update(dt: number) {
    let any = false, hot = false;
    this.ps.forEach((o, i) => {
      if (!o.on) return; any = true; o.life -= dt; const blood = o.kind === 0, spark = o.kind === 2, mist = o.kind === 3; o.vy -= (blood || spark ? 9.8 : mist ? 2.4 : -0.3) * dt; if (spark) { const f = this.floor(o.x, o.z, o.y - o.vy * dt)[0] + 0.01; if (o.y + o.vy * dt < f) { o.vy *= -0.35; o.vx *= 0.6; o.vz *= 0.6; } } else if (!blood) { o.vx *= 1 - 3 * dt; o.vz *= 1 - 3 * dt; } o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt;
      const H = ARENA.half - 0.02; let done = o.life <= 0;
      if (blood) { const [f, sl] = this.floor(o.x, o.z, o.y - o.vy * dt); if (Math.abs(o.x) > H || Math.abs(o.z) > H) { if (this.level === 3 && o.y > 0.05) this.wall(o.x, o.y, o.z, Math.min(0.5, o.r * 60)); done = true; } else if (o.y <= f) { if (o.y > f - 0.3 && !(f < 0.1 && inSteel(o.x, o.z))) { if (o.r > 0.0034 || o.seed < 0.3) this.splat(o.x, f, o.z, Math.min(0.62, 0.05 + o.r * [0, 26, 44, 58][this.level]!), sl); this.onLand('drop', p3.set(o.x, f, o.z), o.r * 90); } done = true; } }
      if (done) o.on = false;
      const r = done ? 0 : blood ? o.r : spark ? o.r * Math.min(1, o.life * 2) : o.r * (mist ? 2.6 - o.life * 2.4 : 2.2 - o.life) * 1.8; if (!done && (mist || o.kind === 1)) { this.puffs.setXY(i, mist ? Math.min(0.75, o.life * 2.2) : Math.min(0.32, o.life * 0.5), o.seed * 6.3 + o.life * 0.8); this.dust.setColorAt(i, mist ? col.setRGB(0.13, 0.004, 0.006) : col.setRGB(0.3, 0.27, 0.23)); } q.identity(); const sp = (blood || spark) && !done ? Math.hypot(o.vx, o.vy, o.vz) : 0; if (sp > 0.5) q.setFromUnitVectors(Y, p3.set(o.vx / sp, o.vy / sp, o.vz / sp)); tmp.compose(p3.set(o.x, o.y, o.z), q, s.set(blood ? r * 0.6 : r, blood || spark ? r * (blood ? 0.6 + sp * 0.9 : 1.1 + sp * 1.1) : r, blood ? r * 0.6 : r)); /* fast drops stretch into streaks */
      this.mine[o.kind]!.setMatrixAt(i, tmp); if (spark) hot = true;
    });
    let moved = false;
    this.cs.forEach((c, i) => {
      if (!c.on || c.rest) return; moved = true; c.v.y -= 9.8 * dt; c.p.addScaledVector(c.v, dt); const H = ARENA.half - 0.05; for (const k of ['x', 'z'] as const) if (Math.abs(c.p[k]) > H) { c.p[k] = Math.sign(c.p[k]) * H; c.v[k] *= -0.3; }
      const f = this.floor(c.p.x, c.p.z, c.p.y - c.v.y * dt)[0] + c.r * 0.5; if (c.p.y < 0.17 && inSteel(c.p.x, c.p.z)) { c.on = false; tmp.makeScale(0, 0, 0); this.bits.setMatrixAt(i, tmp); return; } if (c.p.y <= f) { const hit = -c.v.y; c.p.y = f; this.splat(c.p.x, f - c.r * 0.5, c.p.z, c.r * 4.5); if (hit > 1) { this.onLand('splat', c.p, hit / 9); c.v.set(c.v.x * 0.4, hit * 0.22, c.v.z * 0.4); c.spin.multiplyScalar(0.4); } else c.rest = true; }
      const w = c.spin.length() * dt; if (w > 1e-4 && !c.rest) c.q.premultiply(q2.setFromAxisAngle(p3.copy(c.spin).normalize(), w)); if (c.rest) c.q.setFromAxisAngle(Y, i * 1.7); tmp.compose(c.p, c.q, s.setScalar(c.r)); this.bits.setMatrixAt(i, tmp);
    });
    if (moved) this.bits.instanceMatrix.needsUpdate = true; this.bits.visible = this.cs.some((c) => c.on);
    if (any) { this.drops.instanceMatrix.needsUpdate = true; this.dust.instanceMatrix.needsUpdate = true; this.dust.instanceColor!.needsUpdate = true; this.puffs.needsUpdate = true; this.hot.instanceMatrix.needsUpdate = true; }
    this.hot.visible = hot; this.drops.visible = this.dust.visible = any; this.decals.visible = this.decalCount > 0;
  }
  dispose() { for (const m of [this.drops, this.dust, this.hot, this.decals, this.bits]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); } }
}
