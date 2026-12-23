// The steel plant. Everything is procedural and merged by material to keep draw calls low.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ARENA, BOXES, RAMP_TILT, STAIR, STEEL } from '../sim/arena.ts';

function rng(seed: number) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
function canvas(w: number, h: number, draw: (c: CanvasRenderingContext2D, r: () => number) => void, seed = 7, srgb = true) {
  const e = document.createElement('canvas'); e.width = w; e.height = h; draw(e.getContext('2d')!, rng(seed));
  const t = new THREE.CanvasTexture(e); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
const speckle = (c: CanvasRenderingContext2D, r: () => number, n: number, w: number, h: number, a: number, max = 2.4) => { for (let i = 0; i < n; i++) { const v = r() > 0.5 ? 255 : 0; c.fillStyle = `rgba(${v},${v},${v},${r() * a})`; c.fillRect(r() * w, r() * h, r() * max, r() * max); } };

const floorTex = () => canvas(1024, 1024, (c, r) => {
  c.fillStyle = '#6d6b66'; c.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 60; i++) { const x = r() * 1024, y = r() * 1024, s = 60 + r() * 220, g = c.createRadialGradient(x, y, 0, x, y, s), d = r() > 0.5; g.addColorStop(0, d ? 'rgba(30,27,24,.20)' : 'rgba(190,182,168,.10)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(0, 0, 1024, 1024); }
  speckle(c, r, 26000, 1024, 1024, 0.09);
  c.strokeStyle = 'rgba(24,22,20,.75)'; c.lineWidth = 3; for (const p of [256, 768]) { c.beginPath(); c.moveTo(p, 0); c.lineTo(p, 1024); c.moveTo(0, p); c.lineTo(1024, p); c.stroke(); }
  c.lineWidth = 1; for (let i = 0; i < 13; i++) { let x = r() * 1024, y = r() * 1024, a = r() * 7; for (let k = 0; k < 26; k++) { c.strokeStyle = `rgba(20,18,16,${0.5 - k * 0.018})`; c.beginPath(); c.moveTo(x, y); a += (r() - 0.5) * 0.9; x += Math.cos(a) * 7; y += Math.sin(a) * 7; c.lineTo(x, y); c.stroke(); } }
  // painted ring, worn
  c.save(); c.translate(512, 560); c.strokeStyle = 'rgba(226,168,36,.78)'; c.lineWidth = 13; c.beginPath(); c.arc(0, 0, 214, 0, 7); c.stroke(); c.lineWidth = 3; c.beginPath(); c.arc(0, 0, 196, 0, 7); c.stroke();
  c.globalCompositeOperation = 'destination-over'; c.restore();
  for (let i = 0; i < 1500; i++) { const a = r() * 7, q = 214 + (r() - 0.5) * 34; c.fillStyle = `rgba(104,101,95,${0.3 + r() * 0.6})`; c.fillRect(512 + Math.cos(a) * q, 560 + Math.sin(a) * q, 2 + r() * 7, 1 + r() * 4); }
});
const wallTex = () => canvas(512, 512, (c, r) => {
  const g = c.createLinearGradient(0, 0, 0, 512); g.addColorStop(0, '#39444a'); g.addColorStop(0.62, '#445057'); g.addColorStop(0.625, '#7c3a22'); g.addColorStop(0.66, '#7c3a22'); g.addColorStop(0.665, '#2d3438'); g.addColorStop(1, '#22282b'); c.fillStyle = g; c.fillRect(0, 0, 512, 512);
  for (let x = 0; x < 512; x += 32) { c.fillStyle = 'rgba(0,0,0,.28)'; c.fillRect(x, 0, 5, 512); c.fillStyle = 'rgba(255,255,255,.07)'; c.fillRect(x + 5, 0, 4, 512); }
  for (let i = 0; i < 50; i++) { const x = r() * 512, y = r() * 420, l = 20 + r() * 110; const q = c.createLinearGradient(0, y, 0, y + l); q.addColorStop(0, 'rgba(110,56,26,.5)'); q.addColorStop(1, 'rgba(110,56,26,0)'); c.fillStyle = q; c.fillRect(x, y, 1 + r() * 4, l); }
  speckle(c, r, 9000, 512, 512, 0.09);
}, 11);
const woodTex = () => canvas(256, 256, (c, r) => {
  c.fillStyle = '#9a7146'; c.fillRect(0, 0, 256, 256); for (let i = 0; i < 260; i++) { c.fillStyle = `rgba(${r() > 0.5 ? '60,36,14' : '214,170,110'},${r() * 0.2})`; c.fillRect(0, r() * 256, 256, 1 + r() * 2); }
  c.fillStyle = 'rgba(30,18,8,.85)'; for (const y of [62, 126, 190]) c.fillRect(0, y, 256, 3);
  c.fillStyle = '#7f5a34'; c.fillRect(0, 0, 256, 26); c.fillRect(0, 230, 256, 26); c.fillRect(0, 0, 26, 256); c.fillRect(230, 0, 26, 256); c.strokeStyle = 'rgba(25,14,6,.7)'; c.lineWidth = 2; c.strokeRect(26, 26, 204, 204);
  c.fillStyle = '#2b2520'; for (const x of [13, 243]) for (const y of [13, 60, 128, 196, 243]) { c.beginPath(); c.arc(x, y, 3.2, 0, 7); c.fill(); }
  c.save(); c.translate(128, 128); c.rotate(-0.09); c.font = '700 44px "Barlow Condensed",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = 'rgba(28,20,14,.78)'; c.fillText('THIS END', 0, -20); c.fillText('PROBABLY', 0, 22); c.restore();
}, 5);
const hazard = () => canvas(128, 128, (c, r) => { c.fillStyle = '#d99a1c'; c.fillRect(0, 0, 128, 128); c.fillStyle = '#1b1b1b'; for (let i = -1; i < 4; i++) { c.beginPath(); c.moveTo(i * 64, 128); c.lineTo(i * 64 + 32, 128); c.lineTo(i * 64 + 160, 0); c.lineTo(i * 64 + 128, 0); c.fill(); } speckle(c, r, 1400, 128, 128, 0.25); }, 3);
const metalTex = () => canvas(256, 256, (c, r) => { c.fillStyle = '#59636a'; c.fillRect(0, 0, 256, 256); for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { c.save(); c.translate(x * 32 + 16, y * 32 + 16); c.rotate((x + y) % 2 ? 0.78 : -0.78); c.fillStyle = 'rgba(210,220,226,.33)'; c.fillRect(-9, -2.5, 18, 4); c.fillStyle = 'rgba(0,0,0,.4)'; c.fillRect(-9, 1.5, 18, 2); c.restore(); } speckle(c, r, 4500, 256, 256, 0.14); }, 9);

const box = (hx: number, hy: number, hz: number, x: number, y: number, z: number, uv = 0, ry = 0, rz = 0) => {
  const g = new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2);
  if (uv) { const p = g.attributes.position!, n = g.attributes.normal!, u = g.attributes.uv!; for (let i = 0; i < p.count; i++) { const a = Math.abs(n.getX(i)) > 0.5 ? [p.getZ(i), p.getY(i)] : Math.abs(n.getY(i)) > 0.5 ? [p.getX(i), p.getZ(i)] : [p.getX(i), p.getY(i)]; u.setXY(i, a[0]! * uv, a[1]! * uv); } }
  if (rz) g.rotateZ(rz); if (ry) g.rotateY(ry); g.translate(x, y, z); return g;
};
const tint = (g: THREE.BufferGeometry, hex: string) => { const c = new THREE.Color(hex), n = g.attributes.position!.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); if (!g.index) { g.setIndex([...Array(n).keys()]); } return g; };
const cyl = (r: number, h: number, x: number, y: number, z: number, seg = 14, r2 = r) => { const g = new THREE.CylinderGeometry(r2, r, h, seg); g.translate(x, y, z); return g; };

export const propGeometry = { crate: null as THREE.BufferGeometry | null, can: null as THREE.BufferGeometry | null, knife: null as THREE.BufferGeometry | null };
export function makeProps() {
  const wood = woodTex(), crate = new THREE.MeshStandardMaterial({ map: wood, roughness: 0.85 }), can = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.45 });
  propGeometry.crate = mergeGeometries([box(0.262, 0.262, 0.262, 0, 0, 0)])!;
  const cg = [tint(cyl(0.12, 0.26, 0, 0, 0, 20), '#b9bfc2'), tint(cyl(0.1215, 0.15, 0, -0.01, 0, 20), '#c4441c'), tint(cyl(0.125, 0.018, 0, 0.132, 0, 20), '#8d9396'), tint(cyl(0.125, 0.018, 0, -0.132, 0, 20), '#8d9396'), tint(cyl(0.122, 0.035, 0, 0.0, 0, 20), '#efe6d0')];
  propGeometry.can = mergeGeometries(cg)!;
  const blade = new THREE.CylinderGeometry(0.002, 0.026, 0.2, 4, 1).scale(1, 1, 0.16).translate(0.004, 0.07, 0); propGeometry.knife = mergeGeometries([tint(blade, '#dfe6ea'), tint(box(0.03, 0.007, 0.012, 0, -0.035, 0), '#8d9396'), tint(box(0.013, 0.058, 0.011, 0, -0.098, 0), '#a3221a')])!;
  const knife = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.2, metalness: 0.6 }); return { crate, can, knife };
}

/** A piece of the plant that steps aside when it comes between the camera and the action. */
export interface Screen { mesh: THREE.Object3D; box: THREE.Box3 }
export interface Plant { group: THREE.Group; lamps: THREE.Object3D[]; screens: Screen[]; walls: Record<'n' | 's' | 'e' | 'w', THREE.Object3D>; roof: THREE.Object3D; glow: THREE.PointLight; tick(t: number): void }
const lavaTex = () => canvas(512, 256, (c, r) => {
  // Every mark is drawn at its wrapped positions too, so the tile has no seams as it drifts.
  const wrap = (f: (ox: number, oy: number) => void) => { for (const ox of [-512, 0, 512]) for (const oy of [-256, 0, 256]) f(ox, oy); };
  c.fillStyle = '#ff6a10'; c.fillRect(0, 0, 512, 256);
  const streak = (n: number, len: number, w: number, col: string) => { for (let i = 0; i < n; i++) { const x = r() * 512, y = r() * 256, L = len * (0.4 + r()), a = (r() - 0.5) * 0.9, b = (r() - 0.5) * 0.9; c.strokeStyle = col; c.lineWidth = w * (0.3 + r()); c.lineCap = 'round'; wrap((ox, oy) => { c.beginPath(); c.moveTo(x + ox, y + oy); c.bezierCurveTo(x + ox + L * 0.33, y + oy + a * 26, x + ox + L * 0.66, y + oy + b * 26, x + ox + L, y + oy + (a + b) * 9); c.stroke(); }); } };
  c.filter = 'blur(5px)'; streak(46, 170, 20, 'rgba(255,150,30,.8)'); streak(26, 130, 14, 'rgba(255,226,128,.85)'); c.filter = 'blur(1.5px)'; streak(60, 90, 5, 'rgba(150,34,4,.5)'); streak(34, 60, 3, 'rgba(70,16,6,.6)'); streak(30, 80, 2.4, 'rgba(255,250,214,.9)'); c.filter = 'none';
}, 17);

export function buildArena(): Plant {
  const group = new THREE.Group(), H = ARENA.half, W = 7.4, TOP = ARENA.ledge.top;
  const add = (gs: THREE.BufferGeometry[], m: THREE.Material, cast = false, to: THREE.Object3D = group) => { const x = new THREE.Mesh(mergeGeometries(gs)!, m); x.castShadow = cast; x.receiveShadow = true; x.matrixAutoUpdate = false; to.add(x); return x; };
  const mt = metalTex(), metal = new THREE.MeshStandardMaterial({ map: mt, roughness: 0.5, metalness: 0.55 }), hz = new THREE.MeshStandardMaterial({ map: hazard(), roughness: 0.7 }), paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.15 }), hot = new THREE.MeshBasicMaterial({ vertexColors: true });
  const rot = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, rz = 0) => { if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); g.translate(x, y, z); return g; }, Q = Math.PI / 2;
  const fl = new THREE.PlaneGeometry(H * 2, H * 2); fl.rotateX(-Q); add([fl], new THREE.MeshStandardMaterial({ map: floorTex(), roughness: 0.78, metalness: 0.04 }));
  // Walls face inward only, so the camera can look through them from outside.
  add([0, 1, 2, 3].map((k) => { const g = new THREE.PlaneGeometry(H * 2, W), u = g.attributes.uv!; for (let j = 0; j < u.count; j++) u.setX(j, u.getX(j) * 5); g.translate(0, W / 2, -H); g.rotateY((k * Math.PI) / 2); return g; }), new THREE.MeshStandardMaterial({ map: wallTex(), roughness: 0.8, metalness: 0.15 }));

  const screens: Screen[] = [], piece = (box3: [number, number, number, number, number, number], parts: [THREE.BufferGeometry[], THREE.Material, boolean?][]) => { const g = new THREE.Group(); for (const [gs, m, cast] of parts) if (gs.length) add(gs, m, !!cast, g); group.add(g); screens.push({ mesh: g, box: new THREE.Box3(new THREE.Vector3(box3[0], box3[1], box3[2]), new THREE.Vector3(box3[3], box3[4], box3[5])) }); };
  for (const b of BOXES) {
    const { x, y, z } = b.at, k = b.half, x0 = x - k.x, x1 = x + k.x, z0 = z - k.z, z1 = z + k.z, s = Math.sign(x) || 1;
    const p: THREE.BufferGeometry[] = [], h: THREE.BufferGeometry[] = [], hotG: THREE.BufferGeometry[] = [];
    if (b.look === 'platform') {
      p.push(tint(box(k.x, TOP / 2 - 0.05, k.z - 0.03, 0, TOP / 2 - 0.05, z - 0.03), '#262e33')); for (let i = 0; i < 9; i++) p.push(tint(box(0.07, TOP / 2 - 0.05, 0.05, -6.4 + i * 1.6, TOP / 2 - 0.05, z1 - 0.045), '#4c585f')); for (let i = 0; i < 8; i++) p.push(tint(box(0.55, 0.62, 0.012, -5.6 + i * 1.6, 1.05, z1 - 0.055), i % 3 === 1 ? '#6d3a26' : '#36434a'));
      piece([x0, 0, z0, x1, TOP, z1], [[[box(k.x, 0.05, k.z, x, TOP - 0.05, z, 0.8)], metal, true], [p, paint], [[box(6.5, 0.055, 0.012, 0, TOP - 0.055, z1 + 0.004, 3)], hz]]);
    } else if (b.look === 'ramp') {
      // Steps drawn over a smooth slope, each one straddling it so boots sink and float by at most half a rise.
      const n = STAIR.steps, rise = TOP / n, run = (STAIR.toe - STAIR.back) / n, m: THREE.BufferGeometry[] = [], in1 = x - s * (k.x - 0.03);
      for (let i = 0; i < n; i++) { const top = (i + 0.72) * rise, zc = STAIR.toe - (i + 0.5) * run; m.push(box(k.x - 0.05, 0.025, run / 2, x, top - 0.025, zc, 0.8)); p.push(tint(box(k.x - 0.05, top / 2, 0.012, x, top / 2 - 0.02, zc + run / 2 - 0.014), '#20272b'), tint(box(k.x - 0.05, 0.007, 0.02, x, top + 0.004, zc + run / 2 - 0.022), '#d9a330')); }
      const L = Math.hypot(TOP, STAIR.toe - STAIR.back), mid = (STAIR.toe + STAIR.back) / 2; const str = new THREE.BoxGeometry(0.06, 0.3, L); p.push(tint(rot(str, in1, TOP / 2 - 0.03, mid, RAMP_TILT), '#c28f22'));
      const fill = new THREE.BufferGeometry(); fill.setAttribute('position', new THREE.Float32BufferAttribute([in1, 0, STAIR.toe, in1, 0, STAIR.back, in1, TOP - 0.1, STAIR.back], 3)); fill.setAttribute('normal', new THREE.Float32BufferAttribute([-s, 0, 0, -s, 0, 0, -s, 0, 0], 3)); fill.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1], 2)); if (s > 0) fill.setIndex([0, 2, 1]); else fill.setIndex([0, 1, 2]); p.push(tint(fill, '#2b353a'));
      // A handrail on the wall side, where nobody can trip on it.
      const wx = s * (H - 0.1); p.push(tint(rot(new THREE.CylinderGeometry(0.025, 0.025, L, 6), wx, TOP / 2 + 0.95, mid, Q + RAMP_TILT), '#d9a330')); for (let i = 0; i < 4; i++) { const t = (i + 0.5) / 4; p.push(tint(cyl(0.018, 0.95, wx, TOP * t + 0.475, STAIR.toe - t * (STAIR.toe - STAIR.back), 5), '#d9a330')); }
      piece([x0, 0, STAIR.back, x1, TOP * 0.8, STAIR.toe - 0.8], [[m, metal, true], [p, paint]]);
    } else if (b.look === 'rail') {
      const y0 = TOP, yt = y + k.y; for (const yy of [yt - 0.03, y0 + 0.32]) p.push(tint(rot(new THREE.CylinderGeometry(0.03, 0.03, k.x * 2, 6), x, yy, z, 0, Q), '#e0a52c')); p.push(tint(box(k.x, 0.07, 0.012, x, y0 + 0.07, z), '#2b353a')); for (let i = 0; i < 5; i++) p.push(tint(cyl(0.028, k.y * 2, x0 + 0.03 + (i / 4) * (k.x * 2 - 0.06), y, z, 6), '#e0a52c'));
      piece([x0, y0, z0, x1, yt, z1], [[p, paint, true]]);
    } else if (b.look === 'kerb') { p.push(tint(box(k.x, k.y - 0.01, k.z - 0.01, x, y - 0.01, z), '#4a4038')); h.push(box(k.x, 0.012, k.z, x, y + k.y - 0.012, z, 1.4), box(k.x, 0.06, 0.01, x, 0.26, z0 + 0.004, 1.4)); add(p, paint); add(h, hz); }
    else if (b.look === 'roller') {
      p.push(tint(box(k.x, 0.52, k.z - 0.04, x, 0.52, z), '#2f4b4f'), tint(box(k.x, 0.2, 0.09, x, 1.24, z0 + 0.09), '#c28f22'), tint(box(k.x, 0.2, 0.09, x, 1.24, z1 - 0.09), '#c28f22')); for (let i = 0; i < 5; i++) p.push(tint(box(0.06, 0.5, 0.03, x0 + 0.5 + i * 1.1, 0.5, z0 + 0.02), '#456a6e'));
      for (let i = 0; i < 10; i++) p.push(tint(rot(new THREE.CylinderGeometry(0.2, 0.2, k.z * 2 - 0.36, 10), x0 + 0.32 + i * 0.54, 1.23, z, Q), i % 2 ? '#77838a' : '#8d989e'));
      const bx = x + s * 0.4; hotG.push(tint(box(1.5, 0.05, 0.32, bx, 1.48, z), '#ff6a1c')); p.push(tint(box(0.3, 0.42, 0.3, s * 9, 1.8, z + 0.6), '#8f4027'));
      piece([x0, 0, z0, x1, 1.45, z1], [[p, paint, true], [hotG, hot]]);
    } else if (b.look === 'press') {
      const f = x - s * k.x; p.push(tint(box(k.x, 0.32, k.z, x, 0.32, z), '#2f4b4f'), tint(box(k.x, 0.24, k.z, x, 1.41, z), '#3c6266'), tint(box(k.x - 0.12, 0.27, k.z - 0.55, x, 0.91, z), '#1a2023')); for (const dz of [-1, 1]) p.push(tint(cyl(0.17, 1.65, f + s * 0.24, 0.83, z + dz * (k.z - 0.24), 10), '#a7b2b7'), tint(cyl(0.21, 0.1, f + s * 0.24, 1.6, z + dz * (k.z - 0.24), 10), '#c28f22')); h.push(box(0.01, 0.07, k.z, f - s * 0.004, 0.56, z, 1.6)); hotG.push(tint(box(0.3, 0.07, 0.6, x - s * 0.2, 0.72, z), '#ff7a24'));
      p.push(tint(cyl(0.3, 1.5, x + s * 0.2, 2.4, z, 12), '#5d6a70'), tint(cyl(0.12, 2.6, x + s * 0.35, 4.2, z + 0.7, 8), '#8f4027'));
      piece([x0, 0, z0, x1, 1.65, z1], [[p, paint, true], [h, hz], [hotG, hot]]);
    }
  }
  // The steel, the ladle that feeds it and the spill of light in front.
  const lava = lavaTex(); lava.repeat.set(1.6, 1.1); const lavaM = new THREE.MeshBasicMaterial({ map: lava }), pool = new THREE.PlaneGeometry(STEEL.maxX - STEEL.minX, STEEL.maxZ - STEEL.minZ); pool.rotateX(-Q); pool.translate(0, STEEL.surface, (STEEL.minZ + STEEL.maxZ) / 2); group.add(new THREE.Mesh(pool, lavaM));
  const gl = canvas(128, 64, (c) => { const g = c.createLinearGradient(0, 0, 0, 64); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(255,255,255,1)'); c.fillStyle = '#000'; c.fillRect(0, 0, 128, 64); c.fillStyle = g; c.fillRect(0, 0, 128, 64); const e = c.createLinearGradient(0, 0, 128, 0); e.addColorStop(0, '#000'); e.addColorStop(0.25, 'rgba(0,0,0,0)'); e.addColorStop(0.75, 'rgba(0,0,0,0)'); e.addColorStop(1, '#000'); c.fillStyle = e; c.fillRect(0, 0, 128, 64); }, 1, false);
  const spill = new THREE.MeshBasicMaterial({ color: '#ff5a12', map: gl, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }), sg = new THREE.PlaneGeometry(10, 3.6); sg.rotateX(-Q); sg.translate(0, 0.004, 4.75); const spillM = new THREE.Mesh(sg, spill); spillM.renderOrder = -1; group.add(spillM); // under the blood, not over it
  const wallGlow = new THREE.PlaneGeometry(13, 5), wu = wallGlow.attributes.uv!; for (let j = 0; j < wu.count; j++) wu.setY(j, 1 - wu.getY(j)); wallGlow.rotateY(Math.PI); wallGlow.translate(0, 2.5, H - 0.02);
  const walls = { n: new THREE.Group(), s: new THREE.Group(), e: new THREE.Group(), w: new THREE.Group() }; for (const g of Object.values(walls)) group.add(g); walls.s.add(new THREE.Mesh(wallGlow, spill));
  const S: THREE.BufferGeometry[] = [], SH: THREE.BufferGeometry[] = [], N: THREE.BufferGeometry[] = [], E: THREE.BufferGeometry[] = [], WW: THREE.BufferGeometry[] = [];
  const LZ = 8.75, LY = 4.5; S.push(tint(cyl(0.62, 1.15, 0, LY, LZ, 16, 0.78), '#3a3431'), tint(cyl(0.83, 0.12, 0, LY + 0.5, LZ, 16), '#6d3a26'), tint(cyl(0.7, 0.1, 0, LY - 0.2, LZ, 16, 0.72), '#6d3a26')); for (const d of [-1, 1]) S.push(tint(box(0.05, 0.95, 0.09, d * 0.92, LY + 1.05, LZ), '#c28f22')); S.push(tint(box(1.05, 0.1, 0.14, 0, LY + 2, LZ), '#c28f22'), tint(cyl(0.03, 0.9, 0, LY + 2.5, LZ, 6), '#8d989e'));
  SH.push(tint(cyl(0.7, 0.02, 0, LY + 0.57, LZ, 16), '#ffd27a'), tint(cyl(0.05, LY - 0.55 - STEEL.surface, 0, (LY - 0.55 + STEEL.surface) / 2, LZ, 8, 0.075), '#fff0bf'), tint(cyl(0.26, 0.03, 0, STEEL.surface + 0.015, LZ, 14), '#fff6d8'));
  for (const [xx, r] of [[-7.6, 0.45], [7.8, 0.5]] as const) S.push(tint(cyl(r, 5, xx, 4.6, H - 0.6, 14), '#46545b'), tint(cyl(r + 0.04, 0.12, xx, 3.4, H - 0.6, 14), '#8f4027'), tint(cyl(r + 0.04, 0.12, xx, 5.2, H - 0.6, 14), '#8f4027'));
  for (const [yy, c] of [[5.1, '#6e7a80'], [5.4, '#8f4027'], [4.75, '#c28f22']] as const) N.push(tint(rot(new THREE.CylinderGeometry(0.075, 0.075, H * 2, 8), 0, yy, -H + 0.16, 0, Q), c)); for (const xx of [-4.4, 4.4]) { N.push(tint(box(0.95, 1.05, 0.04, xx, TOP + 1.05, -H + 0.05), '#2a3135')); for (let i = 0; i < 7; i++) N.push(tint(box(0.92, 0.012, 0.012, xx, TOP + 0.12 + i * 0.3, -H + 0.1), '#59646b')); }
  for (const [list, sx] of [[E, 1], [WW, -1]] as const) { for (const zz of [-0.4, 5.4]) list.push(tint(box(0.13, W / 2, 0.16, sx * (H - 0.13), W / 2, zz), '#4c585f'), tint(box(0.16, 0.5, 0.18, sx * (H - 0.14), 0.5, zz), '#d9a330')); list.push(tint(box(0.1, 0.5, 0.38, sx * (H - 0.1), 1.55, 0.4), '#7a868c'), tint(box(0.02, 0.05, 0.05, sx * (H - 0.21), 1.75, 0.5), '#d8331f'), tint(box(0.02, 0.05, 0.05, sx * (H - 0.21), 1.75, 0.3), '#4fae52')); }
  add(S, paint, false, walls.s); add(SH, hot, false, walls.s); add(N, paint, false, walls.n); add(E, paint, false, walls.e); add(WW, paint, false, walls.w);
  // Up top: crane rails and trusses. Gone when the camera is up there with them.
  const R: THREE.BufferGeometry[] = [tint(box(H, 0.16, 0.12, 0, 7.05, 8.75), '#c28f22')]; for (const sx of [-1, 1]) R.push(tint(box(0.1, 0.16, H, sx * 8.9, 6.7, 0), '#5d6a70')); for (let i = 0; i < 4; i++) { const zz = -7 + i * 4.4; R.push(tint(box(H, 0.07, 0.07, 0, 6.3, zz), '#39464d'), tint(box(H, 0.07, 0.07, 0, 7.1, zz), '#39464d')); for (let j = 0; j < 12; j++) R.push(tint(rot(new THREE.BoxGeometry(0.06, 1.15, 0.05), -8.7 + j * 1.58, 6.7, zz, 0, j % 2 ? 0.78 : -0.78), '#39464d')); }
  const roof = add(R, paint);

  const letters = (w: number, h: number, draw: (c: CanvasRenderingContext2D, r: () => number) => void, px: number, py: number, pw: number, ph: number, seed: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), new THREE.MeshStandardMaterial({ map: canvas(w, h, draw, seed), transparent: true, roughness: 0.9 })); m.position.set(px, py, H - 0.03); m.rotation.y = Math.PI; walls.s.add(m); };
  letters(1024, 320, (c, r) => { c.clearRect(0, 0, 1024, 320); c.fillStyle = '#e9e0cb'; c.font = '700 300px "Barlow Condensed",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('DUME', 512, 158); c.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 2600; i++) { c.fillStyle = `rgba(0,0,0,${r()})`; c.fillRect(r() * 1024, r() * 320, r() * 9, r() * 3); } }, 4.2, 4.1, 4.4, 1.37, 21);
  letters(1024, 96, (c) => { c.fillStyle = '#d99a1c'; c.font = '600 62px "Barlow Condensed",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('0  DAYS  WITHOUT  AN  INCIDENT', 512, 50); }, 4.2, 3.2, 4.4, 0.41, 2);
  letters(1024, 200, (c) => { c.fillStyle = '#d99a1c'; c.font = '700 104px "Barlow Condensed",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('MOLTEN STEEL', 512, 58); c.fillStyle = '#e9e0cb'; c.font = '600 64px "Barlow Condensed",sans-serif'; c.fillText('NO SWIMMING', 512, 152); }, -4, 3.5, 3.4, 0.66, 3);
  const lamps: THREE.Object3D[] = [], lampM = new THREE.MeshStandardMaterial({ color: '#20262a', roughness: 0.5, metalness: 0.6, side: THREE.DoubleSide }), bulb = new THREE.MeshBasicMaterial({ color: '#e8f1ff' });
  for (const [x, z] of [[-3.4, -1], [3.2, 1]] as const) { const g = new THREE.Group(), shade = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.5, 0.3, 18, 1, true), lampM), b = new THREE.Mesh(new THREE.CircleGeometry(0.36, 16), bulb), rod = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.4, 5), lampM); b.rotation.x = Q; b.position.y = -0.1; rod.position.y = 0.8; g.add(shade, b, rod); g.position.set(x, 5.2, z); group.add(g); lamps.push(g); }
  const glow = new THREE.PointLight('#ff7a2a', 26, 11, 1.7); glow.position.set(0, 1.5, 7.6); group.add(glow);
  return { group, lamps, screens, walls, roof, glow, tick: (t) => { lava.offset.set(t * 0.03, Math.sin(t * 0.21) * 0.05); const f = 1 + Math.sin(t * 5.1) * 0.03 + Math.sin(t * 13.7) * 0.02; lavaM.color.setScalar(1.05 * f); glow.intensity = 26 * f; spill.opacity = 0.34 * f; } };
}
