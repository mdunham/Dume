// The steel plant. The shapes are procedural and merged by material to keep draw calls low; the surfaces are scans.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ARENA, BOXES, RAMP_TILT, STAIR, STEEL } from '../sim/arena.ts';
import type { FighterLibrary } from './fighter.ts';

function rng(seed: number) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
function canvas(w: number, h: number, draw: (c: CanvasRenderingContext2D, r: () => number) => void, seed = 7, srgb = true) {
  const e = document.createElement('canvas'); e.width = w; e.height = h; draw(e.getContext('2d')!, rng(seed));
  const t = new THREE.CanvasTexture(e); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** What is painted, spilt and scorched on the floor, over its whole width. Colour in RGB, coverage in A. */
const marksTex = () => canvas(1024, 1024, (c, r) => {
  const k = 1024 / (ARENA.half * 2), at = (m: number) => (m + ARENA.half) * k, stroke = (col: string, w: number, f: () => void) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); f(); c.stroke(); };
  // Saw cuts between the slabs.
  for (const p of [-6.3, -2.1, 2.1, 6.3]) { stroke('rgba(12,11,10,.85)', 1.6, () => { c.moveTo(at(p), 0); c.lineTo(at(p), 1024); c.moveTo(0, at(p)); c.lineTo(1024, at(p)); }); }
  stroke('rgba(176,122,22,.92)', 7, () => c.arc(at(0), at(0.9), 4.0 * k, 0, 7)); stroke('rgba(176,122,22,.85)', 5, () => { c.moveTo(at(-9.5), at(5.95)); c.lineTo(at(9.5), at(5.95)); });
  // Oil, soot, tyre marks and the odd weld burn.
  for (let i = 0; i < 26; i++) { const x = r() * 1024, y = r() * 1024, s = 10 + r() ** 3 * 90, g = c.createRadialGradient(x, y, 0, x, y, s); g.addColorStop(0, `rgba(13,11,9,${0.35 + r() * 0.4})`); g.addColorStop(0.6, 'rgba(15,12,10,.25)'); g.addColorStop(1, 'rgba(15,12,10,0)'); c.fillStyle = g; c.beginPath(); c.ellipse(x, y, s, s * (0.5 + r() * 0.5), r() * 3, 0, 7); c.fill(); }
  c.filter = 'blur(2px)'; for (let i = 0; i < 9; i++) { const x = r() * 1024, y = 260 + r() * 560, L = 120 + r() * 260, a = r() * 6.3, b = (r() - 0.5) * 1.6; for (const o of [0, 26]) for (let j = 0; j < 4; j++) stroke(`rgba(14,13,12,${0.1 + r() * 0.1})`, 2.4, () => { const n = o + j * 3; for (let t = 0; t <= 1; t += 0.05) { const h = a + b * t, px = x + Math.cos(a + b * t * 0.5) * L * t - Math.sin(h) * n, py = y + Math.sin(a + b * t * 0.5) * L * t + Math.cos(h) * n; if (t) c.lineTo(px, py); else c.moveTo(px, py); } }); } c.filter = 'none';
}, 23);
/** Light that never moves: pools under the lamps, dark corners, the scorched strip by the trough. */
const bakeTex = () => canvas(256, 256, (c) => {
  const k = 256 / (ARENA.half * 2), at = (m: number) => (m + ARENA.half) * k; c.fillStyle = '#6a6a6a'; c.fillRect(0, 0, 256, 256);
  const pool = (x: number, z: number, m: number, a: number, col: string) => { const g = c.createRadialGradient(at(x), at(z), 0, at(x), at(z), m * k); g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(0.45, `rgba(${col},${a * 0.55})`); g.addColorStop(1, `rgba(${col},0)`); c.fillStyle = g; c.fillRect(0, 0, 256, 256); };
  pool(0, 0.6, 7.5, 0.55, '255,248,236'); pool(-3.4, -1, 3.4, 0.4, '255,246,228'); pool(3.2, 1, 3.4, 0.4, '255,246,228');
  c.filter = `blur(${0.5 * k}px)`; c.fillStyle = 'rgba(0,0,0,.75)'; for (const b of BOXES) if (b.look !== 'rail' && b.look !== 'kerb') c.fillRect(at(b.at.x - b.half.x - 0.12), at((b.look === 'ramp' ? (STAIR.toe + STAIR.back) / 2 : b.at.z) - (b.look === 'ramp' ? 2.2 : b.half.z) - 0.1), (b.half.x * 2 + 0.24) * k, ((b.look === 'ramp' ? 2.2 : b.half.z) * 2 + 0.3) * k); c.strokeStyle = 'rgba(0,0,0,.85)'; c.lineWidth = 0.9 * k; c.strokeRect(0, 0, 256, 256); c.filter = 'none';
}, 1, false);
const hazard = () => canvas(128, 128, (c) => { c.fillStyle = '#c98c1a'; c.fillRect(0, 0, 128, 128); c.fillStyle = '#17171a'; for (let i = -1; i < 4; i++) { c.beginPath(); c.moveTo(i * 64, 128); c.lineTo(i * 64 + 32, 128); c.lineTo(i * 64 + 160, 0); c.lineTo(i * 64 + 128, 0); c.fill(); } }, 3);

type Surface = 'floor_c' | 'floor_n' | 'floor_r' | 'wall_c' | 'wall_n' | 'tread_c' | 'tread_n' | 'tread_r' | 'paint_m' | 'paint_n' | 'wood_c' | 'wood_n';
const SURFACES: Surface[] = ['floor_c', 'floor_n', 'floor_r', 'wall_c', 'wall_n', 'tread_c', 'tread_n', 'tread_r', 'paint_m', 'paint_n', 'wood_c', 'wood_n'];
/** Scanned surfaces and the room the metal reflects. */
export interface Skins { tex: Record<Surface, THREE.Texture>; probe: THREE.DataTexture }
export async function loadSkins(lib: FighterLibrary): Promise<Skins> {
  const { HDRLoader } = await import('three/examples/jsm/loaders/HDRLoader.js'), [list, probe] = await Promise.all([Promise.all(SURFACES.map((n) => lib.ktx2(`assets/plant/${n}.ktx2`))), new HDRLoader().loadAsync(`${import.meta.env.BASE_URL}assets/plant/probe.hdr`)]);
  probe.mapping = THREE.EquirectangularReflectionMapping; list.forEach((t, i) => { const n = SURFACES[i]!; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 6; t.colorSpace = n.endsWith('_c') ? THREE.SRGBColorSpace : THREE.NoColorSpace; });
  return { tex: Object.fromEntries(SURFACES.map((n, i) => [n, list[i]!])) as Skins['tex'], probe };
}
type Patch = { head?: string; vhead?: string; vert?: string; color?: string; rough?: string; metal?: string; emissive?: string; uniforms?: Record<string, { value: unknown }> };
const patch = (m: THREE.MeshStandardMaterial, key: string, p: Patch) => {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, p.uniforms); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vAt;\n${p.vhead ?? ''}`).replace('#include <project_vertex>', `#include <project_vertex>\nvAt=(modelMatrix*vec4(transformed,1.)).xyz;\n${p.vert ?? ''}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vAt;\n${p.head ?? ''}`).replace('#include <color_fragment>', `#include <color_fragment>\n${p.color ?? ''}`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${p.rough ?? ''}`).replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${p.metal ?? ''}`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${p.emissive ?? ''}`);
  }; m.customProgramCacheKey = () => key; return m;
};
/** Industrial enamel: the vertex colour is the coat, the scan says where it has chipped, run and rusted. */
const painted = (k: Skins, map: THREE.Texture | null = null, wear = 0.85) => patch(new THREE.MeshStandardMaterial({ vertexColors: true, map, normalMap: k.tex.paint_n, normalScale: new THREE.Vector2(1.1, 1.1), roughness: 1, metalness: 0 }), `paint${wear}`, {
  uniforms: { tPaint: { value: k.tex.paint_m } }, head: 'uniform sampler2D tPaint; float rs;',
  color: `vec3 pm=texture2D(tPaint,vNormalMapUv).rgb; float low=smoothstep(.5,0.,vAt.y); rs=clamp(pm.g*${wear.toFixed(2)}+low*.18*pm.r,0.,1.); diffuseColor.rgb*=pm.r*2.; vec3 ru=mix(vec3(.17,.062,.024),vec3(.055,.028,.017),pm.r*1.3); diffuseColor.rgb=mix(diffuseColor.rgb,ru,rs*.92); diffuseColor.rgb*=mix(1.,.5,low);`,
  rough: 'roughnessFactor=clamp(pm.b*.82+rs*.25,.22,1.);', metal: 'metalnessFactor=.18*(1.-rs);' });
/** Things straight out of the furnace: white at the heart, scaling over at the edges. */
const HEAT = `vec3 heat(float t){ return mix(mix(mix(vec3(.022,.012,.01),vec3(.75,.07,.008),smoothstep(.05,.4,t)),vec3(2.3,.52,.045),smoothstep(.35,.7,t)),vec3(3.6,1.75,.42),smoothstep(.68,1.05,t)); }`;
const molten = (k: Skins, clock: { value: number }) => { const m = new THREE.MeshBasicMaterial({ vertexColors: true }); m.onBeforeCompile = (s) => {
  s.uniforms.tNoise = { value: k.tex.paint_m }; s.uniforms.uT = clock; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <project_vertex>', '#include <project_vertex>\nvAt=(modelMatrix*vec4(transformed,1.)).xyz;');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vAt; uniform sampler2D tNoise; uniform float uT; ${HEAT}`).replace('#include <color_fragment>', `
    // Red says what kind of hot thing this is: 0 the bath, .5 a slab, 1 the pour.
    float kind=vColor.r, n=texture2D(tNoise,vAt.xz*.55+vAt.y*.3).r; float t;
    if(kind<.25){ vec2 q=vAt.xz*.1, d=vec2(uT*.012,sin(uT*.17)*.012); float a=texture2D(tNoise,q+d).r, b=texture2D(tNoise,q*1.9-d*1.7+a*.22).r, c=texture2D(tNoise,q*.7+d.yx+b*.16).b; float skin=smoothstep(.40,.50,a*.5+b*.5+(c-.6)*.25); float crack=1.-smoothstep(0.,.05,abs(a+b-1.02)); float pour=smoothstep(1.7,.2,distance(vAt.xz,vec2(0.,8.75))); t=mix(.8,.1+.3*b*c,skin*(1.-pour))+crack*.32*(1.-pour)+pour*.25+.05*sin(uT*2.+a*20.); }
    else if(kind<.75) t=.44+.5*n*vColor.g;
    else t=1.02+.1*sin(vAt.y*9.+uT*30.)*n;
    diffuseColor.rgb=heat(t);`);
  }; m.customProgramCacheKey = () => 'molten2'; return m; };

/** A box with a small chamfer, so its edges catch the light, and texture coordinates in metres. */
const box = (hx: number, hy: number, hz: number, x: number, y: number, z: number, uv = 0, ry = 0, rz = 0) => {
  const h = [hx, hy, hz], c = Math.min(0.016, Math.min(hx, hy, hz) * 0.3), k = uv || 0.6, P: number[] = [], N: number[] = [], U: number[] = [], I: number[] = [], jit = uv ? 0 : (x * 0.37 + z * 0.61 + y * 0.83) % 1;
  const face = (pts: number[][], n: number[]) => { const o = P.length / 3, m = n.map(Math.abs), ax = m[1]! > 0.5 ? 1 : m[0]! > m[2]! ? 0 : 2, L = Math.hypot(...n); for (const p of pts) { P.push(...p); N.push(n[0]! / L, n[1]! / L, n[2]! / L); U.push((ax === 0 ? p[2]! : p[0]!) * k + jit, (ax === 1 ? p[2]! : p[1]!) * k + jit); } const [a, b, d] = pts as [number[], number[], number[]], e = b.map((q, i) => q - a[i]!), f = d.map((q, i) => q - a[i]!), cr = (e[1]! * f[2]! - e[2]! * f[1]!) * n[0]! + (e[2]! * f[0]! - e[0]! * f[2]!) * n[1]! + (e[0]! * f[1]! - e[1]! * f[0]!) * n[2]!; for (let i = 1; i + 1 < pts.length; i++) if (cr > 0) I.push(o, o + i, o + i + 1); else I.push(o, o + i + 1, o + i); };
  for (let a = 0; a < 3; a++) for (const s of [-1, 1]) { const u = (a + 1) % 3, w = (a + 2) % 3, n = [0, 0, 0]; n[a] = s; face([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const p = [0, 0, 0]; p[a] = s * h[a]!; p[u] = i! * (h[u]! - c); p[w] = j! * (h[w]! - c); return p; }), n); }
  for (let a = 0; a < 3; a++) for (const s of [-1, 1]) for (const t of [-1, 1]) { const u = (a + 1) % 3, w = (a + 2) % 3, n = [0, 0, 0], q = (e: number, side: number) => { const p = [0, 0, 0]; p[a] = e * (h[a]! - c); p[u] = s * (h[u]! - (side ? c : 0)); p[w] = t * (h[w]! - (side ? 0 : c)); return p; }; n[u] = s; n[w] = t; face([q(-1, 0), q(1, 0), q(1, 1), q(-1, 1)], n); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I);
  if (rz) g.rotateZ(rz); if (ry) g.rotateY(ry); g.translate(x, y, z); return g;
};
/** Cylinder texture coordinates in metres too. */
const wrapUv = (g: THREE.BufferGeometry, r: number, h: number) => { const u = g.attributes.uv!, n = g.attributes.normal!; for (let i = 0; i < u.count; i++) { const cap = Math.abs(n.getY(i)) > 0.99; u.setXY(i, u.getX(i) * (cap ? r * 1.2 : Math.max(1, Math.round(r * 3.8))), u.getY(i) * (cap ? r * 1.2 : h * 0.6)); } return g; };
const tint = (g: THREE.BufferGeometry, hex: string) => { const c = new THREE.Color(hex), n = g.attributes.position!.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); if (!g.index) { g.setIndex([...Array(n).keys()]); } return g; };
const tube = (r: number, h: number, seg: number) => wrapUv(new THREE.CylinderGeometry(r, r, h, seg), r, h);
const cyl = (r: number, h: number, x: number, y: number, z: number, seg = 14, r2 = r) => { const g = wrapUv(new THREE.CylinderGeometry(r2, r, h, seg), r, h); g.translate(x, y, z); return g; };

export const propGeometry = { crate: null as THREE.BufferGeometry | null, can: null as THREE.BufferGeometry | null, knife: null as THREE.BufferGeometry | null };
export function makeProps(k: Skins) {
  const crate = new THREE.MeshStandardMaterial({ map: k.tex.wood_c, normalMap: k.tex.wood_n, normalScale: new THREE.Vector2(1.6, 1.6), roughness: 0.86 }), can = painted(k, null, 0.8);
  // Planked panels let into a frame of battens. The scan holds bare planks on its left half and the stencilled panel on its right.
  const H = 0.262, cut = (g: THREE.BufferGeometry, u0: number, v0: number, s: number, turn = false) => { const u = g.attributes.uv!; for (let i = 0; i < u.count; i++) { const a = u.getX(i) * s, b = u.getY(i) * s; u.setXY(i, u0 + (((turn ? b : a) % 0.44) + 0.44) % 0.44 + 0.02, v0 + (turn ? a : b)); } return g; }, parts: THREE.BufferGeometry[] = [];
  for (let f = 0; f < 6; f++) { const g = new THREE.PlaneGeometry(H * 2 - 0.04, H * 2 - 0.04).translate(0, 0, H - 0.016), u = g.attributes.uv!; for (let i = 0; i < u.count; i++) u.setXY(i, 0.5 + u.getX(i) * 0.5, 1 - u.getY(i)); if (f < 4) g.rotateY((f * Math.PI) / 2); else g.rotateX(f === 4 ? Math.PI / 2 : -Math.PI / 2); parts.push(g); }
  const b = 0.03, e = H - b; for (const s of [-1, 1]) for (const t of [-1, 1]) parts.push(cut(box(b, H, b, s * e, 0, t * e, 0.9), 0, s * 0.21 + t * 0.13, 1), cut(box(e - b, b, b * 0.92, 0, s * e, t * e, 0.9), 0, 0.4 + s * 0.17 + t * 0.09, 1, true), cut(box(b * 0.92, b, e - b, s * e, t * e, 0, 0.9), 0, 0.7 + s * 0.11 + t * 0.19, 1, true));
  propGeometry.crate = mergeGeometries(parts)!;
  const rib = (y: number) => [[0.117, y - 0.012], [0.1225, y - 0.006], [0.1225, y + 0.006], [0.117, y + 0.012]], prof = [[0, -0.128], [0.112, -0.128], [0.114, -0.134], [0.121, -0.134], [0.121, -0.122], [0.117, -0.118], ...rib(-0.045), ...rib(0.045), [0.117, 0.118], [0.121, 0.122], [0.121, 0.134], [0.114, 0.134], [0.112, 0.126], [0, 0.126]].map(([x, y]) => new THREE.Vector2(x, y)), drum = new THREE.LatheGeometry(prof, 26), du = drum.attributes.uv!; for (let i = 0; i < du.count; i++) du.setXY(i, du.getX(i) * 0.8, du.getY(i) * 0.35 + 0.1);
  drum.computeVertexNormals(); propGeometry.can = mergeGeometries([tint(drum, '#8f2a17'), tint(cyl(0.018, 0.012, 0.07, 0.131, 0, 10), '#8f9598'), tint(cyl(0.012, 0.012, -0.075, 0.131, 0.01, 8), '#8f9598')])!;
  // A kitchen knife with a real profile: straight spine, curved belly, ground bevel.
  const pts: [number, number][] = [[-0.03, 0.021], [0.05, 0.022], [0.1, 0.0195], [0.135, 0.013], [0.158, 0.003], [0.168, -0.009]], P: number[] = [], N: number[] = [], I: number[] = []; for (const s of [-1, 1]) { const o = P.length / 3; for (const [y, w] of pts) { P.push(-0.012, y, s * 0.0014, w * 0.35, y, s * 0.0012, w, y, 0); N.push(0, 0, s, 0.12, 0, s, 0.3, 0, s); } for (let i = 0; i + 1 < pts.length; i++) for (const j of [0, 1]) { const a = o + i * 3 + j; if (s > 0) I.push(a, a + 1, a + 4, a, a + 4, a + 3); else I.push(a, a + 4, a + 1, a, a + 3, a + 4); } }
  const blade = new THREE.BufferGeometry(); blade.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); blade.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); blade.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((P.length / 3) * 2), 2)); blade.setIndex(I); blade.normalizeNormals();
  propGeometry.knife = mergeGeometries([tint(blade, '#dfe4e8'), tint(box(0.013, 0.01, 0.008, 0.002, -0.036, 0), '#aab1b5'), tint(box(0.0125, 0.056, 0.0085, 0.001, -0.099, 0), '#17120f'), ...[-0.065, -0.098, -0.131].map((y) => tint(cyl(0.0032, 0.0184, 0, 0, 0, 7).rotateX(Math.PI / 2).translate(0.001, y, 0), '#c5cbce'))])!;
  const knife = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.24, metalness: 0.85, side: THREE.DoubleSide, envMapIntensity: 1.6 }); return { crate, can, knife };
}

/** A piece of the plant that steps aside when it comes between the camera and the action. */
export interface Screen { mesh: THREE.Object3D; box: THREE.Box3 }
export interface Plant { group: THREE.Group; lamps: THREE.Object3D[]; screens: Screen[]; walls: Record<'n' | 's' | 'e' | 'w', THREE.Object3D>; roof: THREE.Object3D; glow: THREE.PointLight; haze: THREE.Object3D; tick(t: number): void }
export function buildArena(k0: Skins): Plant {
  const group = new THREE.Group(), H = ARENA.half, W = 7.4, TOP = ARENA.ledge.top;
  const add = (gs: THREE.BufferGeometry[], m: THREE.Material, cast = false, to: THREE.Object3D = group) => { if ((m as THREE.MeshStandardMaterial).vertexColors) for (const g of gs) if (!g.attributes.color) tint(g, '#ffffff'); const x = new THREE.Mesh(mergeGeometries(gs)!, m); x.castShadow = cast; x.receiveShadow = true; x.matrixAutoUpdate = false; to.add(x); return x; };
  const T = k0.tex, clock = { value: 0 }, metal = patch(new THREE.MeshStandardMaterial({ map: T.tread_c, normalMap: T.tread_n, roughnessMap: T.tread_r, metalnessMap: T.tread_r, normalScale: new THREE.Vector2(1.2, 1.2), metalness: 0.85, roughness: 1 }), 'tread', { color: 'diffuseColor.rgb*=.82;' }), hz = painted(k0, hazard(), 1.1), paint = painted(k0), hot = molten(k0, clock);
  const rot = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, rz = 0) => { if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); g.translate(x, y, z); return g; }, Q = Math.PI / 2;
  const fl = new THREE.PlaneGeometry(H * 2, H * 2); fl.rotateX(-Q); { const u = fl.attributes.uv!, p = fl.attributes.position!; for (let i = 0; i < u.count; i++) u.setXY(i, p.getX(i) / 3.4, -p.getZ(i) / 3.4); } add([fl], patch(new THREE.MeshStandardMaterial({ map: T.floor_c, normalMap: T.floor_n, roughnessMap: T.floor_r, normalScale: new THREE.Vector2(1.3, 1.3), roughness: 1, metalness: 0, envMapIntensity: 0.6 }), 'floor', {
    uniforms: { tMarks: { value: marksTex() }, tBake: { value: bakeTex() }, tPaint: { value: T.paint_m } }, head: 'uniform sampler2D tMarks,tBake,tPaint; float ink,shine;',
    // The tile is broken up by a second, turned copy of itself, then paint, oil and baked light go over the top.
    color: `vec2 fu=vec2(vAt.x,vAt.z)/${(H * 2).toFixed(1)}+.5; vec3 far=texture2D(map,mat2(.8,.6,-.6,.8)*vMapUv*.37+.21).rgb; diffuseColor.rgb*=.3+far*2.9; vec3 w3=texture2D(tPaint,vMapUv*.5).rgb; vec4 mk=texture2D(tMarks,vec2(fu.x,1.-fu.y)); float yel=step(.12,mk.r-mk.b); ink=mk.a*mix(1.,(1.-smoothstep(.15,.5,w3.g))*smoothstep(.32,.5,w3.r),yel); diffuseColor.rgb=mix(diffuseColor.rgb,mk.rgb*(.55+.9*w3.r),ink*.94); shine=(1.-yel)*mk.a; float wet=smoothstep(.56,.66,texture2D(tPaint,fu*1.3+.4).r); shine=max(shine,wet*.75); diffuseColor.rgb*=1.-.34*wet; diffuseColor.rgb*=texture2D(tBake,vec2(fu.x,1.-fu.y)).r*1.5;`,
    rough: 'roughnessFactor=clamp(roughnessFactor*mix(1.,.6,shine),.3,1.);' }));
  // Walls face inward only, so the camera can look through them from outside.
  add([0, 1, 2, 3].map((k) => { const g = new THREE.PlaneGeometry(H * 2, W), u = g.attributes.uv!; for (let j = 0; j < u.count; j++) u.setXY(j, u.getX(j) * 4.75 + k * 0.31, u.getY(j) * 1.85); g.translate(0, W / 2, -H); g.rotateY((k * Math.PI) / 2); return g; }), patch(new THREE.MeshStandardMaterial({ map: T.wall_c, normalMap: T.wall_n, normalScale: new THREE.Vector2(1.5, 1.5), roughness: 0.66, metalness: 0.35 }), 'wall', { uniforms: { tPaint: { value: T.paint_m } }, head: 'uniform sampler2D tPaint;',
    color: `vec3 w4=texture2D(tPaint,vMapUv*.43).rgb; float coat=smoothstep(2.36,2.34,vAt.y)*(1.-smoothstep(.3,.6,w4.g)); diffuseColor.rgb=mix(diffuseColor.rgb*vec3(.62,.68,.72),vec3(.062,.092,.098)*(.5+diffuseColor.g*3.),coat*.86); float line=smoothstep(2.32,2.34,vAt.y)*smoothstep(2.46,2.44,vAt.y)*(1.-smoothstep(.3,.6,w4.g)); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.42,.26,.03)*(.5+diffuseColor.g*2.),line*.85); diffuseColor.rgb*=mix(.34,1.,smoothstep(0.,1.5,vAt.y))*mix(1.,.5,smoothstep(4.4,7.4,vAt.y))*(.62+.76*w4.r);` }));

  const screens: Screen[] = [], piece = (box3: [number, number, number, number, number, number], parts: [THREE.BufferGeometry[], THREE.Material, boolean?][]) => { const g = new THREE.Group(); for (const [gs, m, cast] of parts) if (gs.length) add(gs, m, !!cast, g); group.add(g); screens.push({ mesh: g, box: new THREE.Box3(new THREE.Vector3(box3[0], box3[1], box3[2]), new THREE.Vector3(box3[3], box3[4], box3[5])) }); };
  for (const b of BOXES) {
    const { x, y, z } = b.at, k = b.half, x0 = x - k.x, x1 = x + k.x, z0 = z - k.z, z1 = z + k.z, s = Math.sign(x) || 1;
    const p: THREE.BufferGeometry[] = [], h: THREE.BufferGeometry[] = [], hotG: THREE.BufferGeometry[] = [];
    if (b.look === 'platform') {
      p.push(tint(box(k.x, TOP / 2 - 0.05, k.z - 0.03, 0, TOP / 2 - 0.05, z - 0.03), '#262e33')); for (let i = 0; i < 9; i++) p.push(tint(box(0.07, TOP / 2 - 0.05, 0.05, -6.4 + i * 1.6, TOP / 2 - 0.05, z1 - 0.045), '#4c585f')); for (let i = 0; i < 8; i++) p.push(tint(box(0.55, 0.62, 0.012, -5.6 + i * 1.6, 1.05, z1 - 0.055), i % 3 === 1 ? '#3a3029' : '#2f3a3f'));
      piece([x0, 0, z0, x1, TOP, z1], [[[box(k.x, 0.05, k.z, x, TOP - 0.05, z, 0.8)], metal, true], [p, paint], [[box(6.5, 0.055, 0.012, 0, TOP - 0.055, z1 + 0.004, 3)], hz]]);
    } else if (b.look === 'ramp') {
      // Steps drawn over a smooth slope, each one straddling it so boots sink and float by at most half a rise.
      const n = STAIR.steps, rise = TOP / n, run = (STAIR.toe - STAIR.back) / n, m: THREE.BufferGeometry[] = [], in1 = x - s * (k.x - 0.03);
      for (let i = 0; i < n; i++) { const top = (i + 0.72) * rise, zc = STAIR.toe - (i + 0.5) * run; m.push(box(k.x - 0.05, 0.025, run / 2, x, top - 0.025, zc, 0.8)); p.push(tint(box(k.x - 0.05, top / 2, 0.012, x, top / 2 - 0.02, zc + run / 2 - 0.014), '#20272b'), tint(box(k.x - 0.05, 0.007, 0.02, x, top + 0.004, zc + run / 2 - 0.022), '#d9a330')); }
      const L = Math.hypot(TOP, STAIR.toe - STAIR.back), mid = (STAIR.toe + STAIR.back) / 2; const str = new THREE.BoxGeometry(0.06, 0.3, L); p.push(tint(rot(str, in1, TOP / 2 - 0.03, mid, RAMP_TILT), '#c28f22'));
      const fill = new THREE.BufferGeometry(); fill.setAttribute('position', new THREE.Float32BufferAttribute([in1, 0, STAIR.toe, in1, 0, STAIR.back, in1, TOP - 0.1, STAIR.back], 3)); fill.setAttribute('normal', new THREE.Float32BufferAttribute([-s, 0, 0, -s, 0, 0, -s, 0, 0], 3)); fill.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1], 2)); if (s > 0) fill.setIndex([0, 2, 1]); else fill.setIndex([0, 1, 2]); p.push(tint(fill, '#2b353a'));
      // A handrail on the wall side, where nobody can trip on it.
      const wx = s * (H - 0.1); p.push(tint(rot(tube(0.025, L, 6), wx, TOP / 2 + 0.95, mid, Q + RAMP_TILT), '#d9a330')); for (let i = 0; i < 4; i++) { const t = (i + 0.5) / 4; p.push(tint(cyl(0.018, 0.95, wx, TOP * t + 0.475, STAIR.toe - t * (STAIR.toe - STAIR.back), 5), '#d9a330')); }
      piece([x0, 0, STAIR.back, x1, TOP * 0.8, STAIR.toe - 0.8], [[m, metal, true], [p, paint]]);
    } else if (b.look === 'rail') {
      const y0 = TOP, yt = y + k.y; for (const yy of [yt - 0.03, y0 + 0.32]) p.push(tint(rot(tube(0.03, k.x * 2, 6), x, yy, z, 0, Q), '#e0a52c')); p.push(tint(box(k.x, 0.07, 0.012, x, y0 + 0.07, z), '#2b353a')); for (let i = 0; i < 5; i++) p.push(tint(cyl(0.028, k.y * 2, x0 + 0.03 + (i / 4) * (k.x * 2 - 0.06), y, z, 6), '#e0a52c'));
      piece([x0, y0, z0, x1, yt, z1], [[p, paint, true]]);
    } else if (b.look === 'kerb') { p.push(tint(box(k.x, k.y - 0.01, k.z - 0.01, x, y - 0.01, z), '#4a4038')); h.push(box(k.x, 0.012, k.z, x, y + k.y - 0.012, z, 1.4), box(k.x, 0.06, 0.01, x, 0.26, z0 + 0.004, 1.4)); add(p, paint); add(h, hz); }
    else if (b.look === 'roller') {
      p.push(tint(box(k.x, 0.52, k.z - 0.04, x, 0.52, z), '#2f4b4f'), tint(box(k.x, 0.2, 0.09, x, 1.24, z0 + 0.09), '#c28f22'), tint(box(k.x, 0.2, 0.09, x, 1.24, z1 - 0.09), '#c28f22')); for (let i = 0; i < 5; i++) p.push(tint(box(0.06, 0.5, 0.03, x0 + 0.5 + i * 1.1, 0.5, z0 + 0.02), '#456a6e'));
      for (let i = 0; i < 10; i++) p.push(tint(rot(tube(0.2, k.z * 2 - 0.36, 10), x0 + 0.32 + i * 0.54, 1.23, z, Q), i % 2 ? '#77838a' : '#8d989e'));
      const bx = x + s * 0.4; hotG.push(tint(box(1.5, 0.05, 0.32, bx, 1.48, z), '#bcff00')); p.push(tint(box(0.3, 0.42, 0.3, s * 9, 1.8, z + 0.6), '#8f4027'));
      piece([x0, 0, z0, x1, 1.45, z1], [[p, paint, true], [hotG, hot]]);
    } else if (b.look === 'press') {
      const f = x - s * k.x; p.push(tint(box(k.x, 0.32, k.z, x, 0.32, z), '#2f4b4f'), tint(box(k.x, 0.24, k.z, x, 1.41, z), '#3c6266'), tint(box(k.x - 0.12, 0.27, k.z - 0.55, x, 0.91, z), '#1a2023')); for (const dz of [-1, 1]) p.push(tint(cyl(0.17, 1.65, f + s * 0.24, 0.83, z + dz * (k.z - 0.24), 10), '#a7b2b7'), tint(cyl(0.21, 0.1, f + s * 0.24, 1.6, z + dz * (k.z - 0.24), 10), '#c28f22')); h.push(box(0.01, 0.07, k.z, f - s * 0.004, 0.56, z, 1.6)); hotG.push(tint(box(0.3, 0.07, 0.6, x - s * 0.2, 0.72, z), '#bcff00'));
      p.push(tint(cyl(0.3, 1.5, x + s * 0.2, 2.4, z, 12), '#5d6a70'), tint(cyl(0.12, 2.6, x + s * 0.35, 4.2, z + 0.7, 8), '#8f4027'));
      piece([x0, 0, z0, x1, 1.65, z1], [[p, paint, true], [h, hz], [hotG, hot]]);
    }
  }
  // The steel, the ladle that feeds it and the spill of light in front.
  const pool = new THREE.PlaneGeometry(STEEL.maxX - STEEL.minX, STEEL.maxZ - STEEL.minZ); pool.rotateX(-Q); pool.translate(0, STEEL.surface, (STEEL.minZ + STEEL.maxZ) / 2); group.add(new THREE.Mesh(tint(pool, '#000000'), hot));
  const gl = canvas(128, 64, (c) => { const g = c.createLinearGradient(0, 0, 0, 64); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(255,255,255,1)'); c.fillStyle = '#000'; c.fillRect(0, 0, 128, 64); c.fillStyle = g; c.fillRect(0, 0, 128, 64); const e = c.createLinearGradient(0, 0, 128, 0); e.addColorStop(0, '#000'); e.addColorStop(0.25, 'rgba(0,0,0,0)'); e.addColorStop(0.75, 'rgba(0,0,0,0)'); e.addColorStop(1, '#000'); c.fillStyle = e; c.fillRect(0, 0, 128, 64); }, 1, false);
  const spill = new THREE.MeshBasicMaterial({ color: '#ff5a12', map: gl, transparent: true, opacity: 0.11, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }), sg = new THREE.PlaneGeometry(10, 3.6); sg.rotateX(-Q); sg.translate(0, 0.004, 4.75); const spillM = new THREE.Mesh(sg, spill); spillM.renderOrder = -1; group.add(spillM); // under the blood, not over it
  const wallGlow = new THREE.PlaneGeometry(13, 5), wu = wallGlow.attributes.uv!; for (let j = 0; j < wu.count; j++) wu.setY(j, 1 - wu.getY(j)); wallGlow.rotateY(Math.PI); wallGlow.translate(0, 2.5, H - 0.02);
  const walls = { n: new THREE.Group(), s: new THREE.Group(), e: new THREE.Group(), w: new THREE.Group() }; for (const g of Object.values(walls)) group.add(g); walls.s.add(new THREE.Mesh(wallGlow, spill));
  const S: THREE.BufferGeometry[] = [], SH: THREE.BufferGeometry[] = [], N: THREE.BufferGeometry[] = [], E: THREE.BufferGeometry[] = [], WW: THREE.BufferGeometry[] = [];
  const LZ = 8.75, LY = 4.5; S.push(tint(cyl(0.62, 1.15, 0, LY, LZ, 16, 0.78), '#3a3431'), tint(cyl(0.83, 0.12, 0, LY + 0.5, LZ, 16), '#6d3a26'), tint(cyl(0.7, 0.1, 0, LY - 0.2, LZ, 16, 0.72), '#6d3a26')); for (const d of [-1, 1]) S.push(tint(box(0.05, 0.95, 0.09, d * 0.92, LY + 1.05, LZ), '#c28f22')); S.push(tint(box(1.05, 0.1, 0.14, 0, LY + 2, LZ), '#c28f22'), tint(cyl(0.03, 0.9, 0, LY + 2.5, LZ, 6), '#8d989e'));
  SH.push(tint(cyl(0.7, 0.02, 0, LY + 0.57, LZ, 16), '#000000'), tint(cyl(0.05, LY - 0.55 - STEEL.surface, 0, (LY - 0.55 + STEEL.surface) / 2, LZ, 8, 0.075), '#ff0000'), tint(cyl(0.26, 0.03, 0, STEEL.surface + 0.015, LZ, 14), '#ff0000'));
  for (const [xx, r] of [[-7.6, 0.45], [7.8, 0.5]] as const) S.push(tint(cyl(r, 5, xx, 4.6, H - 0.6, 14), '#46545b'), tint(cyl(r + 0.04, 0.12, xx, 3.4, H - 0.6, 14), '#8f4027'), tint(cyl(r + 0.04, 0.12, xx, 5.2, H - 0.6, 14), '#8f4027'));
  for (const [yy, c] of [[5.1, '#6e7a80'], [5.4, '#8f4027'], [4.75, '#c28f22']] as const) N.push(tint(rot(tube(0.075, H * 2, 8), 0, yy, -H + 0.16, 0, Q), c)); for (const xx of [-4.4, 4.4]) { N.push(tint(box(0.95, 1.05, 0.04, xx, TOP + 1.05, -H + 0.05), '#2a3135')); for (let i = 0; i < 7; i++) N.push(tint(box(0.92, 0.012, 0.012, xx, TOP + 0.12 + i * 0.3, -H + 0.1), '#59646b')); }
  for (const [list, sx] of [[E, 1], [WW, -1]] as const) { for (const zz of [-0.4, 5.4]) list.push(tint(box(0.13, W / 2, 0.16, sx * (H - 0.13), W / 2, zz), '#4c585f'), tint(box(0.16, 0.5, 0.18, sx * (H - 0.14), 0.5, zz), '#d9a330')); list.push(tint(box(0.1, 0.5, 0.38, sx * (H - 0.1), 1.55, 0.4), '#7a868c'), tint(box(0.02, 0.05, 0.05, sx * (H - 0.21), 1.75, 0.5), '#d8331f'), tint(box(0.02, 0.05, 0.05, sx * (H - 0.21), 1.75, 0.3), '#4fae52')); }
  add(S, paint, false, walls.s); add(SH, hot, false, walls.s); add(N, paint, false, walls.n); add(E, paint, false, walls.e); add(WW, paint, false, walls.w);
  // Up top: crane rails and trusses. Gone when the camera is up there with them.
  const R: THREE.BufferGeometry[] = [tint(box(H, 0.16, 0.12, 0, 7.05, 8.75), '#c28f22')]; for (const sx of [-1, 1]) R.push(tint(box(0.1, 0.16, H, sx * 8.9, 6.7, 0), '#5d6a70')); for (let i = 0; i < 4; i++) { const zz = -7 + i * 4.4; R.push(tint(box(H, 0.07, 0.07, 0, 6.3, zz), '#39464d'), tint(box(H, 0.07, 0.07, 0, 7.1, zz), '#39464d')); for (let j = 0; j < 12; j++) R.push(tint(rot(new THREE.BoxGeometry(0.06, 1.15, 0.05), -8.7 + j * 1.58, 6.7, zz, 0, j % 2 ? 0.78 : -0.78), '#39464d')); }
  const roof = add(R, paint);

  const letters = (w: number, h: number, draw: (c: CanvasRenderingContext2D, r: () => number) => void, px: number, py: number, pw: number, ph: number, seed: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), new THREE.MeshStandardMaterial({ map: canvas(w, h, draw, seed), transparent: true, roughness: 0.9 })); m.position.set(px, py, H - 0.03); m.rotation.y = Math.PI; walls.s.add(m); };
  letters(1024, 320, (c, r) => { c.clearRect(0, 0, 1024, 320); c.fillStyle = '#e9e0cb'; c.font = '700 300px "Barlow Condensed",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('DUME', 512, 158); c.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 2600; i++) { c.fillStyle = `rgba(0,0,0,${r()})`; c.fillRect(r() * 1024, r() * 320, r() * 9, r() * 3); } }, 4.2, 4.1, 4.4, 1.37, 21);
  letters(1024, 96, (c) => { c.fillStyle = '#d99a1c'; c.font = '600 62px "Barlow Condensed",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('0  DAYS  WITHOUT  AN  INCIDENT', 512, 50); }, 4.2, 3.2, 4.4, 0.41, 2);
  letters(1024, 200, (c) => { c.fillStyle = '#d99a1c'; c.font = '700 104px "Barlow Condensed",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('MOLTEN STEEL', 512, 58); c.fillStyle = '#e9e0cb'; c.font = '600 64px "Barlow Condensed",sans-serif'; c.fillText('NO SWIMMING', 512, 152); }, -4, 3.5, 3.4, 0.66, 3);
  // Clerestory windows, filthy, with a cold evening behind them.
  const pane = canvas(256, 128, (c, r) => { const g = c.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, '#9fb6c9'); g.addColorStop(1, '#5c6f7e'); c.fillStyle = g; c.fillRect(0, 0, 256, 128); for (let i = 0; i < 90; i++) { const x = r() * 256, y = r() * 128, q = 6 + r() * 34, d = c.createRadialGradient(x, y, 0, x, y, q); d.addColorStop(0, `rgba(24,26,24,${0.12 + r() * 0.3})`); d.addColorStop(1, 'rgba(24,26,24,0)'); c.fillStyle = d; c.fillRect(0, 0, 256, 128); } c.fillStyle = '#0c0e0f'; for (let x = 0; x <= 4; x++) c.fillRect(x * 64 - 3, 0, 6, 128); for (let y = 0; y <= 2; y++) c.fillRect(0, y * 64 - 3, 256, 6); c.fillRect(66, 66, 60, 60); }, 31), paneM = new THREE.MeshBasicMaterial({ map: pane });
  for (const [side, sx] of [['e', 1], ['w', -1]] as const) { const gs = [-5.6, -1.9, 1.8, 5.5].map((z) => new THREE.PlaneGeometry(2.9, 1.45).rotateY((-sx * Math.PI) / 2).translate(sx * (H - 0.05), 5.55, z)); walls[side].add(new THREE.Mesh(mergeGeometries(gs)!, paneM)); add([-5.6, -1.9, 1.8, 5.5].flatMap((z) => [box(0.06, 0.05, 1.52, sx * (H - 0.06), 4.8, z), box(0.05, 0.05, 1.52, sx * (H - 0.06), 6.3, z), box(0.05, 0.75, 0.04, sx * (H - 0.06), 5.55, z - 1.48), box(0.05, 0.75, 0.04, sx * (H - 0.06), 5.55, z + 1.48)].map((g) => tint(g, '#2b3336'))), paint, false, walls[side]); }
  // Dust in the air: beams from the windows, cones under the lamps. Everything here fades out where it is seen edge-on or up close.
  const haze = new THREE.Group(), air = (col: string, a: number) => { const m = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: a, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }); m.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vU; varying float vF,vD;').replace('#include <project_vertex>', '#include <project_vertex>\nvU=uv; vec3 nn=normalize(normalMatrix*normal); vF=abs(dot(nn,normalize(mvPosition.xyz))); vD=-mvPosition.z;'); sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vU; varying float vF,vD;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a*=vF*vF*vU.y*vU.y*smoothstep(.6,3.,vD);'); }; m.customProgramCacheKey = () => 'air'; return m; };
  const beams: THREE.BufferGeometry[] = []; for (const z of [-5.6, -1.9, 1.8, 5.5]) for (const o of [-0.45, 0.45]) { const g = new THREE.PlaneGeometry(1.5, 1.5); const P = g.attributes.position!, u = g.attributes.uv!; for (let i = 0; i < 4; i++) { const down = u.getY(i) < 0.5, w = u.getX(i) - 0.5; P.setXYZ(i, down ? 1.6 : -H + 0.1, (down ? 0.4 : 5.6) + w * (down ? 0.6 : 1.3), z + o * (down ? 2.2 : 1) + w * 0.9); } g.computeVertexNormals(); beams.push(g); }
  haze.add(new THREE.Mesh(mergeGeometries(beams)!, air('#9dbbd6', 0.1)));
  const lamps: THREE.Object3D[] = [], bulb = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff1d6').multiplyScalar(3) }), shadeG = new THREE.LatheGeometry([[0.05, 0.2], [0.09, 0.19], [0.12, 0.13], [0.22, 0.08], [0.4, -0.06], [0.46, -0.13], [0.47, -0.15], [0.455, -0.15], [0.39, -0.05], [0.2, 0.06], [0.08, 0.1]].map(([x, y]) => new THREE.Vector2(x, y)), 28);
  { const u = shadeG.attributes.uv!; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 2, u.getY(i) * 0.6); }
  const lampG = mergeGeometries([tint(shadeG, '#26332f'), tint(cyl(0.05, 0.16, 0, 0.26, 0, 12), '#1a1c1d'), tint(cyl(0.011, 1.5, 0, 1.05, 0, 6), '#141617')])!, cone = new THREE.CylinderGeometry(0.42, 1.9, 4.6, 32, 1, true).translate(0, -2.45, 0), coneM = air('#ffdca8', 0.1);
  for (const [x, z] of [[-3.4, -1], [3.2, 1]] as const) { const g = new THREE.Group(), b = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10).scale(1, 1.2, 1), bulb), body = new THREE.Mesh(lampG, paint.clone()); (body.material as THREE.Material).side = THREE.DoubleSide; (body.material as THREE.Material).onBeforeCompile = paint.onBeforeCompile; b.position.y = -0.01; g.add(body, b, new THREE.Mesh(cone, coneM)); g.position.set(x, 5.2, z); group.add(g); lamps.push(g); }
  const N0 = 110, mp = new Float32Array(N0 * 3), mr = rng(77); for (let i = 0; i < N0; i++) mp.set([(mr() - 0.5) * 13, mr() * 4.5, (mr() - 0.5) * 13], i * 3); const motes = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(mp, 3)), new THREE.PointsMaterial({ color: '#ffd9a8', size: 0.013, alphaMap: canvas(32, 32, (c) => { const g = c.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, '#fff'); g.addColorStop(1, '#000'); c.fillStyle = g; c.fillRect(0, 0, 32, 32); }, 1, false), transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending })); motes.frustumCulled = false; haze.add(motes); group.add(haze);
  const glow = new THREE.PointLight('#ff6a1c', 17, 11, 1.5); glow.position.set(0, 1.3, 7.7); group.add(glow);
  return { group, lamps, screens, walls, roof, glow, haze, tick: (t) => { clock.value = t; const f = 1 + Math.sin(t * 5.1) * 0.04 + Math.sin(t * 13.7) * 0.03; glow.intensity = 17 * f; spill.opacity = 0.11 * f; motes.position.set(Math.sin(t * 0.07) * 0.6, Math.sin(t * 0.11) * 0.35, Math.cos(t * 0.05) * 0.6); } };
}
