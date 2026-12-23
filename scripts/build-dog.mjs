// Builds the dog from the Rocketbox German Shepherd (MIT): one skinned mesh on 23 bones, in the torso's own space.
import { pack } from './cast/pack.mjs';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { encodeToKTX2 } from 'ktx2-encoder';
import { loadAvatar } from './cast/avatar.mjs';
import { Glb } from './cast/glb.mjs';
import { decodePng } from './cast/png.mjs';

const SRC = 'private/rocketbox/src'; if (!existsSync(SRC)) { console.log('Rocketbox sources are not on this machine, keeping the dog already in public/.'); process.exit(0); }
const S = 0.93, C = [0, 0.505, 0.06], av = loadAvatar(SRC, 'Dog_GermanShepard_01', false), J = (n) => av.joints[n].map((x, a) => (x - C[a]) * S), L = (n) => `dog_${n}`;
const bones = [['torso', [0, 0, 0]], ['rear', J(L('Spine'))], ['neck', J(L('Neck1'))], ['head', [0, 0.74, 0.54].map((x, a) => (x - C[a]) * S)], ['jaw', J(L('Xtra_Mouth'))], ['earL', J(L('Ear_L'))], ['earR', J(L('Ear_R'))], ...[0, 1, 2, 3].map((i) => [`tail${i}`, J(L(`Tail${i || ''}`))])];
for (const s of ['R', 'L']) bones.push([`f${s}0`, J(L(`${s}_UpperArm`))], [`f${s}1`, J(L(`${s}_Forearm`))], [`f${s}2`, J(L(`${s}_Hand`))]);
for (const s of ['R', 'L']) bones.push([`h${s}0`, J(L(`${s}_Thigh`))], [`h${s}1`, J(L(`${s}_Calf`))], [`h${s}2`, J(L(`${s}_Foot`))]);
const I = Object.fromEntries(bones.map(([n], i) => [n, i]));
function to(n) {
  n = n.replace(/^dog_/, ''); const m = /^([LR])_(.+)$/.exec(n);
  if (m) { const [, s, b] = m; return b === 'UpperArm' ? [[`f${s}0`, 1]] : b === 'Forearm' ? [[`f${s}1`, 1]] : /Hand|Finger/.test(b) ? [[`f${s}2`, 1]] : b === 'Thigh' ? [[`h${s}0`, 1]] : b === 'Calf' ? [[`h${s}1`, 1]] : /Foot|Toe/.test(b) ? [[`h${s}2`, 1]] : [['torso', 1]]; }
  if (n === 'Pelvis' || n === 'Bip01') return [['rear', 1]]; if (n === 'Spine') return [['rear', 0.5], ['torso', 0.5]]; if (/^Neck1?$/.test(n)) return n === 'Neck' ? [['neck', 0.5], ['torso', 0.5]] : [['neck', 1]]; if (n === 'Neck2') return [['neck', 0.5], ['head', 0.5]];
  if (n === 'Xtra_Mouth') return [['jaw', 1]]; if (n === 'Ear_L') return [['earL', 1]]; if (n === 'Ear_R') return [['earR', 1]]; if (n.startsWith('Tail')) return [[`tail${n.slice(4) || 0}`, 1]]; return /^Head|Eye/.test(n) ? [['head', 1]] : [['torso', 1]];
}
async function tex(file, normal) { const png = readFileSync(file), h = createHash('sha256').update(png).update(`dog${normal}`).digest('hex').slice(0, 20), out = `private/rocketbox/ktx/${h}.ktx2`; if (existsSync(out)) return new Uint8Array(readFileSync(out)); const log = console.log; console.log = () => {}; const d = await encodeToKTX2(new Uint8Array(png), { isUASTC: false, qualityLevel: 235, compressionLevel: 2, generateMipmap: true, isNormalMap: normal, isPerceptual: !normal, isSetKTX2SRGBTransferFunc: !normal, isKTX2File: true, imageDecoder: decodePng }); console.log = log; writeFileSync(out, d); return d; }
const map = new Map(), P = [], N = [], U = [], JJ = [], W = [], idx = [];
for (const t of av.tris) { const tri = t.v.map((v) => { const p = v.p.toArray().map((x, a) => (x - C[a]) * S), k = `${p.map((x) => Math.round(x * 2e4))}|${v.n.toArray().map((x) => Math.round(x * 20))}|${v.u.map((x) => Math.round(x * 4096))}`; let i = map.get(k); if (i === undefined) { i = P.length / 3; map.set(k, i); P.push(...p); N.push(...v.n.toArray()); U.push(...v.u); const w = {}; for (const [n, f] of v.w) for (const [b, g] of to(n)) w[b] = (w[b] ?? 0) + f * g; const top = Object.entries(w).sort((a, b) => b[1] - a[1]).slice(0, 4), s = top.reduce((a, [, x]) => a + x, 0), q = top.map(([, x]) => Math.round((x / s) * 255)); q[0] += 255 - q.reduce((a, b) => a + b, 0); for (let i2 = 0; i2 < 4; i2++) { JJ.push(top[i2] ? I[top[i2][0]] : 0); W.push(q[i2] ?? 0); } } return i; }); if (new Set(tri).size === 3) idx.push(...tri); }
const glb = new Glb('dog'); glb.skeleton(bones.map(([name, at]) => ({ name, parent: null, at })), {});
const m = glb.material('fur', { color: glb.image('dog_color', await tex('private/rocketbox/out/dog_color.png', false)), normal: glb.image('dog_normal', await tex('private/rocketbox/out/dog_normal.png', true)) });
glb.skin('dog_skin', { pos: new Float32Array(P), nor: N, uv: U, joint: JJ, weight: W, seg: new Array(P.length / 3).fill(0), morphs: null, names: [] }, new Uint32Array(idx), new Uint32Array(idx.slice(0, 3)), m);
mkdirSync('public/assets/dog', { recursive: true }); const bin = pack(glb.finish()); writeFileSync('public/assets/dog/dog.glb', bin); console.log(`dog: ${P.length / 3}v ${idx.length / 3}t ${(bin.length / 1024).toFixed(0)} KB`); for (const [n, a] of bones) console.log(n, a.map((x) => x.toFixed(3)).join(' '));
