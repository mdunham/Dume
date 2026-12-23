// Visual half of a fighter: loads the GLB contract, follows physics bodies, swaps LODs, opens caps, drives the face.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import type { FighterProfile } from '../content/schema.ts';
import type { Npc } from '../sim/npc.ts';
import { PART_IDS, type PartId, SEAM_CHILD, SEAM_IDS, SEAM_PARENT } from '../sim/rig.ts';

export type Lod = 'far' | 'fight' | 'closeup';
type Template = { fight: THREE.Object3D; far: THREE.Object3D | null; closeup: THREE.Object3D | null; closeupState: 'idle' | 'loading' | 'ready' | 'failed' | 'broken'; profile: FighterProfile };
const BASE = import.meta.env.BASE_URL;

/** Returns every contract violation, so a bad export fails loudly instead of rendering half a fighter. */
export function checkContract(root: THREE.Object3D, p: FighterProfile, prefix = ''): string[] {
  const names = new Set<string>(); root.traverse((o) => names.add(o.name)); const bad: string[] = [];
  for (const id of PART_IDS) if (!names.has(prefix + p.assets.rigMapping[id]!)) bad.push(`missing part node ${prefix}${p.assets.rigMapping[id]}`);
  for (const s of SEAM_IDS) for (const c of p.assets.caps[s]) if (!names.has(prefix + c)) bad.push(`missing cap node ${prefix}${c}`);
  // Names alone aren't enough: every part has to hold something drawable, or the renderer finds out mid-fight.
  if (!bad.length) for (const id of PART_IDS) { const n = prefix + p.assets.rigMapping[id]!, sk = skin(root.getObjectByName(n)!, prefix); if (!sk.length) bad.push(`part ${n} has no mesh`); for (const m of sk) { if (!m.geometry.getAttribute('position')?.count) bad.push(`part ${n} has an empty mesh`); if (Array.isArray(m.material)) bad.push(`part ${n} uses a material list`); } }
  return bad;
}
const SPECIAL = /^(foot_|face_|cap_)/;
/** The body surface of a part. An export with several materials arrives as a group of meshes, a simple one as a single mesh. */
export function skin(node: THREE.Object3D, prefix = ''): THREE.Mesh[] {
  const out: THREE.Mesh[] = [], walk = (o: THREE.Object3D) => { if (o !== node && SPECIAL.test(o.name.slice(prefix.length))) return; if (o instanceof THREE.Mesh) out.push(o); o.children.forEach(walk); };
  walk(node); return out;
}
const free = (o: THREE.Object3D) => o.traverse((x) => { if (x instanceof THREE.Mesh) { x.geometry.dispose(); for (const m of [x.material].flat()) m.dispose(); } });

export class FighterLibrary {
  private t = new Map<string, Template>(); private loader = new GLTFLoader(); private ktx: Promise<void> | null = null;
  private renderer: THREE.WebGLRenderer;
  constructor(renderer: THREE.WebGLRenderer) { this.renderer = renderer; this.loader.setMeshoptDecoder(MeshoptDecoder); }
  /** The KTX2 transcoder is served from our own origin and only pulled in when a roster asset declares it. */
  private ensureKtx() { return (this.ktx ??= import('three/examples/jsm/loaders/KTX2Loader.js').then((m) => { const k: KTX2Loader = new m.KTX2Loader().detectSupport(this.renderer); this.loader.setKTX2Loader(k); })); }
  private async glb(path: string): Promise<THREE.Object3D> {
    const r = await fetch(BASE + path); if (!r.ok) throw new Error(`${path}: ${r.status}`); const buf = await r.arrayBuffer();
    const view = new DataView(buf); if (view.getUint32(0, true) !== 0x46546c67) throw new Error(`${path}: not a GLB`);
    const json = new TextDecoder().decode(new Uint8Array(buf, 20, view.getUint32(12, true))); if (json.includes('KHR_texture_basisu')) await this.ensureKtx();
    return (await this.loader.parseAsync(buf, '')).scene;
  }
  async load(p: FighterProfile) {
    const scene = await this.glb(p.assets.fight);
    const far = scene.getObjectByName(`far_${p.id}`) ?? null; const bad = [...checkContract(scene, p), ...(far ? checkContract(far, p, 'far_') : [])];
    if (bad.length) throw new Error(`${p.id}: ${bad.join(', ')}`);
    this.t.set(p.id, { fight: scene.getObjectByName(p.id) ?? scene, far, closeup: null, closeupState: 'idle', profile: p });
  }
  /** Optional. Failure is remembered and the fight model simply stays on screen. */
  wantCloseup(id: string) {
    const t = this.t.get(id); if (!t || t.closeupState !== 'idle' || !t.profile.assets.closeup) return;
    t.closeupState = 'loading';
    this.glb(t.profile.assets.closeup).then((s) => { const bad = checkContract(s, t.profile); if (bad.length) { console.warn(`${id} close-up ignored: ${bad.join(', ')}`); free(s); t.closeupState = 'broken'; return; } t.closeup = s; t.closeupState = 'ready'; }).catch(() => { t.closeupState = 'failed'; setTimeout(() => { if (t.closeupState === 'failed') t.closeupState = 'idle'; }, 30000); });
  }
  /** A model that loads but can't be used is dropped for good. Retrying wouldn't change it. */
  reject(id: string, why: unknown) { const t = this.t.get(id)!; console.warn(`${id} close-up ignored:`, why); if (t.closeup) free(t.closeup); t.closeup = null; t.closeupState = 'broken'; }
  get(id: string) { return this.t.get(id)!; }
}

interface Level { seg: Record<PartId, THREE.Object3D>; skin: Record<PartId, THREE.Mesh[]>; feet: { mesh: THREE.Object3D; part: PartId }[]; face: Record<string, THREE.Object3D[]> }
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), va = new THREE.Vector3(), vb = new THREE.Vector3(), eul = new THREE.Euler();

export class FighterView {
  root = new THREE.Group(); npc: Npc; private lib: FighterLibrary;
  private groups = {} as Record<PartId, THREE.Group>; private levels: Partial<Record<Lod, Level>> = {};
  private lodOf = {} as Record<PartId, Lod>; private bodyLod: Lod = 'fight';
  private mats: THREE.MeshStandardMaterial[] = []; private matMap = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  private caps = new Map<string, THREE.Object3D[]>();
  private blink = Math.random() * 4; private mouth = 0; private browA = 0; private lid = 0; private glow = 0;
  private stains: { part: PartId; at: THREE.Vector3; r: number; seed: number }[] = []; private painted = new Set<THREE.Mesh>();

  constructor(npc: Npc, lib: FighterLibrary) {
    this.npc = npc; this.lib = lib; const t = lib.get(npc.profile.id);
    for (const id of PART_IDS) { this.groups[id] = new THREE.Group(); this.groups[id].name = `part_${id}`; this.root.add(this.groups[id]); this.lodOf[id] = 'fight'; }
    this.addLevel('fight', t.fight, ''); if (t.far) this.addLevel('far', t.far, 'far_');
    this.show();
  }
  private addLevel(lod: Lod, src: THREE.Object3D, prefix: string) {
    const c = src.clone(true), lv: Level = { seg: {} as Level['seg'], skin: {} as Level['skin'], feet: [], face: {} }, caps: [string, THREE.Object3D][] = [], map = this.npc.profile.assets.rigMapping;
    for (const id of PART_IDS) { const m = c.getObjectByName(prefix + map[id]); if (!m) throw new Error(`no ${prefix}${map[id]}`); lv.seg[id] = m; lv.skin[id] = skin(m, prefix); }
    for (const id of PART_IDS) {
      const m = lv.seg[id]; m.position.set(0, 0, 0); m.quaternion.identity();
      m.traverse((o) => {
        if (o instanceof THREE.Mesh) { o.castShadow = lod !== 'far' || !o.name.includes('face'); if (/face_|cap_/.test(o.name)) o.castShadow = false; o.receiveShadow = lod !== 'far'; o.frustumCulled = true; let k = this.matMap.get(o.material); if (!k) { k = (o.material as THREE.MeshStandardMaterial).clone() as THREE.MeshStandardMaterial; this.matMap.set(o.material, k); this.mats.push(k); } o.material = k; }
        const n = o.name.slice(prefix.length);
        if (n.startsWith('foot_')) lv.feet.push({ mesh: o, part: id });
        else if (n.startsWith('face_')) (lv.face[n.slice(5)] ??= []).push(o);
        else if (n.startsWith('cap_')) { caps.push([n, o]); o.visible = false; }
      });
    }
    for (const x of this.stains) for (const m of lv.skin[x.part]) this.paint(m, x);
    // Nothing above touched the fighter on screen, so a model that fails half way leaves it as it was.
    for (const id of PART_IDS) this.groups[id].add(lv.seg[id]);
    for (const [n, o] of caps) this.caps.set(n, [...(this.caps.get(n) ?? []), o]);
    this.levels[lod] = lv;
  }
  private show() { for (const id of PART_IDS) for (const lod of ['far', 'fight', 'closeup'] as const) { const m = this.levels[lod]?.seg[id]; if (m) m.visible = lod === this.lodOf[id]; } }

  /** Pick detail from projected size, with a dead band so it never flickers. Purely visual: poses, caps and colliders are untouched. */
  updateLod(px: (at: THREE.Vector3, metres: number) => number, allow: 'body' | readonly PartId[] | null, bias: number) {
    const pick = (h: number, cur: Lod, allowCloseup: boolean): Lod => {
      const hi = 760 * bias, lo = 120 * bias;
      if (cur === 'closeup') { if (h > hi * 0.82 && allowCloseup) return 'closeup'; } else if (h > hi && allowCloseup) { this.lib.wantCloseup(this.npc.profile.id); if (this.ensureCloseup()) return 'closeup'; }
      if (!this.levels.far) return 'fight';
      if (cur === 'far') return h > lo * 1.25 ? 'fight' : 'far';
      return h < lo ? 'far' : 'fight';
    };
    const was = this.bodyLod; this.bodyLod = pick(px(this.groups.chest.position, 1.8), was, allow === 'body');
    let dirty = was !== this.bodyLod;
    for (const id of PART_IDS) { const next = this.npc.rag.has(id) ? this.bodyLod : pick(px(this.groups[id].position, 1.8), this.lodOf[id], Array.isArray(allow) && allow.includes(id)); if (next !== this.lodOf[id] && this.levels[next]) { this.lodOf[id] = next; dirty = true; } }
    if (dirty) this.show();
  }
  private ensureCloseup() { if (this.levels.closeup) return true; const t = this.lib.get(this.npc.profile.id); if (!t.closeup) return false; try { this.addLevel('closeup', t.closeup, ''); } catch (e) { this.lib.reject(this.npc.profile.id, e); return false; } this.syncCaps(); this.show(); return true; }
  get lod() { return this.bodyLod; }
  get closeupState() { return this.lib.get(this.npc.profile.id).closeupState; }
  partGroup(id: PartId) { return this.groups[id]; }

  private syncCaps() { for (const s of SEAM_IDS) { const open = !this.npc.rag.joints.has(s), [b, l] = this.npc.profile.assets.caps[s]; for (const o of this.caps.get(b) ?? []) o.visible = open; for (const o of this.caps.get(l) ?? []) o.visible = open; } }

  sync(alpha: number, dt: number, mood: { anger: number; talking: boolean; look: THREE.Vector3 | null; selected: boolean }) {
    const n = this.npc;
    for (const id of PART_IDS) {
      const p = n.rag.parts[id], g = this.groups[id], t = p.body.translation(), r = p.body.rotation(); g.visible = p.body.isEnabled();
      g.position.set(p.prev.p.x, p.prev.p.y, p.prev.p.z).lerp(va.set(t.x, t.y, t.z), alpha);
      g.quaternion.set(p.prev.q.x, p.prev.q.y, p.prev.q.z, p.prev.q.w).slerp(qa.set(r.x, r.y, r.z, r.w), alpha);
    }
    this.syncCaps();
    // Boots level themselves to the floor while standing; there is no ankle body.
    for (const lv of Object.values(this.levels)) for (const f of lv!.feet) {
      const g = this.groups[f.part]; let want = qb.setFromEuler(eul.set(0.35, 0, 0));
      if (n.upright && n.rag.has(f.part)) { const fw = va.set(0, 0, 1).applyQuaternion(g.quaternion); const lift = Math.min(1, Math.max(0, (g.position.y - n.groundY - 0.32) * 4)); want = qa.copy(g.quaternion).invert().multiply(qb.setFromEuler(eul.set(lift * 0.5, Math.atan2(fw.x, fw.z), 0))); }
      f.mesh.quaternion.slerp(want, Math.min(1, dt * 18));
    }
    this.face(dt, mood);
    this.glow += ((mood.selected ? 1 : 0) - this.glow) * Math.min(1, dt * 12);
    for (const m of this.mats) if (m.emissive) { m.emissive.setRGB(1, 0.62, 0.1); m.emissiveIntensity = this.glow * 0.018; }
  }
  private face(dt: number, mood: { anger: number; talking: boolean; look: THREE.Vector3 | null }) {
    const n = this.npc, hurt = Math.max(0, 1 - n.hitT / 0.7), k = Math.min(1, dt * 14), out = !n.conscious;
    this.blink -= dt; if (this.blink < -0.12) this.blink = 1.5 + Math.random() * 4;
    const talk = mood.talking ? 0.35 + 0.65 * Math.abs(Math.sin(n.stateT * 17) * Math.sin(n.stateT * 7.3 + 1)) : 0;
    const wantMouth = out ? 0.45 : Math.max(talk, hurt * 0.95, n.state === 'held' ? 0.7 : 0, n.state === 'strike' ? 0.4 : 0.03);
    const wantLid = n.state === 'dead' ? 0.35 : n.state === 'ko' ? 1.45 : this.blink < 0 ? 1.4 : -0.42 + mood.anger * 0.42 + hurt * 0.9 - (n.state === 'held' ? 0.3 : 0);
    const wantBrow = out ? -0.1 : Math.max(mood.anger, n.rival ? 0.35 : 0) - (n.state === 'held' ? 0.9 : 0);
    this.mouth += (wantMouth - this.mouth) * k; this.lid += (wantLid - this.lid) * Math.min(1, dt * 24); this.browA += (wantBrow - this.browA) * k;
    let ex = 0, ey = 0; if (mood.look && !out) { const h = this.groups.head, d = vb.copy(mood.look).sub(h.position).applyQuaternion(qa.copy(h.quaternion).invert()).normalize(); if (d.z > 0) { ey = Math.max(-0.4, Math.min(0.4, Math.atan2(d.x, d.z))); ex = Math.max(-0.25, Math.min(0.25, -Math.asin(d.y))); } }
    for (const lv of Object.values(this.levels)) {
      const f = lv!.face;
      for (const o of f.mouth ?? []) { o.scale.set(1.05 - this.mouth * 0.25, 0.09 + this.mouth * 0.95, 1); }
      for (const [side, s] of [['L', 1], ['R', -1]] as const) {
        for (const o of f[`lid${side}`] ?? []) o.rotation.set(this.lid, 0, 0);
        for (const o of f[`eye${side}`] ?? []) o.rotation.set(n.state === 'dead' ? -0.35 : ex, ey, 0);
        for (const o of f[`brow${side}`] ?? []) { o.userData.y ??= o.position.y; o.position.y = o.userData.y - Math.max(0, this.browA) * 0.0065 + Math.max(0, -this.browA) * 0.008; o.rotation.z = s * this.browA * 0.42; }
      }
    }
  }
  /** Localised blood: painted into this instance's vertex colours, on every loaded LOD, so it survives a detail switch. */
  stain(part: PartId, world: { x: number; y: number; z: number }, r: number) {
    if (this.stains.length >= 26) return; const g = this.groups[part];
    const at = new THREE.Vector3(world.x, world.y, world.z).sub(g.position).applyQuaternion(qa.copy(g.quaternion).invert()); const L = at.length(); if (L > 0.26) at.multiplyScalar(0.26 / L);
    const s = { part, at, r, seed: Math.random() * 9 }; this.stains.push(s); for (const lv of Object.values(this.levels)) for (const m of lv!.skin[part]) this.paint(m, s);
  }
  private paint(mesh: THREE.Mesh, s: { at: THREE.Vector3; r: number; seed: number }) {
    const src = mesh.geometry, col = src.getAttribute('color'); if (!col) return;
    if (!this.painted.has(mesh)) { const g = new THREE.BufferGeometry(); g.setIndex(src.index); for (const [k, a] of Object.entries(src.attributes)) g.setAttribute(k, k === 'color' ? (a as THREE.BufferAttribute).clone() : a); g.boundingSphere = src.boundingSphere; g.boundingBox = src.boundingBox; mesh.geometry = g; this.painted.add(mesh); }
    const c = mesh.geometry.getAttribute('color') as THREE.BufferAttribute, p = mesh.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) { const x = p.getX(i) - s.at.x, y = p.getY(i) - s.at.y, z = p.getZ(i) - s.at.z; const d = Math.hypot(x, y * 0.7, z) / (s.r * (0.75 + 0.35 * Math.sin(y * 90 + s.seed) * Math.sin(x * 70 + s.seed * 2))); if (d > 1) continue; const k = Math.min(0.9, (1 - d) * 1.9); c.setXYZ(i, c.getX(i) * (1 - k) + 0.13 * k, c.getY(i) * (1 - k) + 0.003 * k, c.getZ(i) * (1 - k) + 0.005 * k); }
    c.needsUpdate = true;
  }
  /** World position and direction of an open seam, for blood that follows the stump. */
  stump(seam: (typeof SEAM_IDS)[number], end: 'body' | 'limb', out: THREE.Vector3, dir: THREE.Vector3) {
    const part = end === 'body' ? SEAM_PARENT[seam] : SEAM_CHILD[seam], g = this.groups[part], o = this.caps.get(`cap_${seam}_${end}`)?.[0]; if (!o) return false;
    out.copy(o.position).applyQuaternion(g.quaternion).add(g.position); dir.set(0, end === 'body' ? -1 : 1, 0); if (end === 'body' && seam.startsWith('shoulder')) dir.set(seam.endsWith('L') ? 1 : -1, -0.2, 0); dir.applyQuaternion(g.quaternion); return true;
  }
  dispose() { this.root.removeFromParent(); this.mats.forEach((m) => m.dispose()); for (const m of this.painted) m.geometry.dispose(); this.painted.clear(); }
}
