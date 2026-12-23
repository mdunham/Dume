// Draws the dog: a few merged lumps for body, head and jaw, and legs worked out from where the paws ought to be. Six draws, no textures.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Dog } from '../sim/dog.ts';

const COAT = '#3b2a20', DARK = '#1b1513', TAN = '#8a5a34', v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), k = new THREE.Vector3(), q = new THREE.Quaternion(), m = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1), DOWN = new THREE.Vector3(0, -1, 0);
const paint = (g: THREE.BufferGeometry, c: string, c2 = c) => { const p = g.getAttribute('position'), o = new Float32Array(p.count * 3), x = new THREE.Color(c), y = new THREE.Color(c2), t = new THREE.Color(); g.computeBoundingBox(); const bb = g.boundingBox!; for (let i = 0; i < p.count; i++) { t.copy(y).lerp(x, Math.min(1, Math.max(0, (p.getY(i) - bb.min.y) / Math.max(1e-4, bb.max.y - bb.min.y)) * 1.5)); o.set([t.r, t.g, t.b], i * 3); } g.setAttribute('color', new THREE.BufferAttribute(o, 3)); g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; };
const ball = (x: number, y: number, z: number, rx: number, ry: number, rz: number, c: string, c2?: string, n = 12) => paint(new THREE.SphereGeometry(1, n, Math.ceil(n * 0.7)).scale(rx, ry, rz).translate(x, y, z), c, c2);
const cone = (x: number, y: number, z: number, r: number, h: number, c: string, rx = 0, rz = 0, n = 6) => paint(new THREE.ConeGeometry(r, h, n).rotateX(rx).rotateZ(rz).translate(x, y, z), c);
const LEGS = [[-0.095, 0.2, 0], [0.095, 0.2, 0.14], [-0.09, -0.21, 0.52], [0.09, -0.21, 0.66]] as const, UP = 0.225, LOW = 0.235;

export class DogView {
  root = new THREE.Group(); private body = new THREE.Group(); private head = new THREE.Group(); private jaw: THREE.Mesh; private tail: THREE.Mesh; private ups: THREE.InstancedMesh; private lows: THREE.InstancedMesh; private gore: THREE.MeshStandardMaterial; private phase = 0; private open = 0; private t = 0;
  constructor() {
    const fur = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 }), mesh = (g: THREE.BufferGeometry[], mat: THREE.Material = fur) => { const x = new THREE.Mesh(mergeGeometries(g)!, mat); x.castShadow = x.receiveShadow = true; return x; };
    this.body.add(mesh([ball(0, 0.02, 0.17, 0.155, 0.185, 0.21, COAT, TAN, 16), ball(0, 0.03, -0.05, 0.125, 0.14, 0.24, COAT, DARK, 16), ball(0, 0.035, -0.23, 0.13, 0.145, 0.15, COAT, DARK, 14), ball(0, 0.1, 0.29, 0.105, 0.12, 0.14, COAT, TAN), ball(-0.1, 0.01, 0.2, 0.07, 0.12, 0.09, COAT), ball(0.1, 0.01, 0.2, 0.07, 0.12, 0.09, COAT), ball(-0.09, 0, -0.23, 0.07, 0.12, 0.1, COAT), ball(0.09, 0, -0.23, 0.07, 0.12, 0.1, COAT)]));
    this.tail = mesh([cone(0, 0.1, 0, 0.024, 0.24, COAT)]); this.tail.position.set(0, 0.12, -0.35); this.body.add(this.tail);
    // Spiked collar, because of course.
    const collar = [paint(new THREE.TorusGeometry(0.106, 0.018, 6, 18).rotateX(0.25).translate(0, 0.015, -0.055), '#a3221a')]; for (let i = 0; i < 9; i++) { const r = (i / 9) * Math.PI * 2; collar.push(cone(Math.cos(r) * 0.132, 0.015 + Math.sin(r) * 0.13, -0.055 - Math.sin(r) * 0.03, 0.012, 0.04, '#c9ced1', 0, r - Math.PI / 2, 5)); }
    const teeth = (y: number, h: number, up: boolean) => [-1, 1].flatMap((s) => [0, 1, 2, 3].map((i) => cone(s * (0.036 - i * 0.004), y, 0.115 + i * 0.026, i === 3 ? 0.009 : 0.006, i === 3 ? h * 1.7 : h, '#efe6cf', up ? 0 : Math.PI, 0, 5)));
    this.head.add(mesh([ball(0, 0.02, 0, 0.1, 0.095, 0.11, COAT, TAN, 14), ball(0, -0.005, 0.13, 0.054, 0.046, 0.095, TAN, DARK), ball(0, 0.02, 0.215, 0.022, 0.018, 0.016, '#0c0a0a', undefined, 8), ball(-0.065, 0.0, 0.03, 0.045, 0.05, 0.06, COAT, TAN), ball(0.065, 0.0, 0.03, 0.045, 0.05, 0.06, COAT, TAN), cone(-0.07, 0.125, -0.02, 0.034, 0.1, DARK, -0.15, 0.25), cone(0.07, 0.125, -0.02, 0.034, 0.1, DARK, -0.15, -0.25), paint(new THREE.BoxGeometry(0.05, 0.012, 0.02).rotateZ(-0.35).translate(-0.045, 0.075, 0.085), DARK), paint(new THREE.BoxGeometry(0.05, 0.012, 0.02).rotateZ(0.35).translate(0.045, 0.075, 0.085), DARK), ...collar, ...teeth(-0.045, 0.024, false)]));
    this.head.add(mesh([ball(-0.045, 0.052, 0.088, 0.014, 0.012, 0.01, '#ffd23a', undefined, 8), ball(0.045, 0.052, 0.088, 0.014, 0.012, 0.01, '#ffd23a', undefined, 8)], new THREE.MeshBasicMaterial({ vertexColors: true })));
    this.jaw = mesh([ball(0, -0.012, 0.085, 0.043, 0.02, 0.09, TAN, DARK), ball(0, 0.004, 0.09, 0.026, 0.008, 0.07, '#b2414a', undefined, 8), ...teeth(0.01, 0.018, true)]); this.jaw.position.set(0, -0.045, 0.025); this.head.add(this.jaw);
    this.gore = new THREE.MeshStandardMaterial({ color: '#5a0508', roughness: 0.18, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }); const wet = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 9).scale(0.058, 0.05, 0.1).translate(0, -0.008, 0.13), this.gore); this.head.add(wet);
    this.ups = new THREE.InstancedMesh(paint(new THREE.CylinderGeometry(0.052, 0.03, UP + 0.03, 8).translate(0, -UP / 2, 0), COAT), fur, 4); this.lows = new THREE.InstancedMesh(mergeGeometries([paint(new THREE.CylinderGeometry(0.03, 0.021, LOW, 7).translate(0, -LOW / 2, 0), COAT, TAN), ball(0, -LOW, 0.018, 0.034, 0.024, 0.05, TAN, DARK, 8)])!, fur, 4);
    for (const x of [this.ups, this.lows]) { x.castShadow = true; x.frustumCulled = false; } this.root.add(this.body, this.head, this.ups, this.lows);
  }
  get at() { return this.body.position; }
  sync(d: Dog, alpha: number, dt: number) {
    this.t += dt; const put = (o: THREE.Object3D, p: { p: { x: number; y: number; z: number }; q: { x: number; y: number; z: number; w: number } }, r: typeof d.torso) => { const t = r.translation(), e = r.rotation(); o.position.set(p.p.x, p.p.y, p.p.z).lerp(v.set(t.x, t.y, t.z), alpha); o.quaternion.set(p.q.x, p.q.y, p.q.z, p.q.w).slerp(q.set(e.x, e.y, e.z, e.w), alpha); };
    put(this.body, d.prevT, d.torso); put(this.head, d.prevH, d.head); const st = d.state, run = d.speed; this.phase += dt * (4 + run * 3.4);
    const want = st === 'latch' || d.carrying ? 0.24 : st === 'leap' || st === 'thrown' ? 0.75 : st === 'stun' ? 0.35 : d.barkT > 0.3 ? 0.18 + 0.14 * Math.sin(this.t * 17) : 0.6; this.open += (want - this.open) * Math.min(1, dt * 18); this.jaw.rotation.x = this.open;
    this.tail.rotation.set(-0.9 - (st === 'chase' ? 0.4 : 0), 0, Math.sin(this.t * (st === 'sit' || st === 'parade' ? 16 : 7)) * (st === 'sit' || st === 'parade' ? 0.7 : 0.15)); this.gore.opacity = d.gore * 0.85;
    const planted = !['leap', 'thrown', 'held', 'stun'].includes(st), g = d.groundY, amp = Math.min(0.2, run * 0.06);
    LEGS.forEach(([x, z, off], i) => {
      const hind = i > 1; a.set(x, -0.03, z).applyQuaternion(this.body.quaternion).add(this.body.position); const w = this.phase + off * Math.PI * 2;
      if (planted) { v.set(0, 0, 1).applyQuaternion(this.body.quaternion).setY(0).normalize(); b.copy(a).addScaledVector(v, Math.cos(w) * amp + (st === 'latch' ? (hind ? -0.12 : 0.1) : st === 'sit' && hind ? 0.16 : 0)); b.y = g + 0.03 + Math.max(0, -Math.sin(w)) * amp * 0.7; }
      else { const kick = st === 'stun' ? 0.05 : 0.13; b.set(x * 1.2, -0.36, z + (st === 'leap' || st === 'thrown' ? (hind ? -0.24 : 0.2) : 0) + Math.sin(w * 1.6) * kick).applyQuaternion(this.body.quaternion).add(this.body.position); }
      // Two bones, one bend: elbows back, hocks back.
      const L = v.subVectors(b, a).length(), max = UP + LOW - 0.004; if (L > max) b.copy(a).addScaledVector(v, max / L); const l = Math.min(L, max); v.subVectors(b, a).normalize(); const c = Math.min(1, Math.max(-1, (UP * UP + l * l - LOW * LOW) / (2 * UP * l))), s = Math.sqrt(1 - c * c); k.set(0, 0, hind ? 1 : -1).applyQuaternion(this.body.quaternion).addScaledVector(v, -k.dot(v)).normalize(); k.multiplyScalar(UP * s).addScaledVector(v, UP * c).add(a);
      this.ups.setMatrixAt(i, m.compose(a, q.setFromUnitVectors(DOWN, v.subVectors(k, a).normalize()), one)); this.lows.setMatrixAt(i, m.compose(k, q.setFromUnitVectors(DOWN, v.subVectors(b, k).normalize()), one));
    }); this.ups.instanceMatrix.needsUpdate = this.lows.instanceMatrix.needsUpdate = true;
  }
}
