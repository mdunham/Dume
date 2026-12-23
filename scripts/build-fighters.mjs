// Builds the six fighters from Microsoft Rocketbox avatars (MIT). The avatars themselves are not in the repository: see docs/asset-contract.md.
// Output: public/assets/fighters/<id>/fight.glb, one skinned model with textures, wound caps and a low detail index.
import { pack } from './cast/pack.mjs';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { encodeToKTX2 } from 'ktx2-encoder';
import { MeshoptSimplifier } from 'meshoptimizer';
import { ROSTER } from '../src/content/profiles.ts';
import { PART_IDS, SEAM_CHILD, SEAM_IDS } from '../src/sim/rig.ts';
import { accessories } from './cast/accessories.mjs';
import { loadAvatar, MORPHS } from './cast/avatar.mjs';
import { Glb } from './cast/glb.mjs';
import { BONES, shapeFighter } from './cast/shape.mjs';

const SRC = 'private/rocketbox/src', TEX = 'private/rocketbox/out', KTX = 'private/rocketbox/ktx', cast = JSON.parse(readFileSync('scripts/cast/cast.json', 'utf8'));
if (!existsSync(SRC)) { console.log('Rocketbox sources are not on this machine, keeping the fighters already in public/.'); process.exit(0); }
const only = process.argv.slice(2).filter((a) => !a.startsWith('-')), draft = process.argv.includes('--no-textures');
const SEG = ['core', ...SEAM_IDS.map((s) => SEAM_CHILD[s])];
await MeshoptSimplifier.ready; mkdirSync(KTX, { recursive: true });

/** Encoding is slow, so results are kept by content hash. */
async function ktx(file, kind) {
  const png = readFileSync(file), h = createHash('sha256').update(png).update(`${kind}3`).digest('hex').slice(0, 20), out = `${KTX}/${h}.ktx2`; if (existsSync(out)) return new Uint8Array(readFileSync(out));
  const { decodePng } = await import('./cast/png.mjs'), srgb = kind === 'color' || kind === 'cutout';
  const log = console.log; console.log = () => {}; const d = await encodeToKTX2(new Uint8Array(png), { isUASTC: false, qualityLevel: kind === 'rough' ? 120 : 235, compressionLevel: 2, generateMipmap: true, isNormalMap: kind === 'normal', isPerceptual: srgb, isSetKTX2SRGBTransferFunc: srgb, isKTX2File: true, imageDecoder: decodePng }); console.log = log;
  writeFileSync(out, d); return d;
}

for (const p of ROSTER) {
  const c = cast[p.id]; if (!c || (only.length && !only.includes(p.id))) continue; const t0 = performance.now();
  const av = loadAvatar(SRC, c.avatar); accessories(p.id, c, av, SRC);
  av.tris = av.tris.filter((t) => !(c.drop ?? []).includes(t.mat));
  const f = shapeFighter(av, p.shape, { belly: c.belly, head: c.head_scale }), glb = new Glb(p.id);
  const tiles = c.tiles ?? [], tall = tiles.length > 0;
  const place = (mat, u) => { const i = tiles.findIndex((t) => t.mat === mat), w = [u[0] - Math.floor(Math.min(u[0], 0.9999)), u[1] - Math.floor(Math.min(u[1], 0.9999))]; return i >= 0 ? [(i + w[0]) / 2, (2 + w[1]) / 3] : mat === 'body' && tall ? [w[0], (w[1] * 2) / 3] : [u[0], u[1]]; };
  const bucket = (mat) => (mat === 'head' ? 'head' : mat === 'opacity' ? 'hair' : 'body');
  const joints = BONES.map((b) => { const s = b.slice(-1); if (b.startsWith('foot')) return { name: `foot_${s}`, parent: `shin${s}`, at: f.feet[s].toArray() }; if (b.startsWith('eye')) { const e = f.headM.clone(); const j = av.joints[`Bip01_${s}Eye`]; const v = f.feet.L.clone().set(j[0], j[1], j[2]).applyMatrix4(e); return { name: `eye_${s}`, parent: 'head', at: v.toArray() }; } const q = f.rig.parts[b].center; return { name: p.assets.rigMapping[b], parent: null, at: [q.x, q.y, q.z] }; });
  glb.skeleton(joints, Object.fromEntries(PART_IDS.map((id) => [id, p.assets.rigMapping[id]])));
  const tex = async (n, k) => (draft || !existsSync(`${TEX}/${n}.png`) ? null : glb.image(n, await ktx(`${TEX}/${n}.png`, k)));
  const mats = {
    body: glb.material('body', { color: await tex(`${p.id}_body_color`, 'color'), normal: await tex(`${p.id}_body_normal`, 'normal'), rough: await tex(`${p.id}_body_rough`, 'rough') }),
    head: glb.material('head', { color: await tex(`${p.id}_head_color`, 'color'), normal: await tex(`${p.id}_head_normal`, 'normal'), rough: await tex(`${p.id}_head_rough`, 'rough') }),
    hair: glb.material('hair', { color: await tex(`${p.id}_hair_color`, 'cutout'), cutout: true }),
  };
  const say = []; let full = 0, low = 0;
  for (const part of ['body', 'head', 'hair']) {
    const map = new Map(), P = [], N = [], U = [], J = [], W = [], S = [], M = MORPHS.map(() => []), idx = [];
    for (const t of f.tris) {
      if (bucket(t.mat) !== part) continue; const seg = SEG.indexOf(t.seg), tri = [];
      for (const v of t.v) {
        const u = place(t.mat, v.u), key = `${seg}|${v.p.toArray().map((x) => Math.round(x * 2e4))}|${v.n.toArray().map((x) => Math.round(x * 30))}|${u.map((x) => Math.round(x * 8192))}`; let i = map.get(key);
        if (i === undefined) {
          i = P.length / 3; map.set(key, i); P.push(...v.p.toArray()); N.push(...v.n.toArray()); U.push(...u); S.push(seg); MORPHS.forEach((_, m) => M[m].push(...v.m[m].toArray()));
          const top = [...v.w].map((w, b) => [w, b]).sort((a, b) => b[0] - a[0]).slice(0, 4), s = top.reduce((a, [w]) => a + w, 0), q = top.map(([w]) => Math.round((w / s) * 255)); q[0] += 255 - q.reduce((a, b) => a + b, 0); J.push(...top.map(([w, b]) => (w > 0 ? b : 0))); W.push(...q);
        }
        tri.push(i);
      }
      if (new Set(tri).size === 3) idx.push(...tri);
    }
    if (!idx.length) continue; const I = new Uint32Array(idx), pos = new Float32Array(P);
    const [far] = MeshoptSimplifier.simplify(I, pos, 3, Math.floor((I.length * (part === 'hair' ? 0.5 : 0.26)) / 3) * 3, 0.03, []);
    glb.skin(`skin_${part}`, { pos, nor: N, uv: U, joint: J, weight: W, seg: S, morphs: part === 'head' ? M : null, names: MORPHS }, I, far, mats[part]); full += I.length / 3; low += far.length / 3; say.push(`${part} ${P.length / 3}v ${I.length / 3}t`);
  }
  glb.caps(f.caps, Object.keys(f.caps.ranges).length); glb.extras({ caps: f.caps.ranges, stumps: f.caps.stumps });
  const bin = pack(glb.finish()); mkdirSync(`public/assets/fighters/${p.id}`, { recursive: true }); writeFileSync(`public/assets/fighters/${p.id}/fight.glb`, bin);
  console.log(`${p.id}: ${say.join(', ')}, far ${low} of ${full}, caps ${f.caps.idx.length / 3}, ${(bin.length / 1024).toFixed(0)} KB, ${((performance.now() - t0) / 1000).toFixed(1)} s\n   ${f.report.join('  ')}`);
}
