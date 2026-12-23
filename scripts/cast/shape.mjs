// Turns an avatar into a Dume fighter: re-poses it onto the physics rig, cuts it cleanly at the eight seams and closes both sides of every cut.
import * as THREE from 'three';
import { buildRig, PART_IDS, SEAM_CHILD, SEAM_IDS, SEAM_PARENT } from '../../src/sim/rig.ts';
import { MORPHS } from './avatar.mjs';

const V = (x, y, z) => new THREE.Vector3(x, y, z), M4 = () => new THREE.Matrix4();
export const BONES = [...PART_IDS, 'footL', 'footR', 'eyeL', 'eyeR'];
const B = Object.fromEntries(BONES.map((b, i) => [b, i]));
const fract = (x) => x - Math.floor(x), rnd = (s) => { let n = s; return () => (n = fract(Math.sin(n * 91.7 + 13.1) * 43758.5453)); };

/** Source bone to game bone. Shared weight is what makes the waist, neck and ankles bend instead of hinge. */
function collapse(name) {
  const s = name.startsWith('Bip01_L_') ? 'L' : name.startsWith('Bip01_R_') ? 'R' : '', n = name.replace(/^Bip01_([LR]_)?/, '');
  if (s) {
    if (n === 'Clavicle') return [['chest', 1]]; if (n === 'UpperArm') return [[`upperArm${s}`, 1]]; if (/^(Forearm|Hand|Finger)/.test(n)) return [[`foreArm${s}`, 1]];
    if (n === 'Thigh') return [[`thigh${s}`, 1]]; if (n === 'Calf') return [[`shin${s}`, 1]]; if (/^(Foot|Toe)/.test(n)) return [[`foot${s}`, 1]];
  }
  if (n === 'Pelvis' || name === 'Bip01') return [['pelvis', 1]]; if (n === 'Spine') return [['pelvis', 0.5], ['chest', 0.5]]; if (/^Spine[12]$/.test(n)) return [['chest', 1]];
  if (n === 'Neck') return [['chest', 0.5], ['head', 0.5]]; if (n === 'LEye') return [['eyeL', 1]]; if (n === 'REye') return [['eyeR', 1]];
  return [['head', 1]];
}
const chain = { arm: /_(UpperArm|Forearm|Hand|Finger)/, fore: /_(Forearm|Hand|Finger)/, leg: /_(Thigh|Calf|Foot|Toe)/ };
const sum = (c, side, re) => c.w.reduce((a, [n, w]) => a + (n.startsWith(`Bip01_${side}_`) && re.test(n) ? w : 0), 0);

export function shapeFighter(av, shape, o = {}) {
  const rig = buildRig(shape), k = rig.scale, rb = Math.sqrt(shape.bulk), A = Object.fromEntries(rig.joints.map((j) => [j.id, V(j.anchor.x, j.anchor.y, j.anchor.z)]));
  const S = (n) => V(...av.joints[`Bip01_${n}`]);
  const hipS = S('L_Thigh'), neckS = S('Neck'), shS = S('L_UpperArm'), hT = A.hipL.y, nT = A.neck.y;
  // --- one affine per source bone
  const mats = {}, slope = neckS.z / (neckS.y - hipS.y), sy = (nT - hT) / (neckS.y - hipS.y), zs = k * rb * (o.depth ?? 1);
  const trunk = (xs, z = zs) => M4().set(xs, 0, 0, 0, 0, sy, 0, hT - hipS.y * sy, 0, -slope * z, z, slope * hipS.y * z, 0, 0, 0, 1);
  const px = A.hipL.x / hipS.x * 0.35 + k * rb * 0.65, cx = A.shoulderL.x / shS.x, hs = k * (o.head ?? 1);
  Object.assign(mats, { Bip01: trunk(px), Bip01_Pelvis: trunk(px), Bip01_Spine: trunk((px * 2 + cx) / 3), Bip01_Spine1: trunk((px + cx) / 2), Bip01_Spine2: trunk(cx), Bip01_L_Clavicle: trunk(cx), Bip01_R_Clavicle: trunk(cx), Bip01_Neck: trunk(hs * (0.5 + 0.5 * rb), hs * (0.5 + 0.5 * rb)) });
  const headM = M4().makeTranslation(0, nT, 0).multiply(M4().makeScale(hs, hs, hs)).multiply(M4().makeTranslation(-neckS.x, -neckS.y, -neckS.z));
  const headish = (n) => mats[n] ?? headM;
  const down = V(0, -1, 0);
  /** Swing a straight bone from its source segment onto the rig segment, with separate length and girth. */
  const swing = (a, b, ta, tb, r) => { const d = b.clone().sub(a), L = d.length(); d.normalize(); const td = tb.clone().sub(ta), q = new THREE.Quaternion().setFromUnitVectors(d, td.clone().normalize()), e = td.length() / L - r; const s = M4().set(r + e * d.x * d.x, e * d.x * d.y, e * d.x * d.z, 0, e * d.x * d.y, r + e * d.y * d.y, e * d.y * d.z, 0, e * d.x * d.z, e * d.y * d.z, r + e * d.z * d.z, 0, 0, 0, 0, 1); return M4().makeTranslation(ta.x, ta.y, ta.z).multiply(M4().makeRotationFromQuaternion(q)).multiply(s).multiply(M4().makeTranslation(-a.x, -a.y, -a.z)); };
  const spin = (at, axis, a) => M4().makeTranslation(at.x, at.y, at.z).multiply(M4().makeRotationAxis(axis, a)).multiply(M4().makeTranslation(-at.x, -at.y, -at.z));
  const feet = {};
  for (const s of ['L', 'R']) {
    const g = s === 'L' ? 1 : -1, sh = S(`${s}_UpperArm`), el = S(`${s}_Forearm`), ha = S(`${s}_Hand`), r = k * rb * (o.arm ?? 1), p = `Bip01_${s}_`;
    mats[`${p}UpperArm`] = swing(sh, el, A[`shoulder${s}`], A[`elbow${s}`], r);
    const wr = V(A[`elbow${s}`].x, 0.925 * k, 0); mats[`${p}Forearm`] = swing(el, ha, A[`elbow${s}`], wr, r);
    const hd = ha.clone().sub(el).normalize(), hr = r * 0.96, hand = M4().makeTranslation(wr.x, wr.y, wr.z).multiply(M4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(hd, down))).multiply(M4().makeScale(hr, hr, hr)).multiply(M4().makeTranslation(-ha.x, -ha.y, -ha.z));
    mats[`${p}Hand`] = hand; const palm = V(-g, -1, 0).addScaledVector(hd, -V(-g, -1, 0).dot(hd)).normalize();
    // Closed fists. They fight, they grab, they never need to wave.
    for (let f = 0; f < 5; f++) { const js = ['', '1', '2'].map((x) => S(`${s}_Finger${f}${x}`)); let m = hand.clone(); const dir = js[2].clone().sub(js[0]).normalize(), curl = f ? [68, 92, 58] : [26, 34, 44]; const axis = f ? dir.clone().cross(palm).normalize() : hd.clone().negate().multiplyScalar(-g).lerp(dir.clone().cross(palm), 0.45).normalize(); js.forEach((j, i) => { m = m.multiply(spin(j, axis, (curl[i] * (o.fist ?? 1) * Math.PI) / 180)); mats[`${p}Finger${f}${i || ''}`] = m.clone(); }); }
    const h = S(`${s}_Thigh`), kn = S(`${s}_Calf`), an = S(`${s}_Foot`), fs = k * (0.6 + 0.4 * rb) * (o.foot ?? 1), at = V(A[`hip${s}`].x, an.y * fs, 0); feet[s] = at;
    mats[`${p}Thigh`] = swing(h, kn, A[`hip${s}`], A[`knee${s}`], k * rb * (o.leg ?? 1)); mats[`${p}Calf`] = swing(kn, an, A[`knee${s}`], at, k * rb * (o.leg ?? 1));
    mats[`${p}Foot`] = mats[`${p}Toe0`] = M4().makeTranslation(at.x, at.y, at.z).multiply(M4().makeRotationY(-g * 0.1)).multiply(M4().makeScale(fs, fs, fs)).multiply(M4().makeTranslation(-an.x, -an.y, -an.z));
  }
  const n3 = {}; const lin = (n) => (n3[n] ??= [new THREE.Matrix3().setFromMatrix4(headish(n)), new THREE.Matrix3().getNormalMatrix(headish(n))]);
  // --- seam fields, measured in the avatar's own pose where the limbs stand clear of the body
  const fields = {};
  for (const s of ['L', 'R']) {
    const g = s === 'L' ? 1 : -1, sh = S(`${s}_UpperArm`), el = S(`${s}_Forearm`), ha = S(`${s}_Hand`), h = S(`${s}_Thigh`), kn = S(`${s}_Calf`), an = S(`${s}_Foot`), o2 = s === 'L' ? 'R' : 'L';
    const ad = el.clone().sub(sh).normalize(), fd = ha.clone().sub(el).normalize().add(ad).normalize(), sn = ad.clone().multiplyScalar(0.7).add(V(g * 0.5, 0, 0)).normalize(), hn = V(g * 0.55, -0.83, 0).normalize(), kd = an.clone().sub(h).normalize();
    fields[`shoulder${s}`] = (c) => Math.min(c.p.clone().sub(sh).dot(sn) - 0.012, (c.arm[s] - 0.12) * 0.4);
    fields[`elbow${s}`] = (c) => Math.min(c.p.clone().sub(el).dot(fd), (c.arm[s] - 0.5) * 0.4);
    fields[`hip${s}`] = (c) => Math.min(c.p.clone().sub(h).dot(hn) - 0.015, (c.leg[s] - c.leg[o2] - 0.1) * 0.4);
    fields[`knee${s}`] = (c) => Math.min(c.p.clone().sub(kn).dot(kd), (c.leg[s] - 0.5) * 0.4);
  }
  // --- pose every corner
  const pose = (c) => {
    const p = V(0, 0, 0), n = V(0, 0, 0), t = V(0, 0, 0), m = MORPHS.map(() => V(0, 0, 0)), w = new Float32Array(BONES.length);
    for (const [name, wt] of c.w) { p.addScaledVector(t.copy(c.p).applyMatrix4(headish(name)), wt); const [l, nm] = lin(name); n.addScaledVector(t.copy(c.n).applyMatrix3(nm).normalize(), wt); c.m.forEach((d, i) => m[i].addScaledVector(t.copy(d).applyMatrix3(l), wt)); for (const [b, f] of collapse(name)) w[B[b]] += wt * f; }
    if (o.belly) { const tw = w[B.pelvis] + w[B.chest] + (w[B.thighL] + w[B.thighR]) * 0.6, y = (p.y / k - 1.13) / 0.125, f = Math.exp(-y * y) * tw, a = Math.atan2(p.x, p.z + 0.03), front = Math.max(0, Math.cos(a * 0.75)) ** 1.3; if (p.z > -0.12) { const R = Math.hypot(p.x, p.z + 0.03) || 1, add = o.belly * f * front; p.x += (p.x / R) * add * 0.75; p.z += ((p.z + 0.03) / R) * add; n.y += y * 0.35 * f * front; } }
    return { p, n: n.normalize(), u: c.u, w, m, seg: 0, src: c };
  };
  const mix = (a, b, t) => { const w = new Float32Array(BONES.length); for (let i = 0; i < w.length; i++) w[i] = a.w[i] + (b.w[i] - a.w[i]) * t; return { p: a.p.clone().lerp(b.p, t), n: a.n.clone().lerp(b.n, t).normalize(), u: [a.u[0] + (b.u[0] - a.u[0]) * t, a.u[1] + (b.u[1] - a.u[1]) * t], w, m: a.m.map((d, i) => d.clone().lerp(b.m[i], t)), src: { p: a.src.p.clone().lerp(b.src.p, t), arm: { L: a.src.arm.L + (b.src.arm.L - a.src.arm.L) * t, R: a.src.arm.R + (b.src.arm.R - a.src.arm.R) * t }, leg: { L: a.src.leg.L + (b.src.leg.L - a.src.leg.L) * t, R: a.src.leg.R + (b.src.leg.R - a.src.leg.R) * t } } }; };
  const key = (p) => `${Math.round(p.x * 2e4)},${Math.round(p.y * 2e4)},${Math.round(p.z * 2e4)}`;
  let tris = av.tris.map((t) => ({ mat: t.mat, seg: 'core', v: t.v.map((c) => { c.arm = { L: sum(c, 'L', chain.arm), R: sum(c, 'R', chain.arm) }; c.leg = { L: sum(c, 'L', chain.leg), R: sum(c, 'R', chain.leg) }; return pose(c); }) }));
  const cuts = {};
  for (const seam of ['shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'hipL', 'hipR', 'kneeL', 'kneeR']) {
    const from = seam.startsWith('elbow') ? SEAM_PARENT[seam] : seam.startsWith('knee') ? SEAM_PARENT[seam] : 'core', to = SEAM_CHILD[seam], f = fields[seam], out = [], edges = []; cuts[seam] = edges;
    for (const t of tris) {
      if (t.seg !== from) { out.push(t); continue; } const d = t.v.map((c) => { const x = f(c.src); return Math.abs(x) < 1e-6 ? 1e-6 : x; }), pos = d.filter((x) => x > 0).length;
      if (pos === 0) { out.push(t); continue; } if (pos === 3) { out.push({ ...t, seg: to }); continue; }
      const lone = d.findIndex((x) => (x > 0) === (pos === 1)), [a, b, c] = [0, 1, 2].map((i) => t.v[(lone + i) % 3]), [da, db, dc] = [0, 1, 2].map((i) => d[(lone + i) % 3]);
      // Always interpolate from the same end so neighbours agree on the cut point to the last bit.
      const cut = (x, y, dx, dy) => (key(x.p) < key(y.p) ? mix(x, y, dx / (dx - dy)) : mix(y, x, dy / (dy - dx))), ab = cut(a, b, da, db), ac = cut(a, c, da, dc), one = pos === 1 ? to : from, two = pos === 1 ? from : to;
      out.push({ mat: t.mat, seg: one, v: [a, ab, ac] }, { mat: t.mat, seg: two, v: [ab, b, c] }, { mat: t.mat, seg: two, v: [ab, c, ac] }); edges.push([ab, ac]);
    }
    tris = out;
  }
  // --- close the cuts
  const caps = { p: [], c: [], bone: [], idx: [], ranges: {}, stumps: {} }, report = [];
  for (const seam of SEAM_IDS) {
    const nodes = new Map(), at = new Map(); for (const [a, b] of cuts[seam]) { const ka = key(a.p), kb = key(b.p); if (ka === kb) continue; at.set(ka, a.p); at.set(kb, b.p); (nodes.get(ka) ?? nodes.set(ka, new Set()).get(ka)).add(kb); (nodes.get(kb) ?? nodes.set(kb, new Set()).get(kb)).add(ka); }
    const seen = new Set(), loops = []; for (const s0 of nodes.keys()) { if (seen.has(s0)) continue; const ring = [s0]; seen.add(s0); let cur = s0; for (;;) { const nx = [...nodes.get(cur)].find((q) => !seen.has(q)); if (!nx) break; seen.add(nx); ring.push(nx); cur = nx; } const closed = ring.length > 2 && nodes.get(cur).has(s0), P = ring.map((q) => at.get(q)); let L = 0; P.forEach((q, i) => { const r = P[(i + 1) % P.length]; if (closed || i < P.length - 1) L += q.distanceTo(r); }); loops.push({ P, L, closed }); }
    loops.sort((a, b) => b.L - a.L); report.push(`${seam}:${loops.filter((l) => l.L > 0.06).map((l) => `${l.L.toFixed(2)}${l.closed ? '' : '!'}`).join('+')}`);
    const main = loops.find((l) => l.closed) ?? loops[0], child = SEAM_CHILD[seam], parent = SEAM_PARENT[seam];
    for (const end of ['body', 'limb']) {
      const owner = end === 'body' ? parent : child, start = caps.idx.length, C0 = V(0, 0, 0); main.P.forEach((q) => C0.addScaledVector(q, 1 / main.P.length));
      const dir = (seam.startsWith('shoulder') ? V(seam.endsWith('L') ? 1 : -1, -0.35, 0) : seam.startsWith('hip') ? V(seam.endsWith('L') ? 0.45 : -0.45, -0.9, 0) : V(0, -1, 0)).normalize().multiplyScalar(end === 'body' ? 1 : -1);
      for (const [li, loop] of loops.entries()) if (loop.closed && loop.L > 0.1) capLoop(caps, loop.P, dir, B[owner], end === 'body', li === 0, seam.length * 7 + li * 3 + (end === 'body' ? 1 : 2) + shape.height * 10, k);
      caps.ranges[`cap_${seam}_${end}`] = [start, caps.idx.length - start]; const pc = rig.parts[owner].center; caps.stumps[`${seam}_${end}`] = { at: [C0.x - pc.x, C0.y - pc.y, C0.z - pc.z], dir: dir.toArray() };
    }
  }
  return { rig, tris, caps, feet, headM, report, k };
}

const C = { edge: [0.3, 0.035, 0.025], fat: [0.62, 0.36, 0.17], meat: [0.27, 0.012, 0.014], deep: [0.1, 0.003, 0.005], bone: [0.75, 0.66, 0.5], marrow: [0.32, 0.03, 0.03] };
function capLoop(out, P, dir, bone, body, hasBone, seed, k) {
  const r = rnd(seed), n = P.length, c = V(0, 0, 0); P.forEach((q) => c.addScaledVector(q, 1 / n)); let R = 0; P.forEach((q) => (R += q.distanceTo(c) / n));
  // Winding: the face has to look along dir.
  const nr = V(0, 0, 0); P.forEach((q, i) => nr.add(q.clone().sub(c).cross(P[(i + 1) % n].clone().sub(c)))); const L = nr.dot(dir) >= 0 ? P : [...P].reverse();
  const put = (p, col, f = 1) => { out.p.push(p.x, p.y, p.z); out.c.push(...col.map((x) => Math.max(0, Math.min(1, x * f)))); out.bone.push(bone); return out.p.length / 3 - 1; };
  const rings = [[1, 0, C.edge, 0], [0.955, 0.004, C.edge, 0.004], [0.9, 0.003, C.fat, 0.004], [0.82, 0.007, C.meat, 0.006], [0.6, body ? 0.016 : 0.01, C.meat, 0.009], [0.38, body ? 0.017 : 0.006, C.deep, 0.008]], idx = [];
  for (const [t, d, col, j] of rings) idx.push(L.map((q) => { const p = c.clone().lerp(q, t + (t < 1 ? (r() - 0.5) * 0.05 : 0)).addScaledVector(dir, d * k * (R / 0.06) ** 0.5 + (r() - 0.5) * j); return put(p, col, 0.65 + r() * 0.7); }));
  const strip = (a, b) => { for (let i = 0; i < n; i++) { const j = (i + 1) % n; out.idx.push(a[i], a[j], b[i], b[i], a[j], b[j]); } };
  for (let i = 0; i < rings.length - 1; i++) strip(idx[i], idx[i + 1]);
  const mid = put(c.clone().addScaledVector(dir, 0.008), C.deep); const last = idx[idx.length - 1]; for (let i = 0; i < n; i++) out.idx.push(last[i], last[(i + 1) % n], mid);
  // Torn skin hanging off the rim.
  for (let i = 0; i < n; i++) if (r() < 0.45) { const a = L[i], b = L[(i + 1) % n], m = a.clone().lerp(b, 0.5), out2 = m.clone().sub(c).setLength(0.004), tip = m.clone().add(out2).addScaledVector(dir, (0.012 + r() * 0.03) * k); out.idx.push(put(a, C.edge, 0.8), put(b, C.edge, 0.8), put(tip, C.meat, 1.2)); }
  if (!hasBone) return;
  // A snapped bone: proud of the meat on the body side, a stub on the limb side.
  const u = V(0, 0, 1).cross(dir).normalize(), w = dir.clone().cross(u).normalize(), br = Math.min(0.019, R * 0.3) * k, len = (body ? 0.045 : 0.02) * k, N = 9, rg = (rad, h, j, col) => Array.from({ length: N }, (_, i) => { const a = (i / N) * Math.PI * 2; return put(c.clone().addScaledVector(u, Math.cos(a) * rad).addScaledVector(w, Math.sin(a) * rad).addScaledVector(dir, h + (r() - 0.35) * j), col, 0.8 + r() * 0.35); });
  const g = [rg(br * 1.15, 0, 0, C.meat), rg(br, 0.012 * k, 0.003, C.bone), rg(br * 0.95, len, 0.018 * k, C.bone), rg(br * 0.55, len * 0.85, 0.006, C.marrow)];
  for (let s = 0; s < 3; s++) for (let i = 0; i < N; i++) { const j = (i + 1) % N, a = g[s], b = g[s + 1]; out.idx.push(a[i], a[j], b[i], b[i], a[j], b[j]); }
  const e = put(c.clone().addScaledVector(dir, len * 0.6), C.marrow, 0.6); for (let i = 0; i < N; i++) out.idx.push(g[3][i], g[3][(i + 1) % N], e);
}
