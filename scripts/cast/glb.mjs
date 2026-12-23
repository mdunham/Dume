// A small GLB writer. three's exporter can't share vertices between detail levels or embed KTX2.
const F = 5126, U32 = 5125, U16 = 5123, U8 = 5121, I8 = 5120;
export class Glb {
  constructor(name) { this.j = { asset: { version: '2.0', generator: 'dume' }, extensionsUsed: ['KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'], scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name, children: [] }], meshes: [], accessors: [], bufferViews: [], materials: [], buffers: [{ byteLength: 0 }] }; this.parts = []; this.len = 0; }
  view(bytes, target) { const pad = (4 - (this.len % 4)) % 4; if (pad) { this.parts.push(new Uint8Array(pad)); this.len += pad; } const v = { buffer: 0, byteOffset: this.len, byteLength: bytes.byteLength }; if (target) v.target = target; this.j.bufferViews.push(v); this.parts.push(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)); this.len += bytes.byteLength; return this.j.bufferViews.length - 1; }
  acc(arr, type, comp, o = {}) { const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type], stride = o.stride, view = this.view(arr, o.target), a = { bufferView: view, componentType: comp, count: o.count ?? arr.length / n, type }; if (stride) this.j.bufferViews[view].byteStride = stride; if (o.norm) a.normalized = true; if (o.minmax) { a.min = Array(n).fill(Infinity); a.max = Array(n).fill(-Infinity); for (let i = 0; i < arr.length; i++) { a.min[i % n] = Math.min(a.min[i % n], arr[i]); a.max[i % n] = Math.max(a.max[i % n], arr[i]); } } this.j.accessors.push(a); return this.j.accessors.length - 1; }
  node(n, parent = 0) { this.j.nodes.push(n); const i = this.j.nodes.length - 1; (this.j.nodes[parent].children ??= []).push(i); return i; }
  skeleton(list, map) {
    const at = {}, inv = new Float32Array(16 * list.length); list.forEach((b, i) => { const par = b.parent ? list.find((q) => q.name === map[b.parent]) : null; at[b.name] = this.node({ name: b.name, translation: par ? b.at.map((x, a) => x - par.at[a]) : b.at }, par ? at[par.name] : 0); inv.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -b.at[0], -b.at[1], -b.at[2], 1], i * 16); });
    this.j.skins = [{ joints: list.map((b) => at[b.name]), inverseBindMatrices: this.acc(inv, 'MAT4', F) }];
  }
  image(name, data) { this.j.images ??= []; this.j.textures ??= []; this.j.samplers ??= [{ magFilter: 9729, minFilter: 9987 }]; this.j.images.push({ name, mimeType: 'image/ktx2', bufferView: this.view(data) }); this.j.textures.push({ sampler: 0, extensions: { KHR_texture_basisu: { source: this.j.images.length - 1 } } }); for (const k of ['extensionsUsed', 'extensionsRequired']) if (!this.j[k].includes('KHR_texture_basisu')) this.j[k].push('KHR_texture_basisu'); return this.j.textures.length - 1; }
  material(name, t) { const m = { name, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: t.rough == null ? 0.8 : 1 } }; if (t.color != null) m.pbrMetallicRoughness.baseColorTexture = { index: t.color }; if (t.rough != null) m.pbrMetallicRoughness.metallicRoughnessTexture = { index: t.rough }; if (t.normal != null) m.normalTexture = { index: t.normal }; if (t.cutout) { m.alphaMode = 'MASK'; m.alphaCutoff = 0.4; m.doubleSided = true; } this.j.materials.push(m); return this.j.materials.length - 1; }
  skin(name, v, index, far, material) {
    const n = v.pos.length / 3, nor = new Int8Array(n * 4), idx = (a) => this.acc(n > 65535 ? a : new Uint16Array(a), 'SCALAR', n > 65535 ? U32 : U16, { target: 34963 }); for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) nor[i * 4 + a] = Math.round(v.nor[i * 3 + a] * 127);
    const seg = new Uint8Array(n * 4); for (let i = 0; i < n; i++) seg[i * 4] = v.seg[i];
    const attributes = { POSITION: this.acc(v.pos, 'VEC3', F, { minmax: true, target: 34962 }), NORMAL: this.acc(nor, 'VEC3', I8, { norm: true, stride: 4, count: n, target: 34962 }), JOINTS_0: this.acc(new Uint8Array(v.joint), 'VEC4', U8, { target: 34962 }), WEIGHTS_0: this.acc(new Uint8Array(v.weight), 'VEC4', U8, { norm: true, target: 34962 }), _SEG: this.acc(seg, 'SCALAR', U8, { stride: 4, count: n, target: 34962 }) };
    if (v.uv) attributes.TEXCOORD_0 = this.acc(new Float32Array(v.uv), 'VEC2', F, { target: 34962 });
    const prim = { attributes, indices: idx(index), material }; if (v.morphs) prim.targets = v.morphs.map((m) => ({ POSITION: this.acc(new Float32Array(m), 'VEC3', F, { minmax: true, target: 34962 }) }));
    this.j.meshes.push({ name, primitives: [prim], ...(v.morphs ? { weights: v.morphs.map(() => 0), extras: { targetNames: v.names } } : {}) }); this.node({ name, mesh: this.j.meshes.length - 1, skin: 0 });
    this.j.meshes.push({ name: `far_${name}`, primitives: [{ attributes, indices: idx(far), material }] }); this.node({ name: `far_${name}`, mesh: this.j.meshes.length - 1, skin: 0 });
  }
  caps(c) {
    const n = c.p.length / 3, m = this.material('wound', {}), w = new Uint8Array(n * 4), J = new Uint8Array(n * 4), col = new Uint8Array(n * 4), nor = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { w[i * 4] = 255; J[i * 4] = c.bone[i]; for (let a = 0; a < 3; a++) col[i * 4 + a] = Math.round(c.c[i * 3 + a] * 255); col[i * 4 + 3] = 255; }
    const sub = (a, b) => [c.p[a * 3] - c.p[b * 3], c.p[a * 3 + 1] - c.p[b * 3 + 1], c.p[a * 3 + 2] - c.p[b * 3 + 2]]; for (let i = 0; i < c.idx.length; i += 3) { const [a, b, d] = c.idx.slice(i, i + 3), e = sub(b, a), f = sub(d, a), x = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; for (const q of [a, b, d]) for (let k = 0; k < 3; k++) nor[q * 3 + k] += x[k]; }
    const N = new Int8Array(n * 4); for (let i = 0; i < n; i++) { const l = Math.hypot(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]) || 1; for (let k = 0; k < 3; k++) N[i * 4 + k] = Math.round((nor[i * 3 + k] / l) * 127); }
    this.j.materials[m].doubleSided = true; this.j.materials[m].pbrMetallicRoughness.roughnessFactor = 0.3;
    this.j.meshes.push({ name: 'skin_caps', primitives: [{ attributes: { POSITION: this.acc(new Float32Array(c.p), 'VEC3', F, { minmax: true, target: 34962 }), NORMAL: this.acc(N, 'VEC3', I8, { norm: true, stride: 4, count: n, target: 34962 }), COLOR_0: this.acc(col, 'VEC4', U8, { norm: true, target: 34962 }), JOINTS_0: this.acc(J, 'VEC4', U8, { target: 34962 }), WEIGHTS_0: this.acc(w, 'VEC4', U8, { norm: true, target: 34962 }) }, indices: this.acc(new Uint16Array(c.idx), 'SCALAR', U16, { target: 34963 }), material: m }] });
    this.node({ name: 'skin_caps', mesh: this.j.meshes.length - 1, skin: 0 });
  }
  extras(x) { this.j.nodes[0].extras = x; }
  finish() {
    const pad4 = (n) => (4 - (n % 4)) % 4; this.j.buffers[0].byteLength = this.len; if (!this.j.images) { this.j.extensionsUsed = ['KHR_mesh_quantization']; }
    let js = new TextEncoder().encode(JSON.stringify(this.j)); const jp = pad4(js.length), bp = pad4(this.len), total = 12 + 8 + js.length + jp + 8 + this.len + bp, out = Buffer.alloc(total); let o = 0;
    for (const x of [0x46546c67, 2, total, js.length + jp, 0x4e4f534a]) { out.writeUInt32LE(x, o); o += 4; } out.set(js, o); o += js.length; out.fill(32, o, o + jp); o += jp; out.writeUInt32LE(this.len + bp, o); out.writeUInt32LE(0x004e4942, o + 4); o += 8; for (const p of this.parts) { out.set(p, o); o += p.length; } return out;
  }
}
