// Visual half of a fighter: one skinned body on the eleven physics parts. Swaps detail levels, lets go of severed limbs, opens wounds, soaks up blood, drives the face.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import type { FighterProfile } from '../content/schema.ts';
import type { Npc } from '../sim/npc.ts';
import { PART_IDS, type PartId, SEAM_CHILD, SEAM_IDS, SEAM_PARENT, type SeamId } from '../sim/rig.ts';

export type Lod = 'far' | 'fight';
const LAYERS = ['body', 'head', 'hair'] as const, BONES = [...PART_IDS, 'footL', 'footR', 'eyeL', 'eyeR'] as const, SEGS: PartId[] = SEAM_IDS.map((s) => SEAM_CHILD[s]);
type Stump = { at: [number, number, number]; dir: [number, number, number] };
interface Layer { near: THREE.BufferGeometry; far: THREE.BufferGeometry; material: THREE.MeshStandardMaterial; names: Record<string, number>; owner: Uint8Array }
interface Template { layers: Partial<Record<(typeof LAYERS)[number], Layer>>; caps: THREE.BufferGeometry; wound: THREE.MeshStandardMaterial; ranges: Record<string, [number, number]>; stumps: Record<string, Stump>; at: THREE.Vector3[]; inverse: THREE.Matrix4[]; profile: FighterProfile }
const BASE = import.meta.env.BASE_URL;
const boneName = (p: FighterProfile, b: string) => (b.startsWith('foot') ? `foot_${b.slice(-1)}` : b.startsWith('eye') ? `eye_${b.slice(-1)}` : p.assets.rigMapping[b]!);

/** Returns every contract violation, so a bad export fails loudly instead of rendering half a fighter. */
export function checkContract(root: THREE.Object3D, p: FighterProfile): string[] {
  const bad: string[] = [], names = new Set<string>(); root.traverse((o) => names.add(o.name));
  for (const b of BONES) if (!names.has(boneName(p, b))) bad.push(`missing bone ${boneName(p, b)}`);
  for (const l of ['skin_body', 'skin_head', 'far_skin_body', 'far_skin_head', 'skin_caps']) { const m = root.getObjectByName(l) as THREE.SkinnedMesh | undefined; if (!m?.isSkinnedMesh) bad.push(`missing skinned mesh ${l}`); else if (l !== 'skin_caps' && !m.geometry.getAttribute('_seg')) bad.push(`${l} has no segments`); }
  const x = (root.userData.caps ? root : root.children.find((c) => c.userData.caps))?.userData as { caps?: Record<string, unknown>; stumps?: Record<string, unknown> } | undefined;
  for (const s of SEAM_IDS) for (const [i, end] of (['body', 'limb'] as const).entries()) { const c = p.assets.caps[s][i]!; if (!x?.caps?.[c]) bad.push(`missing cap ${c}`); if (!x?.stumps?.[`${s}_${end}`]) bad.push(`missing stump ${s}_${end}`); }
  return bad;
}

const NOISE = `float dn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);vec4 h=vec4(0.,1.,57.,58.)+dot(i,vec3(1.,57.,113.));vec4 a=fract(sin(h)*43758.5453),b=fract(sin(h+113.)*43758.5453);vec4 z=mix(a,b,f.z);vec2 y=mix(z.xz,z.yw,f.x);return mix(y.x,y.y,f.y);}`;
/** Blood, bruising and soot ride on one vertex attribute and get their ragged edge from noise fixed to the body, so stains stay put when a limb bends. */
export function goreMaterial(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aGore; varying vec4 vGore; varying vec3 vBind;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGore=aGore; vBind=position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 vGore; varying vec3 vBind; float soak; ${NOISE}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        soak=0.; if(vGore.x+vGore.y+vGore.z>.004){ float g1=dn(vBind*46.)*.6+dn(vBind*170.)*.4;
        diffuseColor.rgb*=mix(vec3(1.),mix(vec3(1.08,.52,.5),vec3(.62,.36,.6),smoothstep(.35,.8,vGore.y*(.5+g1))),clamp(vGore.y*(.5+g1),0.,1.)*.85);
        soak=smoothstep(.0,.13,vGore.x-g1*.62+.02)*step(.01,vGore.x); float thick=smoothstep(.45,1.,vGore.x+g1*.2);
        diffuseColor.rgb=mix(diffuseColor.rgb*mix(vec3(1.),vec3(.75,.42,.4),smoothstep(0.,.35,vGore.x)),mix(vec3(.2,.006,.007),vec3(.075,.001,.003),thick),soak*.94);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.012,.01,.009),clamp(vGore.z*(.6+g1*.8),0.,.95)); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.3,soak*.85);');
  };
  m.customProgramCacheKey = () => 'gore1'; return m;
}

/** Raw meat: fibres and marbling over the flat colours the caps are built with. */
function woundMaterial(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBind;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind=position;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vBind; float mt; ${NOISE}`).replace('#include <color_fragment>', '#include <color_fragment>\nmt=dn(vBind*vec3(210.,90.,210.))*.6+dn(vBind*420.)*.4; diffuseColor.rgb=mix(diffuseColor.rgb*(.35+1.1*mt),vec3(.13,.003,.004),smoothstep(.4,.75,dn(vBind*70.+3.))*.75);').replace('#include <roughnessmap_fragment>', 'float roughnessFactor=.2+.35*mt;'); };
  m.customProgramCacheKey = () => 'wound1'; return m;
}

export class FighterLibrary {
  private t = new Map<string, Template>(); private loader = new GLTFLoader(); private ktx: Promise<KTX2Loader> | null = null; private renderer: THREE.WebGLRenderer;
  constructor(renderer: THREE.WebGLRenderer) { this.renderer = renderer; this.loader.setMeshoptDecoder(MeshoptDecoder); }
  /** The KTX2 transcoder is served from our own origin and only pulled in when an asset declares it. */
  private ensureKtx() { return (this.ktx ??= import('three/examples/jsm/loaders/KTX2Loader.js').then((m) => { const k: KTX2Loader = new m.KTX2Loader().detectSupport(this.renderer).setWorkerLimit(2); this.loader.setKTX2Loader(k); return k; })); }
  async ktx2(path: string) { return (await this.ensureKtx()).loadAsync(BASE + path) as Promise<THREE.Texture>; }
  async glb(path: string): Promise<THREE.Object3D> {
    const r = await fetch(BASE + path); if (!r.ok) throw new Error(`${path}: ${r.status}`); const buf = await r.arrayBuffer();
    const view = new DataView(buf); if (view.getUint32(0, true) !== 0x46546c67) throw new Error(`${path}: not a GLB`);
    const json = new TextDecoder().decode(new Uint8Array(buf, 20, view.getUint32(12, true))); if (json.includes('KHR_texture_basisu')) await this.ensureKtx();
    return (await this.loader.parseAsync(buf, '')).scene;
  }
  async load(p: FighterProfile) {
    const scene = await this.glb(p.assets.fight), bad = checkContract(scene, p); if (bad.length) throw new Error(`${p.id}: ${bad.join(', ')}`);
    scene.updateMatrixWorld(true); const mesh = (n: string) => scene.getObjectByName(n) as THREE.SkinnedMesh | undefined, layers: Template['layers'] = {};
    for (const l of LAYERS) {
      const a = mesh(`skin_${l}`), b = mesh(`far_skin_${l}`); if (!a || !b) continue; const m = goreMaterial(a.material as THREE.MeshStandardMaterial), J = a.geometry.getAttribute('skinIndex'), owner = new Uint8Array(J.count);
      for (let i = 0; i < owner.length; i++) { const j = J.getX(i); owner[i] = j < 11 ? j : j < 13 ? PART_IDS.indexOf(j === 11 ? 'shinL' : 'shinR') : 2; }
      for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.anisotropy = 4; m.envMapIntensity = l === 'head' ? 0.9 : 1; if (m.normalMap) m.normalScale.setScalar(1.15);
      layers[l] = { near: a.geometry, far: b.geometry, material: m, names: a.morphTargetDictionary ?? {}, owner };
    }
    const caps = mesh('skin_caps')!, x = (scene.userData.caps ? scene : scene.children.find((c) => c.userData.caps)!).userData as { caps: Template['ranges']; stumps: Template['stumps'] };
    const at = BONES.map((b) => scene.getObjectByName(boneName(p, b))!.getWorldPosition(new THREE.Vector3()));
    this.t.set(p.id, { layers, caps: caps.geometry, wound: woundMaterial(caps.material as THREE.MeshStandardMaterial), ranges: x.caps, stumps: x.stumps, at, inverse: at.map((v) => new THREE.Matrix4().makeTranslation(-v.x, -v.y, -v.z)), profile: p });
  }
  get(id: string) { return this.t.get(id)!; }
}

/** The bone a vertex of segment `seg` should follow in place of `bone`, once every open seam between the two has let go. */
function hold(seg: PartId | 'core', bone: PartId, open: ReadonlySet<SeamId>): PartId {
  const seam = (p: PartId) => SEAM_IDS[SEGS.indexOf(p)], up = (p: PartId): PartId[] => { const out = [p]; for (let s = seam(p); s; s = seam(out[out.length - 1]!)) out.push(SEAM_PARENT[s]); return out; };
  const down = up(bone); let cur: PartId | null = seg === 'core' ? null : seg;
  while (cur && !down.includes(cur)) { const s = seam(cur); if (!s) break; if (open.has(s)) return cur; cur = SEAM_PARENT[s]; }
  let i = cur && down.includes(cur) ? down.indexOf(cur) : down.length - 1; for (; i > 0; i--) { const s = seam(down[i - 1]!)!; if (open.has(s)) return down[i]!; }
  return bone;
}

const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), va = new THREE.Vector3(), vb = new THREE.Vector3(), eul = new THREE.Euler();
interface Skin { near: THREE.SkinnedMesh; far: THREE.SkinnedMesh; layer: Layer; gore: THREE.BufferAttribute; index: THREE.BufferAttribute; seg: THREE.BufferAttribute | THREE.InterleavedBufferAttribute }

export class FighterView {
  root = new THREE.Group(); npc: Npc; private t: Template;
  private groups = {} as Record<PartId, THREE.Bone>; private feet: { bone: THREE.Bone; part: PartId }[] = []; private eyes: THREE.Bone[] = [];
  private skins: Skin[] = []; private wounds: THREE.SkinnedMesh; private mats: THREE.MeshStandardMaterial[] = []; private bodyLod: Lod = 'fight'; private open = new Set<SeamId>();
  private blink = Math.random() * 4; private f = { jaw: 0, lid: 0, angry: 0, pain: 0, smile: 0 }; private glow = 0; private stains = 0;

  constructor(npc: Npc, lib: FighterLibrary) {
    this.npc = npc; const t = (this.t = lib.get(npc.profile.id)), bones: THREE.Bone[] = [];
    BONES.forEach((b, i) => {
      const o = new THREE.Bone(), up = b.startsWith('foot') ? (`shin${b.slice(-1)}` as PartId) : b.startsWith('eye') ? 'head' : null; o.name = `part_${b}`; bones.push(o); o.position.copy(t.at[i]!);
      if (up) { o.position.sub(t.at[PART_IDS.indexOf(up)]!); this.groups[up].add(o); if (b.startsWith('foot')) this.feet.push({ bone: o, part: up }); else this.eyes.push(o); } else { this.groups[b as PartId] = o; this.root.add(o); }
    });
    const skeleton = new THREE.Skeleton(bones, t.inverse), I = new THREE.Matrix4();
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, name: string) => { const s = new THREE.SkinnedMesh(g, m); s.name = name; s.bind(skeleton, I); s.frustumCulled = false; s.castShadow = true; this.root.add(s); return s; };
    for (const l of LAYERS) {
      const layer = t.layers[l]; if (!layer) continue; const n = layer.near.getAttribute('position').count, gore = new THREE.BufferAttribute(new Uint8Array(n * 4), 4, true), index = (layer.near.getAttribute('skinIndex') as THREE.BufferAttribute).clone(); gore.setUsage(THREE.DynamicDrawUsage);
      // Everything but the blood and the bone bindings is shared between clones of the same fighter.
      const own = (src: THREE.BufferGeometry) => { const g = new THREE.BufferGeometry(); g.setIndex(src.index); for (const [k, a] of Object.entries(src.attributes)) if (k !== '_seg') g.setAttribute(k, k === 'skinIndex' ? index : a); g.setAttribute('aGore', gore); if (src.morphAttributes.position) { g.morphAttributes = src.morphAttributes; g.morphTargetsRelative = src.morphTargetsRelative; } return g; };
      const m = goreMaterial(layer.material.clone() as THREE.MeshStandardMaterial); this.mats.push(m); const near = mesh(own(layer.near), m, `skin_${l}`), far = mesh(own(layer.far), m, `far_${l}`); near.receiveShadow = true; far.visible = false; this.skins.push({ near, far, layer, gore, index, seg: layer.near.getAttribute('_seg') });
    }
    const g = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(t.caps.attributes)) g.setAttribute(k, a); this.wounds = mesh(g, t.wound, 'wounds'); this.wounds.visible = false;
  }

  /** Pick detail from projected size, with a dead band so it never flickers. Purely visual: poses, wounds and colliders are untouched. */
  updateLod(px: (at: THREE.Vector3, metres: number) => number, bias: number) {
    const lo = 130 * bias; let h = px(this.groups.chest.position, 1.8); if (this.open.size) for (const s of this.open) h = Math.max(h, px(this.groups[SEAM_CHILD[s]].position, 1.8) * 0.8);
    const next: Lod = this.bodyLod === 'far' ? (h > lo * 1.25 ? 'fight' : 'far') : h < lo ? 'far' : 'fight'; if (next === this.bodyLod) return;
    this.bodyLod = next; for (const s of this.skins) { s.near.visible = next === 'fight'; s.far.visible = next === 'far'; }
  }
  get lod() { return this.bodyLod; }
  partGroup(id: PartId): THREE.Object3D { return this.groups[id]; }
  /** Names of the wound faces on show. */
  get openCaps() { return [...this.open].flatMap((s) => this.npc.profile.assets.caps[s]); }

  /** Once a limb is off, every vertex along the cut has to belong to its own side or the skin would stretch across the room. */
  private syncSeams() {
    let dirty = false; for (const s of SEAM_IDS) if (!this.npc.rag.joints.has(s) !== this.open.has(s)) { if (this.open.has(s)) this.open.delete(s); else this.open.add(s); dirty = true; } if (!dirty) return;
    const map = (['core', ...SEGS] as const).map((seg) => BONES.map((b, i) => { const part = i < 11 ? (b as PartId) : b.startsWith('foot') ? (`shin${b.slice(-1)}` as PartId) : 'head', h = hold(seg, part, this.open); return h === part ? i : PART_IDS.indexOf(h); }));
    for (const s of this.skins) { const src = s.layer.near.getAttribute('skinIndex') as THREE.BufferAttribute, a = src.array, b = s.index.array; for (let i = 0, n = src.count; i < n; i++) { const m = map[s.seg.getX(i)]!; for (let k = 0; k < 4; k++) b[i * 4 + k] = m[a[i * 4 + k]!]!; } s.index.needsUpdate = true; }
    const idx = this.t.caps.index!.array, list: number[] = []; for (const c of this.openCaps) { const [from, n] = this.t.ranges[c]!; for (let i = 0; i < n; i++) list.push(idx[from + i]!); }
    this.wounds.geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(list), 1)); this.wounds.visible = list.length > 0;
  }

  sync(alpha: number, dt: number, mood: { anger: number; talking: boolean; look: THREE.Vector3 | null; selected: boolean }) {
    const n = this.npc;
    for (const id of PART_IDS) {
      const p = n.rag.parts[id], g = this.groups[id], t = p.body.translation(), r = p.body.rotation(); g.visible = p.body.isEnabled(); g.scale.setScalar(g.visible ? 1 : 0);
      g.position.set(p.prev.p.x, p.prev.p.y, p.prev.p.z).lerp(va.set(t.x, t.y, t.z), alpha);
      g.quaternion.set(p.prev.q.x, p.prev.q.y, p.prev.q.z, p.prev.q.w).slerp(qa.set(r.x, r.y, r.z, r.w), alpha);
    }
    this.syncSeams();
    // Boots level themselves to the floor while standing; there is no ankle body.
    for (const f of this.feet) {
      const g = this.groups[f.part]; let want = qb.setFromEuler(eul.set(0.35, 0, 0));
      if (n.upright && n.rag.has(f.part)) { const fw = va.set(0, 0, 1).applyQuaternion(g.quaternion); const lift = Math.min(1, Math.max(0, (g.position.y - n.groundY - 0.32) * 4)); want = qa.copy(g.quaternion).invert().multiply(qb.setFromEuler(eul.set(lift * 0.5, Math.atan2(fw.x, fw.z), 0))); }
      f.bone.quaternion.slerp(want, Math.min(1, dt * 18));
    }
    this.face(dt, mood);
    this.glow += ((mood.selected ? 1 : 0) - this.glow) * Math.min(1, dt * 12);
    for (const m of this.mats) { m.emissive.setRGB(1, 0.62, 0.1); m.emissiveIntensity = this.glow * 0.012; }
  }
  private face(dt: number, mood: { anger: number; talking: boolean; look: THREE.Vector3 | null }) {
    const n = this.npc, hurt = Math.max(0, 1 - n.hitT / 0.7), k = Math.min(1, dt * 14), out = !n.conscious, f = this.f, held = n.state === 'held';
    this.blink -= dt; if (this.blink < -0.12) this.blink = 1.5 + Math.random() * 4;
    const talk = mood.talking ? 0.2 + 0.8 * Math.abs(Math.sin(n.stateT * 17) * Math.sin(n.stateT * 7.3 + 1)) : 0, rage = Math.max(mood.anger, n.rival ? 0.35 : 0), go = (key: keyof typeof f, to: number, s = k) => { f[key] += (to - f[key]) * s; };
    go('jaw', out ? 0.5 : Math.max(talk, hurt * 0.9, held ? 0.75 : 0, n.state === 'strike' ? 0.5 : 0));
    go('lid', n.state === 'dead' ? 0.42 : n.state === 'ko' ? 1 : this.blink < 0 ? 1 : hurt * 0.35, Math.min(1, dt * 26));
    go('angry', out ? 0 : held ? 0.1 : Math.min(1, rage * 1.15) * (1 - hurt * 0.6)); go('pain', out ? 0.12 : Math.max(hurt, held ? 0.45 : 0)); go('smile', !out && n.state === 'celebrate' ? 1 : !out && rage < 0.12 && !held ? 0.15 : 0);
    let ex = 0, ey = 0; if (mood.look && !out) { const h = this.groups.head, d = vb.copy(mood.look).sub(h.position).applyQuaternion(qa.copy(h.quaternion).invert()).normalize(); if (d.z > 0) { ey = Math.max(-0.42, Math.min(0.42, Math.atan2(d.x, d.z))); ex = Math.max(-0.25, Math.min(0.25, -Math.asin(d.y))); } }
    for (const e of this.eyes) e.rotation.set(n.state === 'dead' ? -0.4 : ex, ey, 0);
    if (this.bodyLod === 'far') return;
    for (const s of this.skins) { const w = s.near.morphTargetInfluences, d = s.layer.names; if (!w?.length) continue; w[d.jaw!] = f.jaw * 1.55; w[d.blink!] = Math.min(1, f.lid); w[d.angry!] = f.angry * 1.25; w[d.pain!] = f.pain * 1.2 * (1 - f.lid * 0.5); w[d.smile!] = f.smile; }
  }

  /** Localised blood, bruising (`kind` 1) or soot (2), soaked into this fighter's own skin and clothes on every detail level. */
  stain(part: PartId, world: { x: number; y: number; z: number }, r: number, kind: 0 | 1 | 2 = 0, strength = 1) {
    if (this.stains >= 220) return; this.stains++; const g = this.groups[part], pi = PART_IDS.indexOf(part), c = this.t.at[pi]!;
    const at = va.set(world.x, world.y, world.z).sub(g.position).applyQuaternion(qa.copy(g.quaternion).invert()), L = at.length(); if (L > 0.26) at.multiplyScalar(0.26 / L); at.add(c);
    const R = r * 1.35;
    for (const s of this.skins) {
      const P = s.near.geometry.getAttribute('position').array, a = s.gore.array as Uint8Array, own = s.layer.owner; let hit = false;
      for (let i = 0, n = own.length; i < n; i++) { if (own[i] !== pi) continue; const x = P[i * 3]! - at.x, y = (P[i * 3 + 1]! - at.y) * 0.7, z = P[i * 3 + 2]! - at.z, d = Math.sqrt(x * x + y * y + z * z) / R; if (d > 1) continue; const q = i * 4 + kind; a[q] = Math.min(255, a[q]! + (1 - d) * 330 * strength); hit = true; }
      if (hit) s.gore.needsUpdate = true;
    }
  }
  /** World position and direction of an open seam, for blood that follows the stump. */
  stump(seam: SeamId, end: 'body' | 'limb', out: THREE.Vector3, dir: THREE.Vector3) {
    const g = this.groups[end === 'body' ? SEAM_PARENT[seam] : SEAM_CHILD[seam]], s = this.t.stumps[`${seam}_${end}`]; if (!s) return false;
    out.set(...s.at).applyQuaternion(g.quaternion).add(g.position); dir.set(...s.dir).applyQuaternion(g.quaternion); return true;
  }
  /** Hand this body to a new fighter of the same profile: clean skin, whole limbs. Everything on the graphics card stays put. */
  reuse(npc: Npc) { this.npc = npc; if (this.stains) for (const s of this.skins) { (s.gore.array as Uint8Array).fill(0); s.gore.needsUpdate = true; } this.stains = 0; this.glow = 0; this.blink = Math.random() * 4; this.f = { jaw: 0, lid: 0, angry: 0, pain: 0, smile: 0 }; }
  /** Show one detail level regardless of distance, with the wounds out. For warming up the graphics card. */
  pose(lod: Lod) { this.bodyLod = lod; for (const s of this.skins) { s.near.visible = lod === 'fight'; s.far.visible = lod === 'far'; } }
  dispose() {
    // Clones share most of their buffers, and disposing a geometry frees every buffer it can see. Let go of the shared ones first.
    const drop = (g: THREE.BufferGeometry, own: string[]) => { g.setIndex(null); for (const k of Object.keys(g.attributes)) if (!own.includes(k)) g.deleteAttribute(k); g.dispose(); };
    this.root.removeFromParent(); for (const s of this.skins) { drop(s.near.geometry, ['aGore', 'skinIndex']); drop(s.far.geometry, []); } drop(this.wounds.geometry, []); this.skins[0]?.near.skeleton.dispose(); this.mats.forEach((m) => m.dispose()); }
}
