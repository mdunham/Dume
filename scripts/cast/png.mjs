// Minimal PNG reader for the texture encoder: 8 bit, RGB, RGBA or grey, no interlacing, which is all the paint script writes.
import { inflateSync } from 'node:zlib';
export async function decodePng(buf) {
  const b = Buffer.from(buf); let o = 8, w = 0, h = 0, ch = 4; const id = [];
  while (o < b.length) { const n = b.readUInt32BE(o), t = b.toString('latin1', o + 4, o + 8), d = b.subarray(o + 8, o + 8 + n); if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ch = { 0: 1, 2: 3, 6: 4 }[d[9]]; if (d[8] !== 8 || !ch || d[12]) throw new Error('unsupported PNG'); } else if (t === 'IDAT') id.push(d); o += 12 + n; }
  const raw = inflateSync(Buffer.concat(id)), st = w * ch, px = new Uint8Array(st * h), out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) { const f = raw[y * (st + 1)]; for (let x = 0; x < st; x++) { const v = raw[y * (st + 1) + 1 + x], a = x >= ch ? px[y * st + x - ch] : 0, u = y ? px[(y - 1) * st + x] : 0, c = y && x >= ch ? px[(y - 1) * st + x - ch] : 0; let r = 0; if (f === 1) r = a; else if (f === 2) r = u; else if (f === 3) r = (a + u) >> 1; else if (f === 4) { const p = a + u - c, pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - c); r = pa <= pb && pa <= pc ? a : pb <= pc ? u : c; } px[y * st + x] = v + r; } }
  for (let i = 0; i < w * h; i++) { out[i * 4] = px[i * ch]; out[i * 4 + 1] = ch === 1 ? px[i] : px[i * ch + 1]; out[i * 4 + 2] = ch === 1 ? px[i] : px[i * ch + 2]; out[i * 4 + 3] = ch === 4 ? px[i * 4 + 3] : 255; }
  return { data: out, width: w, height: h };
}
