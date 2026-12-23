// Draws the dog: a skinned German Shepherd hung on two physics bodies, with a neck that splits the difference and legs worked out from where the paws ought to be.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Dog } from '../sim/dog.ts';
import { type FighterLibrary, goreMaterial } from './fighter.ts';

const v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), k = new THREE.Vector3(), h = new THREE.Vector3(), w = new THREE.Vector3(), q = new THREE.Quaternion(), iq = new THREE.Quaternion(), yq = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
/** Leg order, gait offset, and the height of the back at rest. */
const LEGS = [['fR', 0], ['fL', 0.14], ['hR', 0.52], ['hL', 0.66]] as const, STAND = 0.47;
let model: { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial; names: string[]; at: THREE.Vector3[]; inverse: THREE.Matrix4[] } | null = null;
export async function loadDog(lib: FighterLibrary) {
  const scene = await lib.glb('assets/dog/dog.glb'), m = scene.getObjectByName('dog_skin') as THREE.SkinnedMesh | undefined; if (!m?.isSkinnedMesh) throw new Error('dog.glb has no skinned mesh');
  scene.updateMatrixWorld(true); const at = m.skeleton.bones.map((o) => o.getWorldPosition(new THREE.Vector3())), mat = m.material as THREE.MeshStandardMaterial; mat.roughness = 0.82; if (mat.map) mat.map.anisotropy = 4;
  model = { geo: m.geometry, mat: goreMaterial(mat), names: m.skeleton.bones.map((o) => o.name), at, inverse: at.map((p) => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z)) };
}
/** Spiked collar, because of course. */
function collar() {
  const tint = (g: THREE.BufferGeometry, c: string) => { const n = g.getAttribute('position').count, o = new Float32Array(n * 3), x = new THREE.Color(c); for (let i = 0; i < n; i++) o.set([x.r, x.g, x.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(o, 3)); g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; };
  const out = [tint(new THREE.CylinderGeometry(0.1, 0.108, 0.03, 28, 1, true), '#3a0d0a')]; for (let i = 0; i < 12; i++) { const r = (i / 12) * Math.PI * 2; out.push(tint(new THREE.ConeGeometry(0.006, 0.02, 7).rotateZ(-Math.PI / 2).translate(0.112, 0, 0).rotateY(r), '#b9bec2')); }
  const m = new THREE.Mesh(mergeGeometries(out)!, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.35, side: THREE.DoubleSide })); m.castShadow = true; return m;
}

export class DogView {
  root = new THREE.Group(); private bones: Record<string, THREE.Bone> = {}; private bind: Record<string, THREE.Vector3> = {}; private mesh: THREE.SkinnedMesh; private wet: THREE.BufferAttribute; private muzzle: Float32Array; private wetness = -1; private phase = 0; private open = 0; private t = 0; private lift = [0, 0, 0, 0];
  private legs: { up: number; low: number; foot: THREE.Vector3; d: [THREE.Vector3, THREE.Vector3, THREE.Vector3] }[];
  constructor() {
    if (!model) throw new Error('dog model not loaded'); const { names, at, geo, mat, inverse } = model, list = names.map((n, i) => { const o = new THREE.Bone(); o.name = n; this.bones[n] = o; this.bind[n] = at[i]!; return o; }), B = this.bones, T = this.bind;
    const up = (n: string) => (n === 'torso' || n === 'neck' || n === 'head' ? null : n === 'jaw' || n.startsWith('ear') ? 'head' : n === 'tail0' ? 'rear' : n.startsWith('tail') ? `tail${+n[4]! - 1}` : 'torso');
    names.forEach((n) => { const p = up(n); if (p) { B[n]!.position.copy(T[n]!).sub(T[p]!); B[p]!.add(B[n]!); } else this.root.add(B[n]!); });
    const g = new THREE.BufferGeometry(); g.setIndex(geo.index); for (const [n, x] of Object.entries(geo.attributes)) if (n !== '_seg') g.setAttribute(n, x); const P = geo.getAttribute('position'), c = P.count; this.wet = new THREE.BufferAttribute(new Uint8Array(c * 4), 4, true); g.setAttribute('aGore', this.wet);
    this.muzzle = Float32Array.from({ length: c }, (_, i) => Math.max(0, 1 - Math.hypot(P.getX(i) * 1.1, P.getY(i) - 0.15, P.getZ(i) - 0.58) / 0.17) * 1.1);
    this.mesh = new THREE.SkinnedMesh(g, mat); this.mesh.bind(new THREE.Skeleton(list, inverse), new THREE.Matrix4()); this.mesh.frustumCulled = false; this.mesh.castShadow = this.mesh.receiveShadow = true; this.root.add(this.mesh);
    const ring = collar(); ring.frustumCulled = false; ring.position.set(0, 0.098, 0.322).sub(T.neck!); ring.rotation.x = 0.62; B.neck!.add(ring);
    this.legs = LEGS.map(([n]) => { const [p, r, s] = [T[`${n}0`]!, T[`${n}1`]!, T[`${n}2`]!], foot = new THREE.Vector3(0, -STAND - s.y, n[0] === 'f' ? 0.02 : -0.03); return { up: p.distanceTo(r), low: r.distanceTo(s), foot, d: [r.clone().sub(p).normalize(), s.clone().sub(r).normalize(), foot.clone().normalize()] }; });
  }
  /** Good as new, for the next time the gate opens. */
  wash() { (this.wet.array as Uint8Array).fill(0); this.wet.needsUpdate = true; this.wetness = -1; }
  get at() { return this.bones.torso!.position; }
  sync(d: Dog, alpha: number, dt: number) {
    const B = this.bones, T = this.bind, torso = B.torso!, head = B.head!; this.t += dt;
    const put = (o: THREE.Object3D, p: { p: { x: number; y: number; z: number }; q: { x: number; y: number; z: number; w: number } }, r: typeof d.torso) => { const t = r.translation(), e = r.rotation(); o.position.set(p.p.x, p.p.y, p.p.z).lerp(v.set(t.x, t.y, t.z), alpha); o.quaternion.set(p.q.x, p.q.y, p.q.z, p.q.w).slerp(q.set(e.x, e.y, e.z, e.w), alpha); };
    put(torso, d.prevT, d.torso); put(head, d.prevH, d.head); const st = d.state, run = d.speed, wag = st === 'sit' || st === 'parade', mad = st === 'chase' || st === 'latch' || st === 'leap' || st === 'back'; this.phase += dt * (4 + run * 3.4); const ph = this.phase * 1, planted = !['leap', 'thrown', 'held', 'stun'].includes(st), gait = Math.min(1, run / 3);
    // The neck sits between the two bodies and turns half as far as the head does.
    const n = B.neck!; n.quaternion.copy(torso.quaternion).slerp(head.quaternion, 0.5); a.copy(T.neck!).applyQuaternion(torso.quaternion).add(torso.position); b.copy(T.neck!).sub(T.head!).applyQuaternion(head.quaternion).add(head.position); n.position.copy(a).lerp(b, 0.4);
    const want = st === 'latch' || d.carrying ? 0.22 : st === 'leap' || st === 'thrown' ? 0.62 : st === 'stun' ? 0.3 : d.barkT > 0.3 ? 0.12 + 0.2 * Math.abs(Math.sin(this.t * 13)) : 0.34 + 0.06 * Math.sin(this.t * 11); this.open += (want - this.open) * Math.min(1, dt * 20); B.jaw!.rotation.x = this.open;
    const ear = mad ? -0.55 : st === 'stun' ? -0.8 : 0; for (const e of [B.earL!, B.earR!]) e.rotation.x += (ear + Math.sin(ph + e.position.x * 30) * 0.08 * gait - e.rotation.x) * Math.min(1, dt * 9);
    B.rear!.rotation.x = planted ? Math.sin(ph + 0.6) * 0.17 * gait : st === 'leap' ? -0.12 : 0.1; const s = Math.sin(this.t * (wag ? 15 : 6)) * (wag ? 0.38 : 0.08); for (let i = 0; i < 4; i++) B[`tail${i}`]!.rotation.set((i ? 0.12 : 0) + (mad ? 0.42 : wag ? 0.5 : 0.1) * (i ? 0.45 : 1), 0, 0), B[`tail${i}`]!.rotateY(Math.sin(this.t * (wag ? 15 : 6) - i * 0.7) * Math.abs(s) * 1.1 + s * 0.4);
    if (Math.abs(d.gore - this.wetness) > 0.03) { this.wetness = d.gore; const o = this.wet.array as Uint8Array; for (let i = 0; i < this.muzzle.length; i++) o[i * 4] = Math.min(255, this.muzzle[i]! * d.gore * 165); this.wet.needsUpdate = true; }
    const g = d.groundY, amp = Math.min(0.2, run * 0.06), rear = B.rear!; iq.copy(torso.quaternion).invert(); v.set(0, 0, 1).applyQuaternion(torso.quaternion); yq.setFromAxisAngle(Y, Math.atan2(v.x, v.z));
    LEGS.forEach(([name, off], i) => {
      const L = this.legs[i]!, hind = i > 1, root = T[`${name}0`]!, u = ph + off * Math.PI * 2, up = Math.max(0, -Math.sin(u)) * Math.min(1, run * 0.8);
      a.copy(root); if (hind) a.sub(T.rear!).applyQuaternion(rear.quaternion).add(T.rear!);
      if (planted) {
        // Paw first, in the world, then the ankle above it, tipped back as the leg swings through.
        this.lift[i]! += (up - this.lift[i]!) * Math.min(1, dt * 30); b.set(root.x * 1.05, 0, root.z + Math.cos(u) * amp + (st === 'latch' ? (hind ? -0.12 : 0.1) : st === 'sit' && hind ? 0.14 : 0) + L.foot.z * 0.5).applyQuaternion(yq).add(torso.position); b.y = g + 0.012 + up * amp * 0.75; w.copy(L.foot).applyAxisAngle(X, this.lift[i]! * (hind ? 0.9 : 0.8) + (hind ? Math.cos(u) * amp * -1.4 : 0)).applyQuaternion(yq); h.copy(b).sub(w); h.sub(torso.position).applyQuaternion(iq); w.applyQuaternion(iq);
      } else { const kick = st === 'stun' ? 0.04 : 0.1; w.copy(L.foot).applyAxisAngle(X, hind ? 0.75 : st === 'leap' ? -0.5 : 0.5); h.set(root.x * 1.1, -0.27, root.z + (st === 'leap' || st === 'thrown' ? (hind ? -0.24 : 0.2) : 0) + Math.sin(u * 1.6) * kick); }
      // Two bones, one bend: elbows back, knees forward.
      const max = L.up + L.low - 0.003, l0 = v.subVectors(h, a).length(), l = Math.min(l0, max); v.multiplyScalar(1 / Math.max(1e-5, l0)); if (l0 > max) h.copy(a).addScaledVector(v, max); const c = Math.min(1, Math.max(-1, (L.up * L.up + l * l - L.low * L.low) / (2 * L.up * l)));
      k.set(0, 0, hind ? 1 : -1).addScaledVector(v, -v.z * (hind ? 1 : -1)).normalize(); k.multiplyScalar(L.up * Math.sqrt(1 - c * c)).addScaledVector(v, L.up * c).add(a);
      const [o0, o1, o2] = [B[`${name}0`]!, B[`${name}1`]!, B[`${name}2`]!]; o0.position.copy(a); o0.quaternion.setFromUnitVectors(L.d[0], v.subVectors(k, a).normalize()); o1.position.copy(k); o1.quaternion.setFromUnitVectors(L.d[1], v.subVectors(h, k).normalize()); o2.position.copy(h); o2.quaternion.setFromUnitVectors(L.d[2], v.copy(w).normalize());
    });
  }
}
