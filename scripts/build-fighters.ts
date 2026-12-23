// Generates the placeholder fighters as real GLB files so the game always runs through the same import path a
// photo-based model will use. Node names follow docs/asset-contract.md.
import { mkdirSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ROSTER } from '../src/content/profiles.ts';
import type { FighterProfile } from '../src/content/schema.ts';
import { buildRig, PART_IDS, type PartId, SEAM_CHILD, SEAM_IDS, SEAM_PARENT, type Side } from '../src/sim/rig.ts';

// GLTFExporter expects a browser FileReader.
(globalThis as Record<string, unknown>).FileReader = class { result: ArrayBuffer | null = null; onloadend: (() => void) | null = null; readAsArrayBuffer(b: Blob) { void b.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); }); } };

type RGB = [number, number, number];
const col = (hex: string): RGB => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const mixc = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const shade = (c: RGB, f: number): RGB => [c[0] * f, c[1] * f, c[2] * f];
const hash = (x: number, y: number, z: number) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x: number, y: number, z: number) => {
  const i = [Math.floor(x), Math.floor(y), Math.floor(z)] as const, f = [x - i[0], y - i[1], z - i[2]].map((t) => t * t * (3 - 2 * t)) as [number, number, number];
  let r = 0; for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let c = 0; c < 2; c++) r += hash(i[0] + a, i[1] + b, i[2] + c) * (a ? f[0] : 1 - f[0]) * (b ? f[1] : 1 - f[1]) * (c ? f[2] : 1 - f[2]);
  return r * 2 - 1;
};
const g = (d: number, s: number) => Math.exp(-(d * d) / (2 * s * s));
type P3 = [number, number, number];
type Quality = { seg: number; ring: number; headU: number; headV: number; tag: 'closeup' | 'fight' | 'far' };
const Q: Record<Quality['tag'], Quality> = { closeup: { seg: 22, ring: 2, headU: 72, headV: 56, tag: 'closeup' }, fight: { seg: 12, ring: 1, headU: 44, headV: 36, tag: 'fight' }, far: { seg: 8, ring: 1, headU: 18, headV: 14, tag: 'far' } };

/** Grid surface with a displacement and a colour function. Wraps in u, optionally closed at both ends. */
function surface(nu: number, nv: number, at: (u: number, v: number) => P3, color: (p: P3, u: number, v: number) => RGB): THREE.BufferGeometry {
  const pos: number[] = [], cl: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i < nu; i++) { const p = at(i / nu, j / nv); pos.push(...p); cl.push(...color(p, i / nu, j / nv)); }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * nu + i, b = j * nu + (i + 1) % nu, c = a + nu, d = b + nu; idx.push(a, c, b, b, c, d); }
  return finish(pos, cl, idx);
}
function finish(pos: number[], cl: number[], idx: number[]) {
  // Every piece must face outwards: flip the winding when the signed volume about the centroid is negative.
  const m = [0, 1, 2].map((a) => { let t = 0; for (let i = a; i < pos.length; i += 3) t += pos[i]!; return (t * 3) / pos.length; }) as P3, V = (i: number) => new THREE.Vector3(pos[i * 3]! - m[0], pos[i * 3 + 1]! - m[1], pos[i * 3 + 2]! - m[2]);
  let vol = 0; for (let i = 0; i < idx.length; i += 3) vol += V(idx[i]!).dot(V(idx[i + 1]!).cross(V(idx[i + 2]!)));
  if (vol < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i]!; idx[i] = idx[i + 1]!; idx[i + 1] = t; }
  const q = new THREE.BufferGeometry();
  q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setIndex(idx); q.computeVertexNormals();
  q.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(cl.map((c) => Math.max(0, Math.min(255, Math.round(c * 255))))), 3, true));
  return q;
}
interface Ring { y: number; rx: number; rz: number; x?: number; z?: number; e?: number; c?: RGB }
/** Loft through elliptical rings from top to bottom, with rounded ends and cloth folds. */
function loft(rings: Ring[], q: Quality, color: RGB, folds = 0, seed = 0): THREE.BufferGeometry {
  const nv = (rings.length - 1) * q.ring;
  const cr = (a: number, b: number, c: number, d: number, t: number) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  const s = (v: number, k: 'y' | 'rx' | 'rz' | 'x' | 'z' | 'e') => {
    const f = v * (rings.length - 1), i = Math.min(rings.length - 2, Math.floor(f)), t = f - i, d = k === 'e' ? 2 : 0, r = (n: number) => rings[Math.max(0, Math.min(rings.length - 1, n))]![k] ?? d;
    return k === 'y' ? r(i) + (r(i + 1) - r(i)) * t : cr(r(i - 1), r(i), r(i + 1), r(i + 2), t);
  };
  const geo = surface(q.seg, nv, (u, v) => {
    const a = u * Math.PI * 2, e = 2 / s(v, 'e'), ca = Math.cos(a), sa = Math.sin(a);
    const y = s(v, 'y'), n = folds ? folds * (noise(ca * 2.2 + seed, y * 26 + sa * 3, sa * 2.2) + 0.5 * noise(ca * 5, y * 50 + seed, sa * 5)) : 0;
    const rx = Math.max(0.001, s(v, 'rx')) + n, rz = Math.max(0.001, s(v, 'rz')) + n;
    return [s(v, 'x') + Math.sign(ca) * Math.abs(ca) ** e * rx, y, s(v, 'z') + Math.sign(sa) * Math.abs(sa) ** e * rz];
  }, (p, _u, v) => {
    const i = Math.min(rings.length - 1, Math.round(v * (rings.length - 1)));
    return shade(rings[i]!.c ?? color, 0.93 + 0.1 * noise(p[0] * 22 + seed, p[1] * 22, p[2] * 22));
  });
  return geo;
}
const ell = (c: P3, r: P3, q: Quality, color: RGB, cap = 1, tilt = 0): THREE.BufferGeometry => {
  const nu = Math.max(6, Math.round(q.seg * 0.7)), nv = Math.max(4, Math.round(q.seg * 0.45));
  const G = surface(nu, nv, (u, v) => { const a = u * 2 * Math.PI, b = v * Math.PI * cap; return [Math.sin(b) * Math.cos(a) * r[0], Math.cos(b) * r[1], Math.sin(b) * Math.sin(a) * r[2]]; }, (p) => shade(color, 0.95 + 0.08 * noise(p[0] * 60, p[1] * 60, p[2] * 60)));
  if (tilt) G.rotateX(tilt); G.translate(...c); return G;
};
const boxy = (c: P3, h: P3, color: RGB, rotZ = 0, rotX = 0) => { const b = new THREE.BoxGeometry(h[0] * 2, h[1] * 2, h[2] * 2); b.deleteAttribute('uv'); b.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(b.attributes.position!.count * 3).map((_, i) => Math.round(color[i % 3]! * 255)), 3, true)); b.rotateZ(rotZ); b.rotateX(rotX); b.translate(...c); return b; };
const join = (list: THREE.BufferGeometry[]) => mergeGeometries(list, false)!;

function build(p: FighterProfile, q: Quality) {
  const rig = buildRig(p.shape), k = rig.scale, b = Math.sqrt(p.shape.bulk), L = p.look;
  const skin = col(L.skin), hair = col(L.hair), shirt = col(L.shirt), pants = col(L.pants), boots = col(L.boots), accent = col(L.accent);
  const lip = mixc(skin, [0.55, 0.12, 0.12], 0.45), flush = mixc(skin, [0.75, 0.2, 0.15], 0.28);
  const parts = {} as Record<PartId, THREE.BufferGeometry[]>; for (const id of PART_IDS) parts[id] = [];
  const extra: { name: string; parent: PartId; geo: THREE.BufferGeometry; at: P3; mat?: 'eye' }[] = [];
  const far = q.tag === 'far', high = q.tag === 'closeup';
  const J = Object.fromEntries(rig.joints.map((j) => [j.id, j.anchor]));
  const loc = (part: PartId, y: number) => y - rig.parts[part].center.y;
  const R = (y: number, rx: number, rz = rx, o: Partial<Ring> = {}): Ring => ({ y, rx: rx * b * k, rz: rz * b * k, ...o });
  const hip = J.hipL!.y, waist = J.waist!.y, neckY = J.neck!.y, shY = J.shoulderL!.y;

  // --- trunk
  const pe = (y: number) => loc('pelvis', y), ch = (y: number) => loc('chest', y);
  const beltC = p.id === 'mara' || L.band || L.sleeves ? shade(boots, 0.9) : accent;
  parts.pelvis.push(loft([R(pe(waist + 0.05 * k), 0.128, 0.092), R(pe(waist - 0.01 * k), 0.14, 0.1), R(pe(waist - 0.06 * k), 0.158, 0.112), R(pe(hip), 0.17, 0.12, { z: -0.006 }), R(pe(hip - 0.07 * k), 0.15, 0.115, { z: -0.008 }), R(pe(hip - 0.12 * k), 0.07, 0.08), R(pe(hip - 0.128 * k), 0.004)], q, pants, 0.0025, 1));
  parts.pelvis.push(loft([R(pe(waist + 0.012 * k), 0.141, 0.103), R(pe(waist + 0.01 * k), 0.15, 0.11), R(pe(waist - 0.024 * k), 0.158, 0.116), R(pe(waist - 0.026 * k), 0.148, 0.108)], q, beltC));
  if (!far) parts.pelvis.push(boxy([0, pe(waist - 0.007 * k), 0.113 * b * k], [0.024, 0.017, 0.006], [0.72, 0.66, 0.5]));
  const sw = p.shape.shoulders, openShirt = p.id === 'vic';
  const torso: Ring[] = [R(ch(neckY + 0.012 * k), 0.052, 0.054, { z: -0.008 }), R(ch(neckY - 0.02 * k), 0.078, 0.066, { z: -0.01 }), R(ch(shY + 0.03 * k), 0.158 * sw, 0.082, { z: -0.012 }), R(ch(shY - 0.01 * k), 0.2 * sw, 0.1, { z: -0.004, e: 2.3 }), R(ch(shY - 0.08 * k), 0.192 * sw, 0.122, { z: 0.006, e: 2.4 }), R(ch(shY - 0.16 * k), 0.174, 0.122, { z: 0.008, e: 2.3 }), R(ch(shY - 0.25 * k), 0.15, 0.108, { z: 0.004 }), R(ch(waist), 0.138, 0.102), R(ch(waist - 0.03 * k), 0.132, 0.098)];
  if (L.belly) { torso[5]!.rz *= 1 + (L.belly - 1) * 0.6; torso[6]!.rz *= L.belly; torso[7]!.rz *= L.belly * 1.04; torso[8]!.rz *= 1 + (L.belly - 1) * 0.7; torso[6]!.rx *= 1.12; torso[7]!.rx *= 1.14; torso[8]!.rx *= 1.08; torso[5]!.z = 0.02; torso[6]!.z = 0.046; torso[7]!.z = 0.05; torso[8]!.z = 0.03; }
  if (L.sleeves === 'short') { torso[0]!.c = skin; torso[1]!.c = skin; torso[1]!.rx *= 0.86; torso[1]!.rz *= 0.9; }
  if (p.id === 'len') { torso[6]!.rz *= 1.18; torso[7]!.rz *= 1.2; torso[6]!.z = 0.016; torso[7]!.z = 0.014; }
  parts.chest.push(loft(torso, q, shirt, 0.003, 3));
  if (openShirt && !far) { // open collar with a chain
    parts.chest.push(surface(q.seg, 4 * q.ring, (u, v) => { const a = u * 2 * Math.PI, w = 0.042 * (1 - v) + 0.004; return [Math.cos(a) * w * k, ch(neckY - 0.012 * k) - v * 0.2 * k, 0.05 * k + (0.058 + 0.012 * Math.sin(v * 3)) * b * k + Math.sin(a) * 0.012]; }, (pt) => shade(skin, 0.94 + 0.05 * noise(pt[0] * 90, pt[1] * 90, 1))));
    for (let i = 0; i < 9; i++) { const t = (i - 4) / 4; parts.chest.push(ell([t * 0.045 * k, ch(neckY - 0.07 * k) + t * t * 0.045 * k, 0.121 * b * k - t * t * 0.02], [0.006, 0.006, 0.005], Q.far, accent)); }
    for (const s of [-1, 1]) parts.chest.push(boxy([s * 0.047 * k, ch(neckY - 0.045 * k), 0.095 * b * k], [0.019, 0.05, 0.006], shade(shirt, 1.35), s * 0.35, -0.35));
  }
  if (!far && L.sleeves === 'short') parts.chest.push(loft([R(ch(neckY - 0.024 * k), 0.074, 0.062, { z: -0.008 }), R(ch(neckY - 0.025 * k), 0.084, 0.071, { z: -0.008 }), R(ch(neckY - 0.036 * k), 0.1, 0.077, { z: -0.01 }), R(ch(neckY - 0.046 * k), 0.1, 0.066, { z: -0.01 })], q, shade(shirt, 0.8)));
  if (L.jacket) { // open work jacket: shell, hood lump, brass zip and the shirt collar underneath
    const coat = col(L.jacket), shell = torso.slice(2, 9).map((r) => ({ ...r, rx: r.rx + 0.01, rz: r.rz + 0.011 })); shell[0] = { ...shell[0]!, rx: 0.115 * b * k };
    parts.chest.push(loft([{ ...shell[0]!, rx: shell[0]!.rx * 0.95, y: shell[0]!.y + 0.005 }, ...shell, { ...shell[6]!, rx: shell[6]!.rx - 0.014, rz: shell[6]!.rz - 0.014 }], q, coat, 0.0034, 9));
    parts.chest.push(ell([0, ch(neckY - 0.03 * k), -0.098 * b * k], [0.1 * k, 0.055 * k, 0.045 * k], q, shade(coat, 1.12), 1, 0.35));
    if (!far) { for (const s of [-1, 1]) { parts.chest.push(boxy([s * 0.034 * k, ch(neckY - 0.03 * k), 0.066 * b * k], [0.026, 0.02, 0.006], shade(shirt, 1.1), s * 0.55, -0.6)); parts.chest.push(boxy([s * 0.08 * k, ch(shY - 0.15 * k), 0.136 * b * k], [0.034, 0.026, 0.005], shade(coat, 1.3))); }
      parts.chest.push(boxy([0, ch(shY - 0.17 * k), 0.139 * b * k], [0.006, 0.165 * k, 0.005], accent)); parts.chest.push(boxy([0, ch(shY - 0.07 * k), 0.147 * b * k], [0.004, 0.014, 0.003], shade(accent, 1.3))); }
  }
  if (L.vest) {
    const vest = col(L.vest), grow = (r: Ring, d: number): Ring => ({ ...r, rx: r.rx + d, rz: r.rz + d });
    const top = torso.slice(2, 9).map((r) => grow(r, 0.009)); top[0] = { ...top[0]!, rx: 0.12 * b * k };
    parts.chest.push(loft([{ ...top[0]!, rx: top[0]!.rx * 0.96, y: top[0]!.y + 0.004 }, ...top, { ...top[6]!, rx: top[6]!.rx - 0.012, rz: top[6]!.rz - 0.012 }], q, vest, 0.0022, 5));
    const at = (y: number, d: number) => { const n = torso.findIndex((r) => r.y < y), a = torso[n - 1]!, c = torso[n]!, t = (y - a.y) / (c.y - a.y); return { y, rx: a.rx + (c.rx - a.rx) * t + d, rz: a.rz + (c.rz - a.rz) * t + d, z: (a.z ?? 0) + ((c.z ?? 0) - (a.z ?? 0)) * t, e: 2.3 }; };
    for (const y of [shY - 0.13 * k, shY - 0.24 * k]) { const Y = ch(y), h = 0.017 * k; parts.chest.push(loft([at(Y + h, 0.006), at(Y + h * 0.98, 0.0135), at(Y - h * 0.98, 0.0135), at(Y - h, 0.006)], q, accent)); parts.chest.push(loft([at(Y + h * 0.4, 0.01), at(Y + h * 0.38, 0.0155), at(Y - h * 0.38, 0.0155), at(Y - h * 0.4, 0.01)], q, [0.82, 0.84, 0.86])); }
    if (!far) { parts.chest.push(boxy([0, ch(shY - 0.15 * k), 0.136 * b * k], [0.004, 0.13 * k, 0.005], [0.12, 0.12, 0.13])); parts.chest.push(boxy([0.075 * k, ch(shY - 0.075 * k), 0.13 * b * k], [0.03, 0.02, 0.005], [0.93, 0.93, 0.9])); }
  } else if (p.id === 'len' && !far) {
    parts.chest.push(boxy([0, ch(shY - 0.17 * k), 0.142 * b * k], [0.0045, 0.17 * k, 0.005], [0.55, 0.55, 0.58], 0, 0.03));
    for (const s of [-1, 1]) parts.chest.push(boxy([s * 0.085 * k, ch(shY - 0.1 * k), 0.128 * b * k], [0.036, 0.034, 0.005], shade(shirt, 0.8)));
    parts.chest.push(boxy([0.085 * k, ch(shY - 0.06 * k), 0.136 * b * k], [0.004, 0.03, 0.004], [0.75, 0.6, 0.2], 0.1));
  }

  // --- arms and legs
  const bare = L.sleeves === 'short', sleeveRolled = p.id !== 'len' && !L.jacket, top = L.jacket ? col(L.jacket) : shirt;
  for (const side of ['L', 'R'] as Side[]) {
    const s = side === 'L' ? 1 : -1, ua: PartId = `upperArm${side}`, fa: PartId = `foreArm${side}`, th: PartId = `thigh${side}`, si: PartId = `shin${side}`;
    const el = J.elbowL!.y, kn = J.kneeL!.y, arm = b * k * (p.id === 'vic' ? 0.94 : 1.04);
    const A = (y: number, r: number, r2 = r, o: Partial<Ring> = {}): Ring => ({ y, rx: r * arm, rz: r2 * arm, ...o });
    parts[ua].push(loft([A(loc(ua, shY + 0.047 * k), 0.004, 0.004, { x: -0.03 * s }), A(loc(ua, shY + 0.037 * k), 0.04, 0.038, { x: -0.02 * s }), A(loc(ua, shY + 0.004 * k), 0.064, 0.063, { x: -0.006 * s }), A(loc(ua, shY - 0.09 * k), 0.057, 0.06), ...[A(loc(ua, shY - 0.18 * k), 0.052, 0.054), A(loc(ua, el + 0.03 * k), 0.046, 0.047), A(loc(ua, el - 0.01 * k), 0.045, 0.045), A(loc(ua, el - 0.045 * k), 0.026), A(loc(ua, el - 0.05 * k), 0.003)].map((r) => (bare ? { ...r, c: skin } : r))], q, top, bare ? 0.0008 : 0.0028, 7 + s));
    if (bare) parts[ua].push(loft([A(loc(ua, shY - 0.02 * k), 0.06), A(loc(ua, shY - 0.03 * k), 0.066, 0.067), A(loc(ua, shY - 0.1 * k), 0.066, 0.069), A(loc(ua, shY - 0.17 * k), 0.063, 0.066), A(loc(ua, shY - 0.174 * k), 0.05, 0.052)], q, shirt, 0.0022, 31 + s));
    const wr = el - 0.25 * k, fore = sleeveRolled ? skin : top;
    parts[fa].push(loft([A(loc(fa, el + 0.045 * k), 0.004), A(loc(fa, el + 0.035 * k), 0.03), A(loc(fa, el), 0.044, 0.045), A(loc(fa, el - 0.07 * k), 0.045, 0.047), A(loc(fa, el - 0.16 * k), 0.036, 0.037), A(loc(fa, wr), 0.027, 0.032), A(loc(fa, wr - 0.02 * k), 0.026, 0.032)], q, fore, sleeveRolled ? 0.0004 : 0.0028, 11 + s));
    if (sleeveRolled && !bare) parts[fa].push(loft([A(loc(fa, el + 0.02 * k), 0.044), A(loc(fa, el + 0.018 * k), 0.05, 0.051), A(loc(fa, el - 0.03 * k), 0.0515, 0.053), A(loc(fa, el - 0.034 * k), 0.044)], q, shade(shirt, 0.88), 0.0015, 13));
    // fist: palm block, curled fingers, thumb
    const hy = loc(fa, wr) - 0.05 * k, glove = L.gloves ? col(L.gloves) : L.gloves === null ? shade(skin, 1) : p.id === 'len' ? col('#6b4a2c') : p.id === 'vic' ? shade(skin, 1) : col('#3a3d42');
    parts[fa].push(ell([0, hy, 0.002], [0.027 * arm, 0.046 * k, 0.044 * arm], q, glove));
    if (!far) for (let i = 0; i < 4; i++) { const z = (i - 1.5) * 0.0195 * arm; parts[fa].push(ell([-0.012 * s * arm, hy - 0.036 * k + Math.abs(i - 1.2) * 0.003, z], [0.022 * arm, 0.0155 * k, 0.0105 * arm], high ? Q.fight : Q.far, shade(glove, 1.04))); }
    parts[fa].push(ell([-0.024 * s * arm, hy - 0.008 * k, 0.03 * arm], [0.012 * arm, 0.027 * k, 0.012 * arm], far ? Q.far : Q.fight, shade(glove, 0.97)));
    if (p.id === 'vic' && !far) parts[fa].push(loft([A(loc(fa, wr + 0.014 * k), 0.027, 0.032), A(loc(fa, wr + 0.013 * k), 0.032, 0.037), A(loc(fa, wr - 0.005 * k), 0.032, 0.037), A(loc(fa, wr - 0.006 * k), 0.026, 0.031)], q, accent));
    const T = (y: number, r: number, r2 = r, o: Partial<Ring> = {}): Ring => ({ y, rx: r * b * k, rz: r2 * b * k, ...o });
    parts[th].push(loft([T(loc(th, hip + 0.075 * k), 0.006), T(loc(th, hip + 0.06 * k), 0.055, 0.06), T(loc(th, hip), 0.088, 0.096), T(loc(th, hip - 0.1 * k), 0.086, 0.092), T(loc(th, hip - 0.24 * k), 0.074, 0.076, { z: 0.004 }), T(loc(th, kn + 0.05 * k), 0.06, 0.062, { z: 0.004 }), T(loc(th, kn), 0.058, 0.061, { z: 0.004 }), T(loc(th, kn - 0.045 * k), 0.035), T(loc(th, kn - 0.055 * k), 0.004)], q, pants, 0.0035, 17 + s));
    const an = kn - 0.425 * k;
    parts[si].push(loft([T(loc(si, kn + 0.055 * k), 0.005), T(loc(si, kn + 0.045 * k), 0.036), T(loc(si, kn), 0.057, 0.06), T(loc(si, kn - 0.1 * k), 0.057, 0.064, { z: -0.01 }), T(loc(si, kn - 0.24 * k), 0.047, 0.051, { z: -0.004 }), T(loc(si, an + 0.09 * k), 0.046, 0.049), T(loc(si, an + 0.06 * k), 0.05, 0.053), T(loc(si, an + 0.05 * k), 0.04)], q, pants, 0.0035, 23 + s));
    // boot is its own node so the renderer can level it to the floor
    const foot: THREE.BufferGeometry[] = [], tall = p.id === 'vic' ? 0.14 : 0.1;
    foot.push(loft([T(tall * k, 0.05, 0.053), T(tall * 0.96 * k, 0.057, 0.061), T(0.03 * k, 0.045, 0.054), T(-0.02 * k, 0.045, 0.062), T(-0.045 * k, 0.042, 0.055)], q, boots, 0.001, 3));
    const toe = p.id === 'vic' ? 0.75 : 1.12;
    const n = far ? 8 : q.seg; foot.push(surface(n, far ? 5 : 8, (u, v) => { const a = u * 2 * Math.PI, z = -0.07 + v * 0.27, w = (0.044 * (0.55 + 0.55 * Math.sin(Math.min(1, v * 1.15) * 2.6)) * (v > 0.75 ? 1 - (v - 0.75) * (4 - 3 * toe) * 0.9 : 1)) * b, h = (v < 0.35 ? 0.05 : 0.05 - (v - 0.35) * 0.04) * (v > 0.94 || v < 0.03 ? 0.55 : 1); const sy = Math.sin(a), cy = Math.cos(a); return [Math.sign(cy) * Math.abs(cy) ** 0.7 * Math.max(0.004, w) * k, (-0.03 + (sy > 0 ? sy * h : sy * 0.028)) * k, z * k]; }, (pt) => (pt[1] < -0.048 * k ? shade(boots, 0.45) : shade(boots, 1 + 0.25 * noise(pt[0] * 40, pt[1] * 40, pt[2] * 40)))));
    foot.push(boxy([0, -0.062 * k, 0.062 * k], [0.043 * b * k, 0.011 * k, 0.13 * k], [0.05, 0.045, 0.04]));
    extra.push({ name: `foot_${side}`, parent: si, geo: join(foot), at: [0, loc(si, an), 0] });
  }

  // --- head
  const H = 'head' as const, hy = (y: number) => loc(H, y) , hk = k * 1.02;
  const fem = p.id === 'mara' || !!L.soft, jaw = L.jaw ?? (p.id === 'len' ? 1.08 : fem ? 1.0 : 0.96), nose = L.nose ?? (p.id === 'vic' ? 1.25 : p.id === 'len' ? 1.2 : 0.92);
  const warp = (u: number) => { const t = u * 2 - 1; return (t * 0.52 + 0.48 * t * t * t) * Math.PI; }; // more columns on the face
  const headAt = (u: number, v: number, grow = 0): P3 => {
    const th = warp(u), ph = v * Math.PI, X = Math.sin(ph) * Math.sin(th), Y = Math.cos(ph), Z = Math.sin(ph) * Math.cos(th);
    let x = X * 0.077, y = Y * 0.118, z = Z * 0.098;
    const front = Math.max(0, Z), low = Math.max(0, -Y);
    x *= 1 - 0.3 * low ** 1.6 + 0.05 * g(Y - 0.15, 0.25); x *= 1 + (jaw - 1) * low * 2;
    if (Z < 0) z *= 1 + 0.1 * g(Y - 0.25, 0.4) - 0.28 * low; else z *= 1 - 0.1 * low;
    if (Y > 0.5) y *= 0.97;
    const ax = Math.abs(x), f = front ** 1.5;
    z += f * (0.009 * g(y - 0.031, 0.009) * g(ax - 0.028, 0.026) * (fem ? 0.6 : 1.15)); // brow ridge
    z -= f * 0.0125 * g(y - 0.012, 0.0115) * g(ax - 0.031, 0.0145); // sockets
    z += f * 0.0075 * g(y + 0.012, 0.014) * g(ax - 0.043, 0.014); // cheekbones
    const nb = y < 0.022 && y > -0.03 ? (0.022 - y) / 0.05 : 0; z += f * nose * (0.0055 + 0.021 * nb ** 1.3) * g(ax, 0.0075 + 0.006 * nb) * (y < 0.03 && y > -0.036 ? 1 : 0.25 * g(y + 0.036, 0.006));
    z += f * nose * 0.007 * g(y + 0.022, 0.006) * g(ax - 0.0125, 0.0055); // nostril wings
    z += f * 0.0075 * (g(y + 0.047, 0.0045) + 1.15 * g(y + 0.058, 0.0055)) * g(ax, 0.019); // lips
    z -= f * 0.004 * g(y + 0.0522, 0.0017) * g(ax, 0.022); // mouth line
    z += f * 0.011 * g(y + 0.087, 0.012) * g(ax, 0.02) * (jaw > 1 ? 1.2 : 1); // chin
    if (p.id === 'len') z += f * 0.002 * noise(x * 150, y * 170, 3); // lines
    const gr = 1 + grow; return [x * hk * gr, (y * gr) * hk, z * hk * gr];
  };
  const face = (pt: P3): RGB => {
    const x = Math.abs(pt[0] / hk), y = pt[1] / hk, z = pt[2] / hk; let c = shade(skin, 0.97 + 0.05 * noise(pt[0] * 70, pt[1] * 70, pt[2] * 70));
    if (z > 0.02) {
      c = mixc(c, flush, 0.6 * g(y + 0.012, 0.02) * g(x - 0.042, 0.018) + 0.7 * g(y + 0.02, 0.012) * g(x, 0.014));
      c = mixc(c, lip, Math.min(1, 1.2 * (g(y + 0.047, 0.004) + g(y + 0.058, 0.0052)) * g(x, 0.017)));
      c = mixc(c, shade(lip, 0.3), 0.9 * g(y + 0.0522, 0.0017) * (x < 0.024 ? 1 : 0));
      c = mixc(c, shade(skin, 0.6), 0.55 * g(y - 0.012, 0.012) * g(x - 0.031, 0.014)); // socket shade
      if (!fem) c = mixc(c, shade(L.beard ? col(L.beard) : hair, 0.9), (p.id === 'len' || L.facialHair === 'full' || L.facialHair === 'scruff' ? 0.55 : 0.22) * (y < -0.03 ? Math.min(1, (-0.03 - y) * 40) : 0) * (1 - g(y + 0.052, 0.009) * g(x, 0.02)));
    }
    return c;
  };
  parts.head.push(surface(q.headU, q.headV, (u, v) => headAt(u, Math.min(0.999, Math.max(0.001, v))), face));
  parts.head.push(loft([{ y: hy(neckY + 0.075 * k), rx: 0.05 * k, rz: 0.053 * k, z: -0.022 * k }, { y: hy(neckY + 0.04 * k), rx: 0.05 * b * k, rz: 0.053 * b * k, z: -0.018 * k }, { y: hy(neckY), rx: 0.054 * b * k, rz: 0.055 * b * k, z: -0.016 * k }, { y: hy(neckY - 0.035 * k), rx: 0.056 * b * k, rz: 0.053 * b * k, z: -0.018 * k }], q, shade(skin, 0.95)));
  for (const s of [-1, 1]) {
    parts.head.push(ell([s * 0.079 * hk, -0.002 * hk, -0.008 * hk], [0.008 * hk, 0.03 * hk, 0.018 * hk], far ? Q.far : Q.fight, mixc(skin, flush, 0.5)));
    if (!far) parts.head.push(ell([s * 0.084 * hk, 0.002 * hk, -0.004 * hk], [0.004 * hk, 0.017 * hk, 0.009 * hk], Q.far, shade(skin, 0.72)));
  }
  // hair
  const hairShell = (test: (y: number, z: number, x: number) => boolean, thick: number, seed: number) => {
    const G = surface(q.headU, q.headV, (u, v) => { const p0 = headAt(u, Math.max(0.001, Math.min(0.999, v))), y = p0[1] / hk, z = p0[2] / hk; const on = test(y, z, Math.abs(p0[0] / hk)); const t = on ? thick * (1 + 0.35 * noise(p0[0] * 60 + seed, p0[1] * 25, p0[2] * 60)) : -0.12; return [p0[0] * (1 + t), p0[1] * (1 + t * 0.8), p0[2] * (1 + t)]; }, (pt) => shade(hair, 0.8 + 0.5 * Math.abs(noise(pt[0] * 130 + seed, pt[1] * 18, pt[2] * 130))));
    parts.head.push(G);
  };
  if (L.hairStyle === 'bun') { hairShell((y, z, x) => y > 0.052 + z * 0.12 || (z < 0.012 && y > -0.045 && !(x > 0.06 && y < 0.02 && z > -0.03)), 0.075, 1); parts.head.push(ell([0, 0.09 * hk, -0.098 * hk], [0.04 * hk, 0.036 * hk, 0.036 * hk], q, shade(hair, 1.1))); parts.head.push(ell([0, 0.078 * hk, -0.079 * hk], [0.026 * hk, 0.026 * hk, 0.016 * hk], q, accent)); }
  if (L.hairStyle === 'pompadour') {
    hairShell((y, z, x) => y > 0.058 + z * 0.1 || (z < 0.02 && y > -0.03 && !(x > 0.06 && y < 0.018 && z > -0.03)), 0.09, 2);
    parts.head.push(surface(q.seg, 6 * q.ring, (u, v) => { const a = u * 2 * Math.PI, r = Math.max(0.0005, Math.sin(v * Math.PI)) ** 0.5, z = 0.094 - v * 0.185; return [Math.cos(a) * 0.066 * r * hk, (0.088 + 0.026 * Math.sin(v * 2.2 + 0.7) + Math.sin(a) * 0.032 * r) * hk, z * hk]; }, (pt) => mixc(shade(hair, 0.7 + 0.6 * Math.abs(noise(pt[0] * 150, pt[1] * 20, pt[2] * 14))), [0.7, 0.7, 0.72], pt[0] > 0.03 * hk ? 0.35 : 0)));
  }
  if (L.hairStyle === 'cap') {
    hairShell((y, z, x) => z < 0.01 && y > -0.04 && y < 0.06 && !(x > 0.06 && y < 0.018 && z > -0.03), 0.05, 3);
    const capC = col('#4c463c'); parts.head.push(surface(q.seg, 5 * q.ring, (u, v) => { const a = u * 2 * Math.PI, w = v < 0.12 ? 0.82 + v * 1.8 : Math.cos(((v - 0.12) / 0.88) * Math.PI / 2) ** 0.45; return [Math.cos(a) * 0.09 * w * hk, (0.05 + v * 0.082 + 0.008 * Math.sin(a)) * hk, (Math.sin(a) * 0.112 * w - 0.004) * hk]; }, (pt) => shade(capC, 0.85 + 0.35 * Math.abs(noise(pt[0] * 90, pt[1] * 90, pt[2] * 90)))));
    parts.head.push(ell([0, 0.054 * hk, 0.103 * hk], [0.062 * hk, 0.0075 * hk, 0.042 * hk], q, shade(capC, 0.8), 1, 0.22));
  }
  if (L.hairStyle === 'ballcap') {
    hairShell((y, z, x) => z < 0.02 && y > -0.045 && y < 0.06 && !(x > 0.06 && y < 0.018 && z > -0.03), 0.05, 3);
    const capC = col('#1a1b1f'); parts.head.push(surface(q.seg, 6 * q.ring, (u, v) => { const a = u * 2 * Math.PI, w = v < 0.08 ? 0.94 + v * 0.75 : Math.cos(((v - 0.08) / 0.92) * Math.PI / 2) ** 0.55; return [Math.cos(a) * 0.087 * w * hk, (0.047 + v * 0.092) * hk, (Math.sin(a) * 0.111 * w - 0.003) * hk]; }, (pt) => shade(capC, 0.9 + 0.3 * Math.abs(noise(pt[0] * 90, pt[1] * 90, pt[2] * 90)))));
    parts.head.push(ell([0, 0.05 * hk, 0.125 * hk], [0.066 * hk, 0.006 * hk, 0.066 * hk], q, shade(capC, 1.25), 1, 0.16)); parts.head.push(ell([0, 0.139 * hk, -0.003 * hk], [0.008 * hk, 0.005 * hk, 0.008 * hk], Q.far, shade(capC, 1.6)));
    if (!far) { parts.head.push(boxy([0, 0.083 * hk, 0.103 * hk], [0.026 * hk, 0.015 * hk, 0.004 * hk], col('#5a3a22'), 0, -0.3)); for (const s of [-1, 0, 1]) parts.head.push(boxy([s * 0.014 * hk, 0.083 * hk, 0.1065 * hk], [0.0035 * hk, 0.0095 * hk, 0.003 * hk], [0.86, 0.8, 0.68], 0, -0.3)); } // a leather patch with three ribs on it
  }
  if (L.hairStyle === 'long') {
    hairShell((y, z, x) => y > 0.05 + z * 0.1 || (z < 0.03 && y > -0.05 && !(x > 0.066 && y < 0.02 && z > -0.012)), 0.1, 4);
    // One wavy curtain wrapped round the back, from the crown to below the shoulders.
    parts.head.push(surface(q.headU, 7 * q.ring, (u, v) => { const out = u < 0.5, t = out ? u * 2 : 2 - u * 2, a = (t - 0.5) * (4.1 - v * 0.5), y = 0.045 - v * 0.27, wave = 0.006 * Math.sin(v * 15 + a * 7) * v, r = (out ? 1 : 0.84) * (1 + v * 0.16) + wave * 8, tip = v > 0.9 ? 1 - (v - 0.9) * 2.4 : 1; return [Math.sin(a) * 0.094 * r * tip * hk, (y + (v > 0.85 ? 0.022 * noise(a * 6, 2, 7) : 0)) * hk, (-0.012 - v * 0.022 - Math.cos(a) * 0.1 * r) * hk]; }, (pt) => shade(hair, 0.72 + 0.62 * Math.abs(noise(pt[0] * 120, pt[1] * 12, pt[2] * 120)))));
  }
  if (L.hairStyle === 'topknot') {
    hairShell((y, z, x) => y > 0.052 + z * 0.12 || (z < 0.012 && y > -0.045 && !(x > 0.06 && y < 0.02 && z > -0.03)), 0.085, 6);
    for (const [x, y, z, r] of [[0, 0.142, -0.028, 0.04], [0.03, 0.15, -0.04, 0.026], [-0.028, 0.155, -0.02, 0.027], [0.008, 0.172, -0.032, 0.024], [-0.018, 0.14, -0.055, 0.028]] as const) parts.head.push(ell([x * hk, y * hk, z * hk], [r * hk, r * 0.85 * hk, r * hk], far ? Q.far : Q.fight, shade(hair, 0.9 + r * 6)));
    if (!far) for (let i = 0; i < 7; i++) { const a = i * 2.4, e = ell([0, 0, 0], [0.004 * hk, 0.019 * hk, 0.006 * hk], Q.far, shade(hair, 0.85 + (i % 3) * 0.15)); e.rotateZ(Math.sin(a) * 1.1); e.rotateX(Math.cos(a) * 0.9); e.translate(Math.sin(a) * -0.045 * hk, (0.157 + 0.012 * Math.cos(i)) * hk, (Math.cos(a) * 0.04 - 0.03) * hk); parts.head.push(e); }
    if (!far) for (const s of [-1, 1]) { const e = ell([0, 0, 0], [0.004 * hk, 0.042 * hk, 0.006 * hk], Q.fight, hair); e.rotateZ(s * 0.12); e.translate(s * 0.08 * hk, 0.012 * hk, 0.026 * hk); parts.head.push(e); }
  }
  if (L.band) { // cloth band tied at the back, over the hair and off the brows
    const band = col(L.band), n = 4; parts.head.push(surface(q.headU, n, (u, v) => { const lift = [0.02, 0.135, 0.15, 0.135, 0.02][Math.round(v * n)]!, p0 = headAt(u, 0.255 + v * 0.09, lift), back = p0[2] < 0 ? -p0[2] / (0.1 * hk) : 0; return [p0[0], p0[1] * 0.94 - back * 0.02 * hk, p0[2]]; }, (pt) => { const m = noise(pt[0] * 210, pt[1] * 210, pt[2] * 210); return m > 0.32 ? mixc(band, [0.95, 0.9, 0.86], 0.75) : m < -0.42 ? shade(band, 0.35) : shade(band, 0.95); }));
    for (const s of [-1, 1]) { const e = ell([0, 0, 0], [0.011 * hk, 0.034 * hk, 0.006 * hk], far ? Q.far : Q.fight, shade(band, 0.9)); e.rotateZ(s * 0.5); e.translate(s * 0.018 * hk, 0.02 * hk, -0.128 * hk); parts.head.push(e); } parts.head.push(ell([0, 0.045 * hk, -0.126 * hk], [0.016 * hk, 0.013 * hk, 0.012 * hk], Q.far, band));
  }
  if (L.glasses) { const rim: RGB = [0.025, 0.025, 0.03], z = 0.1015, t = far ? 0.0032 : 0.0024;
    for (const s of [-1, 1]) { const cx = s * 0.0325, w = 0.0235, h = 0.0165, y = 0.011; for (const [dx, dy, hw, hh] of [[0, h, w + t, t * 1.3], [0, -h, w + t, t], [w, 0, t, h], [-w, 0, t, h]] as const) parts.head.push(boxy([(cx + dx) * hk, (y + dy) * hk, z * hk], [hw * hk, hh * hk, 0.0028 * hk], rim)); parts.head.push(boxy([s * 0.0705 * hk, 0.017 * hk, 0.045 * hk], [0.0022 * hk, 0.0036 * hk, 0.058 * hk], rim)); if (!far) parts.head.push(boxy([s * 0.0635 * hk, 0.017 * hk, 0.1 * hk], [0.0085 * hk, 0.0036 * hk, 0.0028 * hk], rim)); if (!far) parts.head.push(ell([s * 0.085 * hk, -0.026 * hk, -0.004 * hk], [0.0055 * hk, 0.0085 * hk, 0.0085 * hk], Q.far, rim)); }
    parts.head.push(boxy([0, 0.017 * hk, 0.1035 * hk], [0.0095 * hk, 0.0026 * hk, 0.0028 * hk], rim)); if (!far) parts.head.push(ell([0, -0.0695 * hk, 0.1035 * hk], [0.0028 * hk, 0.0028 * hk, 0.0028 * hk], Q.far, [0.75, 0.76, 0.8]));
  }
  if (L.facialHair === 'moustache' || L.facialHair === 'full' || L.facialHair === 'scruff') for (const s of [-1, 1]) parts.head.push((() => { const e = ell([0, 0, 0], [0.021 * hk, 0.0065 * hk, 0.0075 * hk], far ? Q.far : q, shade(L.beard ? col(L.beard) : hair, 0.85)); e.rotateZ(-s * 0.28); e.translate(s * 0.0165 * hk, -0.0425 * hk, 0.1035 * hk); return e; })());
  const fuzz = L.beard ? col(L.beard) : hair, bushy = L.facialHair === 'full' ? 1.5 : L.facialHair === 'scruff' ? 0.45 : 1;
  if (L.facialHair === 'beard' || L.facialHair === 'full' || L.facialHair === 'scruff') parts.head.push(surface(q.headU, q.headV, (u, v) => { const p0 = headAt(u, Math.max(0.001, Math.min(0.999, v))), y = p0[1] / hk, z = p0[2] / hk, x = Math.abs(p0[0] / hk); const mouth = y > -0.064 && y < -0.041 && x < 0.021, on = y < -0.026 - (z > 0.06 ? 0.008 * (1 - x / 0.05) : 0) && z > -0.02 && !mouth && !(y > -0.036 && x < 0.012); const t = on ? (0.14 + 0.13 * Math.max(0, (-0.06 - y) * 12)) * bushy + 0.05 * noise(p0[0] * 130, p0[1] * 50, p0[2] * 130) : -0.12; return [p0[0] * (1 + t), p0[1] * (1 + t * 0.9), p0[2] * (1 + t * 0.85)]; }, (pt) => mixc(shade(fuzz, 0.75 + 0.55 * Math.abs(noise(pt[0] * 150, pt[1] * 30, pt[2] * 150))), [0.6, 0.58, 0.55], L.facialHair === 'full' && pt[1] < -0.085 * hk ? 0.3 * Math.max(0, noise(pt[0] * 190, pt[1] * 20, 4)) : 0)));

  // movable face pieces
  const iris = L.iris ? col(L.iris) : p.id === 'vic' ? col('#4b7f9a') : p.id === 'len' ? col('#6a7f55') : col('#4a2f1c');
  for (const [side, s] of [['L', 1], ['R', -1]] as const) {
    const ex = 0.031 * s * hk, ey = 0.0125 * hk, ez = 0.0755 * hk, r = 0.0135 * hk, n = far ? 8 : high ? 24 : 16;
    const eye = surface(n, far ? 5 : high ? 18 : 12, (u, v) => { const a = u * 2 * Math.PI, bb = v * Math.PI * 0.995 + 0.004; return [Math.sin(bb) * Math.cos(a) * r, Math.sin(bb) * Math.sin(a) * r, Math.cos(bb) * r]; }, (_p, _u, v) => (v < 0.09 ? [0.01, 0.01, 0.012] : v < 0.21 ? shade(iris, v > 0.185 ? 0.5 : 1) : [0.86, 0.83, 0.8]));
    extra.push({ name: `face_eye${side}`, parent: H, geo: eye, at: [ex, ey, ez], mat: 'eye' });
    // lids pivot on the eye centre: rotation 0 is open
    const lid = surface(n, far ? 3 : 6, (u, v) => { const a = u * 2 * Math.PI, bb = v * Math.PI * 0.5 + 0.003, rr = r * 1.09; return [Math.sin(bb) * Math.cos(a) * rr, Math.cos(bb) * rr, Math.sin(bb) * Math.sin(a) * rr]; }, () => shade(skin, 0.82));
    extra.push({ name: `face_lid${side}`, parent: H, geo: lid, at: [ex, ey, ez] });
    const brow = ell([0, 0, 0], [0.0205 * hk, (fem ? 0.0033 : 0.0052) * hk, 0.0055 * hk], far ? Q.far : Q.fight, shade(p.id === 'mara' ? hair : hair, 0.8)); brow.rotateZ(s * 0.05);
    extra.push({ name: `face_brow${side}`, parent: H, geo: brow, at: [ex, 0.0365 * hk, 0.0955 * hk] });
  }
  const mouth = ell([0, 0, 0], [0.019 * hk, 0.012 * hk, 0.006 * hk], far ? Q.far : Q.fight, [0.09, 0.015, 0.02]);
  const teeth = ell([0, 0.0062 * hk, 0.0028 * hk], [0.0145 * hk, 0.0035 * hk, 0.004 * hk], Q.far, [0.85, 0.82, 0.74]);
  extra.push({ name: 'face_mouth', parent: H, geo: far ? mouth : join([mouth, teeth]), at: [0, -0.053 * hk, 0.0985 * hk] });

  // --- pre-authored caps, hidden until a seam opens
  const flesh = (pt: P3): RGB => { const n = noise(pt[0] * 160, pt[1] * 160, pt[2] * 160); return n > 0.35 ? [0.62, 0.3, 0.2] : mixc([0.42, 0.02, 0.025], [0.2, 0.005, 0.01], n * 0.5 + 0.5); };
  const capGeo = (r: number, up: number): THREE.BufferGeometry => {
    const n = far ? 7 : high ? 18 : 10, d = surface(n, far ? 2 : high ? 5 : 3, (u, v) => { const a = u * 2 * Math.PI, bb = Math.max(0.004, v) * Math.PI * 0.5, j = 1 + 0.07 * noise(Math.cos(a) * 4, v * 6, Math.sin(a) * 4); return [Math.sin(bb) * Math.cos(a) * r * j, Math.cos(bb) * r * 0.62 * up * j, Math.sin(bb) * Math.sin(a) * r * j]; }, flesh);
    const bone = loft([{ y: r * 0.86 * up, rx: 0.002, rz: 0.002 }, { y: r * 0.85 * up, rx: r * 0.2, rz: r * 0.2 }, { y: r * 0.8 * up, rx: r * 0.24, rz: r * 0.24 }, { y: 0, rx: r * 0.2, rz: r * 0.2 }], far ? Q.far : Q.fight, [0.86, 0.8, 0.68]);
    return join([d, bone]);
  };
  const seamR = { shoulder: 0.066 * b * k * (p.id === 'vic' ? 0.98 : 1.06), elbow: 0.05 * b * k, hip: 0.1 * b * k, knee: 0.064 * b * k };
  for (const seam of SEAM_IDS) {
    const kind = seam.slice(0, -1) as keyof typeof seamR, r = seamR[kind], anchor = J[seam]!, s = seam.endsWith('L') ? 1 : -1;
    for (const [end, part] of [['body', SEAM_PARENT[seam]], ['limb', SEAM_CHILD[seam]]] as const) {
      const c = rig.parts[part].center, G = capGeo(r * (end === 'body' ? 1.0 : 1.05), end === 'body' ? -1 : 1);
      if (kind === 'shoulder' && end === 'body') { G.rotateZ(s * 1.45); G.translate(-0.028 * s * k, 0, 0); }
      if (kind === 'hip' && end === 'body') G.translate(0, 0.03 * k, 0);
      extra.push({ name: `cap_${seam}_${end}`, parent: part, geo: G, at: [anchor.x - c.x, anchor.y - c.y, anchor.z - c.z] });
    }
  }
  return { parts, extra, rig };
}

const body = new THREE.MeshStandardMaterial({ name: 'fighter', vertexColors: true, roughness: 0.78, metalness: 0 });
const eye = new THREE.MeshStandardMaterial({ name: 'eye', vertexColors: true, roughness: 0.12, metalness: 0 });
const tri = (o: THREE.Object3D) => { let n = 0; o.traverse((m) => { if (m instanceof THREE.Mesh) n += m.geometry.index!.count / 3; }); return n; };
function tree(p: FighterProfile, q: Quality, prefix: string) {
  const { parts, extra, rig } = build(p, q), root = new THREE.Group(); root.name = `${prefix}${p.id}`;
  for (const id of PART_IDS) {
    const m = new THREE.Mesh(join(parts[id]), body); m.name = `${prefix}seg_${id}`; const c = rig.parts[id].center; m.position.set(c.x, c.y, c.z); root.add(m);
    for (const e of extra) if (e.parent === id) { const x = new THREE.Mesh(e.geo, e.mat === 'eye' ? eye : body); x.name = prefix + e.name; x.position.set(...e.at); m.add(x); }
  }
  return root;
}
const only = process.argv[2];
for (const p of ROSTER) {
  if (only && p.id !== only) continue;
  const dir = `public/assets/fighters/${p.id}`; mkdirSync(dir, { recursive: true });
  for (const [file, trees] of [['closeup', [tree(p, Q.closeup, '')]], ['fight', [tree(p, Q.fight, ''), tree(p, Q.far, 'far_')]]] as const) {
    const scene = new THREE.Scene(); scene.name = p.id; trees.forEach((t) => scene.add(t));
    const buf = (await new GLTFExporter().parseAsync(scene, { binary: true })) as ArrayBuffer;
    writeFileSync(`${dir}/${file}.glb`, Buffer.from(buf));
    console.log(p.id, file, trees.map((t) => `${tri(t)} tris`).join(' + '), `${(buf.byteLength / 1024).toFixed(0)} KB`);
  }
}
