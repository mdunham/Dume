// Per-fighter extras added to the avatar before it is shaped: borrowed hair, glasses, headbands. Measured in the avatar's own space, metres.
import * as THREE from 'three';
import { loadAvatar, MORPHS } from './avatar.mjs';

const still = () => MORPHS.map(() => new THREE.Vector3());
/** Rigid geometry stuck to the skull. `cell` picks one of the 16 flat colours in the swatch tile. */
function stick(av, geo, cell) { const g = geo.index ? geo.toNonIndexed() : geo, P = g.attributes.position, N = g.attributes.normal, u = [((cell % 4) + 0.5) / 4, (Math.floor(cell / 4) + 0.5) / 4]; for (let i = 0; i < P.count; i += 3) av.tris.push({ mat: 'swatch', v: [0, 1, 2].map((q) => ({ p: new THREE.Vector3().fromBufferAttribute(P, i + q), n: new THREE.Vector3().fromBufferAttribute(N, i + q), u: [...u], w: [['Bip01_Head', 1]], m: still() })) }); }

/** Hair on the borrowed head texture, as outlines on an 800 unit sheet: the scalp shell, then the loose locks around the neck. */
const LOCKS = [[[0, 0], [800, 0], [800, 330], [650, 312], [560, 205], [505, 112], [400, 88], [300, 112], [240, 205], [160, 292], [80, 345], [0, 330]], [[85, 500], [255, 545], [312, 640], [250, 695], [162, 695], [120, 600]], [[248, 640], [440, 655], [440, 800], [258, 800]], [[440, 655], [540, 580], [640, 520], [800, 478], [800, 800], [440, 800]]];
const inside = (poly, x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [a, b] = poly[i], [d, e] = poly[j]; if (b > y !== e > y && x < ((d - a) * (y - b)) / (e - b) + a) c = !c; } return c; };
const mid = (t) => [(t.v[0].u[0] + t.v[1].u[0] + t.v[2].u[0]) / 3, (t.v[0].u[1] + t.v[1].u[1] + t.v[2].u[1]) / 3];
/** A cloth band wrapped tightly round whatever is already on the head at that height. */
function band(av, y, h, cell, dz) {
  const N = 40, R = new Float32Array(N).fill(0.07), cz = av.joints.Bip01_LEye[2] - 0.075, tilt = (z) => y + (z - cz) * dz;
  for (const t of av.tris) if (t.mat !== 'body') for (const v of t.v) { const x = v.p.x, z = v.p.z - cz; if (Math.abs(v.p.y - tilt(v.p.z)) > h * 0.9) continue; const i = Math.round(((Math.atan2(x, z) / Math.PI / 2 + 1) % 1) * N) % N; for (const q of [i, (i + 1) % N, (i + N - 1) % N]) R[q] = Math.max(R[q], Math.min(0.125, Math.hypot(x, z))); }
  let S = [...R]; for (let q = 0; q < 3; q++) S = S.map((_, i) => (S[i] * 2 + S[(i + 1) % N] + S[(i + N - 1) % N]) / 4); S = S.map((x) => x - 0.0005); const rows = [[-1, 0], [-0.8, 0.004], [0, 0.0055], [0.8, 0.004], [1, 0]], pos = [];
  const at = (i, r) => { const a = ((i % N) / N) * Math.PI * 2, d = S[i % N] + r[1], z = Math.cos(a) * d + cz; return [Math.sin(a) * d, tilt(z) + r[0] * h * 0.5 + Math.sin(a * 9) * 0.0008, z]; };
  for (let j = 0; j < 4; j++) for (let i = 0; i < N; i++) { const a = at(i, rows[j]), b = at(i + 1, rows[j]), c = at(i, rows[j + 1]), d = at(i + 1, rows[j + 1]); pos.push(...a, ...b, ...c, ...c, ...b, ...d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); const nn = []; for (let i = 0; i < pos.length; i += 3) { const x = pos[i], z = pos[i + 2] - cz, l = Math.hypot(x, z), up = Math.max(-1, Math.min(1, (pos[i + 1] - tilt(pos[i + 2])) / (h * 0.5))) * 0.7; nn.push(x / l, up, z / l); } g.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3)); stick(av, g, cell);
}
function glasses(av, cell) {
  const [x, y, z] = av.joints.Bip01_LEye, Z = z + 0.024, put = (g, ...at) => { g.translate(...at); stick(av, g, cell); };
  for (const s of [-1, 1]) {
    const rim = new THREE.TorusGeometry(0.0225, 0.0021, 6, 22); rim.scale(1.08, 0.86, 1); rim.rotateY(s * 0.16); put(rim, s * x * 1.04, y - 0.001, Z - 0.002);
    const arm = new THREE.BoxGeometry(0.0025, 0.0045, 0.095); arm.rotateY(-s * 0.1); put(arm, s * 0.0665, y + 0.004, Z - 0.056); put(new THREE.BoxGeometry(0.012, 0.0045, 0.003), s * 0.0605, y + 0.004, Z - 0.0075);
  }
  put(new THREE.BoxGeometry(0.02, 0.0028, 0.003), 0, y + 0.004, Z + 0.001);
}

export function accessories(id, c, av, src) {
  const box = (t, [a, b, x, y]) => { const [u, v] = mid(t); return u >= a && u <= x && v >= b && v <= y; };
  for (const [mat, b] of c.cut ?? []) av.tris = av.tris.filter((t) => t.mat !== mat || !box(t, b));
  if (c.mane) {
    const d = loadAvatar(src, c.mane), e = { s: 1.08, y: 0.004, z: -0.004, ...c.fit }, a = d.joints.Bip01_LEye, b = av.joints.Bip01_LEye;
    for (const t of d.tris) { const [u, w] = mid(t), card = t.mat === 'opacity' && u < 0.93, lock = t.mat === 'head' && LOCKS.some((l) => inside(l, u * 800, w * 800)); if (!card && !lock) continue; for (const v of t.v) { v.p.set(v.p.x * e.s, (v.p.y - a[1]) * e.s + b[1] + e.y, (v.p.z - a[2]) * e.s + b[2] + e.z); v.w = v.p.y < av.joints.Bip01_Neck[1] - 0.02 ? [['Bip01_Head', 0.55], ['Bip01_Spine2', 0.45]] : [['Bip01_Head', 1]]; v.m = still(); } av.tris.push({ mat: card ? 'opacity' : 'mane', v: t.v }); }
  }
  if (c.band) band(av, av.joints.Bip01_LEye[1] + c.band.y, c.band.h, c.band.cell, c.band.tilt ?? 0.2);
  if (c.glasses !== undefined) glasses(av, c.glasses);
}
