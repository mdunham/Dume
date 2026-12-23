// Encodes the plant's surfaces to KTX2. Sources come from scripts/fx/plant.py.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { encodeToKTX2 } from 'ktx2-encoder';
import { decodePng } from './cast/png.mjs';
if (!existsSync('private/plant/floor_c.png')) { console.log('No plant sources here, keeping what is in public/.'); process.exit(0); }
const only = process.argv.slice(2), log = console.log; let sum = 0;
for (const n of ['floor_c', 'floor_n', 'floor_r', 'wall_c', 'wall_n', 'tread_c', 'tread_n', 'tread_r', 'paint_m', 'paint_n', 'wood_c', 'wood_n']) {
  if (only.length && !only.includes(n)) continue; const k = n.slice(-1); console.log = () => {};
  const d = await encodeToKTX2(new Uint8Array(readFileSync(`private/plant/${n}.png`)), { isUASTC: false, qualityLevel: k === 'n' ? 190 : k === 'c' ? 200 : 150, compressionLevel: 2, generateMipmap: true, isNormalMap: k === 'n', isPerceptual: k === 'c', isSetKTX2SRGBTransferFunc: k === 'c', isKTX2File: true, imageDecoder: decodePng }); console.log = log;
  writeFileSync(`public/assets/plant/${n}.ktx2`, d); sum += d.length; console.log(n, (d.length / 1024).toFixed(0), 'KB');
}
console.log('total', (sum / 1024).toFixed(0), 'KB');
