// Shrinks a finished GLB: vertices in drawing order, positions on a 1/32 mm grid, then meshopt compression. Pictures are left byte for byte alone.
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptEncoder as M } from 'meshoptimizer/encoder';
await M.ready;
const SIZE = { 5120: 1, 5121: 1, 5123: 2, 5125: 4, 5126: 4 }, N = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }, X = 'EXT_meshopt_compression';
export function pack(glb) {
  const n = glb.readUInt32LE(12), j = JSON.parse(glb.toString('utf8', 20, 20 + n)), bin = 28 + n; if (j.extensionsUsed?.includes(X)) return glb;
  const bytes = j.bufferViews.map((v) => Uint8Array.from(glb.subarray(bin + (v.byteOffset ?? 0), bin + (v.byteOffset ?? 0) + v.byteLength))), acc = (i) => j.accessors[i], stride = (a) => j.bufferViews[a.bufferView].byteStride ?? SIZE[a.componentType] * N[a.type];
  const index = (i) => { const a = acc(i), b = bytes[a.bufferView]; return a.componentType === 5125 ? new Uint32Array(b.buffer) : Uint32Array.from(new Uint16Array(b.buffer)); }, setIndex = (i, x) => { const a = acc(i); bytes[a.bufferView] = new Uint8Array((a.componentType === 5125 ? Uint32Array : Uint16Array).from(x).buffer); };
  // Meshes that share vertices are reordered together. The wound caps are not: the game picks triangles out of them by position.
  const groups = new Map(); for (const m of j.meshes) for (const p of m.primitives) { const g = groups.get(p.attributes.POSITION) ?? { attrs: new Set(), idx: [], caps: false }; groups.set(p.attributes.POSITION, g); for (const a of [...Object.values(p.attributes), ...(p.targets ?? []).flatMap((t) => Object.values(t))]) g.attrs.add(a); g.idx.push(p.indices); g.caps ||= /caps/.test(m.name); }
  for (const g of groups.values()) {
    for (const i of g.attrs) { const a = acc(i); if (a.componentType !== 5126) continue; const f = new Float32Array(bytes[a.bufferView].buffer), k = a.type === 'VEC2' ? 8192 : 32768, w = N[a.type]; for (let q = 0; q < f.length; q++) f[q] = Math.round(f[q] * k) / k; if (a.min) for (let c = 0; c < w; c++) { a.min[c] = Infinity; a.max[c] = -Infinity; for (let q = c; q < f.length; q += w) { a.min[c] = Math.min(a.min[c], f[q]); a.max[c] = Math.max(a.max[c], f[q]); } } }
    if (g.caps) continue; const lists = g.idx.map(index), [remap, used] = M.reorderMesh(lists[0], true, true), count = acc([...g.attrs][0]).count; let next = used; for (let i = 0; i < count; i++) if (remap[i] === undefined || remap[i] === 0xffffffff) remap[i] = next++;
    if (next !== count || remap.length < count) throw new Error('vertex count changed while reordering');
    for (const i of g.attrs) { const a = acc(i), s = stride(a), from = bytes[a.bufferView], to = new Uint8Array(from.length); for (let v = 0; v < count; v++) to.set(from.subarray(v * s, v * s + s), remap[v] * s); bytes[a.bufferView] = to; }
    setIndex(g.idx[0], lists[0]); for (let k = 1; k < lists.length; k++) setIndex(g.idx[k], lists[k].map((v) => remap[v]));
  }
  const parts = []; let len = 0, full = 0; const put = (b) => { const pad = (4 - (len % 4)) % 4; if (pad) { parts.push(new Uint8Array(pad)); len += pad; } const at = len; parts.push(b); len += b.length; return at; };
  j.bufferViews.forEach((v, i) => {
    const a = j.accessors.find((q) => q.bufferView === i), b = bytes[i]; if (!v.target || !a) { v.byteOffset = put(b); return; }
    const tri = v.target === 34963, s = tri ? SIZE[a.componentType] : stride(a), count = b.length / s, d = tri ? M.encodeGltfBuffer(b, count, s, 'TRIANGLES') : M.encodeGltfBuffer(b, count, s, 'ATTRIBUTES');
    v.extensions = { [X]: { buffer: 0, byteOffset: put(d), byteLength: d.length, byteStride: s, count, mode: tri ? 'TRIANGLES' : 'ATTRIBUTES' } }; v.buffer = 1; full += (4 - (full % 4)) % 4; v.byteOffset = full; full += b.length;
  });
  j.buffers = [{ byteLength: len }, { byteLength: full, extensions: { [X]: { fallback: true } } }]; for (const k of ['extensionsUsed', 'extensionsRequired']) (j[k] ??= []).push(X);
  const js = Buffer.from(JSON.stringify(j)), jp = (4 - (js.length % 4)) % 4, bp = (4 - (len % 4)) % 4, out = Buffer.alloc(28 + js.length + jp + len + bp); [0x46546c67, 2, out.length, js.length + jp, 0x4e4f534a].forEach((x, i) => out.writeUInt32LE(x, i * 4));
  js.copy(out, 20); out.fill(32, 20 + js.length, 20 + js.length + jp); let o = 20 + js.length + jp; out.writeUInt32LE(len + bp, o); out.writeUInt32LE(0x004e4942, o + 4); o += 8; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}
for (const f of process.argv[1]?.endsWith('pack.mjs') ? process.argv.slice(2) : []) { const a = readFileSync(f), b = pack(a); writeFileSync(f, b); console.log(f, (a.length / 1024).toFixed(0), '->', (b.length / 1024).toFixed(0), 'KB'); }
