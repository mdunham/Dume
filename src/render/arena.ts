// Workshop set dressing. Everything is procedural and merged by material to keep draw calls low.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ARENA, BOXES, RAMP_TILT } from '../sim/arena.ts';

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

export function buildArena(): { group: THREE.Group; lamps: THREE.Object3D[]; east: THREE.Object3D; north: THREE.Object3D } {
  const group = new THREE.Group(), H = ARENA.half, add = (gs: THREE.BufferGeometry[], m: THREE.Material, cast = false, receive = true) => { const x = new THREE.Mesh(mergeGeometries(gs)!, m); x.castShadow = cast; x.receiveShadow = receive; x.matrixAutoUpdate = false; group.add(x); return x; };
  const fl = new THREE.PlaneGeometry(H * 2, H * 2); fl.rotateX(-Math.PI / 2); add([fl], new THREE.MeshStandardMaterial({ map: floorTex(), roughness: 0.82, metalness: 0.02 }));
  const wt = wallTex(), wallM = new THREE.MeshStandardMaterial({ map: wt, roughness: 0.8, metalness: 0.15, side: THREE.FrontSide });
  // Walls face inward only, so the camera can look through them from outside.
  const walls = [0, 1, 2, 3].map((i) => { const g = new THREE.PlaneGeometry(H * 2, 5.4); const u = g.attributes.uv!; for (let k = 0; k < u.count; k++) u.setX(k, u.getX(k) * 4); g.translate(0, 2.7, -H); g.rotateY((i * Math.PI) / 2); return g; }); add(walls, wallM);
  const mt = metalTex(), metal = new THREE.MeshStandardMaterial({ map: mt, roughness: 0.5, metalness: 0.55 }), hz = new THREE.MeshStandardMaterial({ map: hazard(), roughness: 0.7 }), paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.12 });
  const m: THREE.BufferGeometry[] = [], h: THREE.BufferGeometry[] = [], p: THREE.BufferGeometry[] = [], east: THREE.BufferGeometry[] = [], north: THREE.BufferGeometry[] = [];
  for (const b of BOXES) {
    const { x, y, z } = b.at, k = b.half;
    if (b.look === 'platform') { m.push(box(k.x, 0.05, k.z, x, y * 2 - 0.05, z, 0.8)); h.push(box(0.012, 0.055, k.z, x + k.x + 0.004, y * 2 - 0.055, z, 3), box(k.x, 0.055, 0.012, x, y * 2 - 0.055, z + k.z + 0.004, 3)); p.push(tint(box(k.x - 0.02, y - 0.06, k.z - 0.02, x, y - 0.05, z), '#30383d')); for (let i = -2; i <= 2; i++) p.push(tint(box(0.04, y - 0.05, 0.02, x + i * 1.2, y - 0.04, z + k.z), '#59646b')); }
    if (b.look === 'ramp') { m.push(box(k.x, k.y, k.z, x, y, z, 0.8, 0, RAMP_TILT)); }
    if (b.look === 'bench') { east.push(tint(box(k.x + 0.05, 0.045, k.z + 0.05, x, y * 2 - 0.045, z), '#8b6238')); for (const sx of [-1, 1]) for (const sz of [-1, 1]) east.push(tint(box(0.045, y - 0.05, 0.045, x + sx * (k.x - 0.06), y - 0.05, z + sz * (k.z - 0.06)), '#2c3236')); east.push(tint(box(k.x - 0.05, 0.02, k.z - 0.08, x, 0.25, z), '#4a4f52'), tint(box(0.18, 0.11, 0.26, x + 0.12, y * 2 + 0.11, z + 0.85), '#b5281c'), tint(box(0.05, 0.02, 0.1, x + 0.12, y * 2 + 0.25, z + 0.85), '#222'), tint(box(0.12, 0.1, 0.08, x - 0.3, y * 2 + 0.1, z - 1), '#3d5a73'), tint(cyl(0.05, 0.12, x - 0.1, y * 2 + 0.06, z + 0.1), '#e7e2d4'), tint(box(0.22, 0.14, 0.2, x + 0.1, 0.41, z - 0.6), '#5b4a34'), tint(box(0.18, 0.1, 0.24, x, 0.37, z + 0.4), '#2f5d46')); }
    if (b.look === 'lockers') { for (let i = 0; i < 4; i++) { const zz = z - k.z + 0.3 + i * 0.6; east.push(tint(box(k.x, k.y, 0.292, x, y, zz), i === 2 ? '#8a3b22' : '#3f6170'), tint(box(0.008, 0.05, 0.012, x - k.x - 0.008, 1.05, zz + 0.2), '#c9cdd0')); for (let j = 0; j < 4; j++) east.push(tint(box(0.004, 0.008, 0.14, x - k.x - 0.003, 1.62 + j * 0.05, zz), '#1c2528')); } }
    if (b.look === 'pillar') { p.push(tint(box(k.x, k.y, k.z, x, y, z), '#565c5e')); h.push(box(k.x + 0.012, 0.45, k.z + 0.012, x, 0.75, z, 2.2)); }
  }
  // Pegboard with tools, shelves, pipes and a stack of tyres: dressing only, outside the fight.
  east.push(tint(box(0.03, 0.75, 1.5, H - 0.05, 1.95, -3.2), '#a4814f'));
  for (let i = 0; i < 7; i++) { const z = -4.4 + i * 0.4, l = 0.16 + ((i * 37) % 10) / 45; east.push(tint(box(0.012, l, 0.02, H - 0.1, 2.05, z), i % 3 ? '#9aa3a8' : '#5d4630'), tint(box(0.02, 0.045, 0.062, H - 0.1, 2.05 + l, z), i % 2 ? '#9aa3a8' : '#a3301c')); }
  for (const y of [4.3, 4.55]) { const g = cyl(0.06, H * 2, 0, 0, 0, 10); g.rotateZ(Math.PI / 2); g.translate(0, y, -H + 0.12); north.push(tint(g, y > 4.4 ? '#9c4a22' : '#6e7a80')); }
  for (let i = 0; i < 4; i++) { const t = new THREE.TorusGeometry(0.27, 0.105, 8, 18); t.rotateX(Math.PI / 2); t.translate(-6.4 + (i % 2) * 0.05, 0.11 + i * 0.2, 5.9); p.push(tint(t, '#1b1c1d')); }
  north.push(tint(box(1.1, 1.35, 0.04, 2.6, 1.35, -H + 0.05), '#2a3135')); for (let i = 0; i < 9; i++) north.push(tint(box(1.06, 0.012, 0.012, 2.6, 0.15 + i * 0.3, -H + 0.1), '#59646b'));
  add(m, metal, true); add(h, hz); add(p, paint, true); const E = add(east, paint, true), N = add(north, paint);
  // Sign, painted on the back wall.
  const sign = canvas(1024, 320, (c, r) => { c.clearRect(0, 0, 1024, 320); c.fillStyle = '#e9e0cb'; c.font = '700 300px "Barlow Condensed",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('DUME', 512, 158); c.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 2600; i++) { c.fillStyle = `rgba(0,0,0,${r()})`; c.fillRect(r() * 1024, r() * 320, r() * 9, r() * 3); } for (const x of [306, 512, 718]) c.fillRect(x - 160, 0, 0, 0); }, 21);
  const sm = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.31), new THREE.MeshStandardMaterial({ map: sign, transparent: true, roughness: 0.9 })); sm.position.set(-1.2, 3.35, -H + 0.02); group.add(sm);
  const sub = canvas(1024, 96, (c) => { c.fillStyle = '#d99a1c'; c.font = '600 62px "Barlow Condensed",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('0  DAYS  WITHOUT  AN  INCIDENT', 512, 50); }, 2);
  const s2 = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.39), new THREE.MeshStandardMaterial({ map: sub, transparent: true, roughness: 0.9 })); s2.position.set(-1.2, 2.52, -H + 0.02); group.add(s2);
  const lamps: THREE.Object3D[] = []; const lampM = new THREE.MeshStandardMaterial({ color: '#20262a', roughness: 0.5, metalness: 0.6, side: THREE.DoubleSide }), bulb = new THREE.MeshBasicMaterial({ color: '#ffe7bd' });
  for (const [x, z] of [[-2.6, -1], [2.2, 0.6]] as const) { const g = new THREE.Group(); const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.42, 0.26, 20, 1, true), lampM), b = new THREE.Mesh(new THREE.CircleGeometry(0.3, 18), bulb), rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.6, 5), lampM); b.rotation.x = Math.PI / 2; b.position.y = -0.1; rod.position.y = 0.9; g.add(shade, b, rod); g.position.set(x, 4.5, z); group.add(g); lamps.push(g); }
  return { group, lamps, east: E, north: N };
}
