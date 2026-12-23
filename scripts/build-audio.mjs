// Cuts the gore sounds out of the original recordings and packs them into one file. Usage: node scripts/build-audio.mjs <folder of originals named by Freesound id>
// Everything is Creative Commons Zero except the men screaming (900000 to 900007, the eight files of the "Aargh! Male Screams" pack), which is CC BY 3.0. Sources are listed in docs/audio-sources.md.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const raw = process.argv[2]; if (!raw) throw new Error('Say where the original recordings are.');
const SR = 44100, GAP = 0.09, LEAD = 0.25;
// group: [level, [recording, start, length] ...]. Level is the loudness each take is matched to, in dB RMS over its loudest 60 ms.
const CUTS = {
  tear: [-11, [814734, 0.31, 0.5], [814734, 2.67, 0.32], [814734, 3.03, 0.5], [814734, 3.87, 0.8], [739188, 1.12, 0.75], [607909, 0.41, 0.6], [607909, 14.62, 0.9]],
  crunch: [-10, [574752, 0.345, 0.14], [574752, 1.24, 0.2], [574752, 3.585, 0.55], [574752, 7.035, 0.2], [574752, 7.725, 0.2], [574751, 10.095, 0.55], [574751, 14.845, 0.3], [211606, 3.875, 0.25], [211606, 52.09, 0.2], [116595, 0.845, 0.26]],
  squelch: [-12, [211605, 2.22, 0.2], [211605, 5.0, 0.6], [211605, 6.3, 0.3], [211605, 7.72, 0.45], [211605, 8.64, 0.5], [487546, 0.57, 0.7], [866651, 2.485, 0.3], [866651, 12.81, 0.6], [866651, 15.15, 0.5]],
  squeeze: [-15, [575333, 1.17, 0.5], [575333, 19.2, 0.32], [575333, 20.99, 0.4], [575333, 22.02, 0.45], [575333, 23.58, 0.38], [575333, 25.01, 0.4], [403520, 1.15, 0.3], [403520, 3.74, 0.3]],
  thud: [-9, [641046, 0, 0.7], [635046, 21.53, 0.6], [635046, 23.21, 0.4], [635046, 28.97, 0.25], [635046, 31.87, 0.2], [739191, 4.51, 0.16]],
  fall: [-9, [504626, 0.35, 0.9]],
  saw: [-13, [566040, 3.01, 0.62], [566040, 3.73, 0.7], [566040, 5.19, 0.7], [566040, 6.65, 0.62], [566040, 8.08, 0.64], [566040, 10.99, 0.6]],
  drip: [-17, [500310, 1.885, 0.2], [500310, 3.265, 0.22], [500310, 4.695, 0.22], [500310, 7.435, 0.2], [500310, 8.815, 0.25], [500310, 10.275, 0.25], [500310, 12.935, 0.28]],
  snarl: [-12, [479633, 3.24, 1.1], [479633, 6.48, 1.0], [479633, 18.1, 1.3], [479633, 21.3, 1.1], [479633, 29.54, 1.4], [479633, 36.04, 1.3], [479633, 40.74, 0.95]],
  bark: [-11, [424947, 19.46, 0.18], [424947, 30.86, 0.16], [424947, 35.36, 0.2], [424947, 36.04, 0.16], [479633, 8.8, 0.46], [479633, 27.94, 0.5]],
  growl: [-15, [424947, 14.82, 0.78], [424947, 17.32, 0.78], [341090, 4.02, 0.66]],
  yelp: [-12, [452180, 0.76, 0.36], [825629, 7.05, 0.28], [825629, 31.0, 0.2]],
  screamLow: [-10, [900000, 0, 0.8], [900001, 0, 0.6], [900002, 0, 0.68], [900003, 0, 0.8], [900004, 0, 0.88], [900005, 0, 1.03], [900006, 0, 1.2], [900007, 0, 0.8]],
  screamHigh: [-12, [384213, 0.67, 0.5], [384213, 1.93, 1.2], [384213, 3.93, 0.68], [384213, 10.93, 1.2], [384213, 17.53, 0.56], [384213, 26.68, 0.85]],
  gush: [-14, [654101, 0.08, 0.28], [654101, 1.53, 0.55], [654101, 3.25, 0.4], [654101, 4.97, 0.42]],
};
const cache = new Map(), pcm = (id) => { if (!cache.has(id)) { const b = execFileSync('ffmpeg', ['-v', 'fatal', '-i', join(raw, `${id}.mp3`), '-af', 'highpass=f=38', '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1e9 }); cache.set(id, new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))); } return cache.get(id); };
const map = {}, parts = []; let at = LEAD;
for (const [name, [level, ...takes]] of Object.entries(CUTS)) {
  map[name] = takes.map(([id, t, d]) => {
    const x = pcm(id).slice(Math.round(t * SR), Math.round((t + d) * SR)), n = x.length; if (n < d * SR * 0.9) throw new Error(`${id} is too short for ${t}+${d}`);
    const w = Math.round(0.06 * SR); let loud = 0; for (let i = 0; i + w <= n; i += w >> 2) { let s = 0; for (let k = 0; k < w; k++) s += x[i + k] ** 2; loud = Math.max(loud, Math.sqrt(s / w)); }
    const g = 10 ** (level / 20) / loud, fi = Math.round(0.003 * SR), fo = Math.round(Math.min(0.09, d * 0.35) * SR);
    // Soft limiting keeps sharp cracks from clipping while the quiet, close detail stays loud.
    for (let i = 0; i < n; i++) x[i] = Math.tanh(x[i] * g * 1.15) * 0.92 * Math.min(1, i / fi, (n - i) / fo);
    parts.push([at, x]); const r = [Number(at.toFixed(4)), Number((n / SR).toFixed(3))]; at += n / SR + GAP; return r;
  });
}
const total = new Float32Array(Math.ceil(at * SR)); for (const [t, x] of parts) total.set(x, Math.round(t * SR));
// A tick at 50 ms. The game finds it after decoding, which cancels out whatever padding a browser leaves at the front of an MP3.
for (let i = 0; i < 66; i++) total[Math.round(0.05 * SR) + i] = 0.8 * (i % 22 < 11 ? 1 : -1);
const f = join(tmpdir(), `dume-gore-${process.pid}.f32`); writeFileSync(f, Buffer.from(total.buffer)); mkdirSync('public/assets/audio', { recursive: true });
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', f, '-map_metadata', '-1', '-fflags', '+bitexact', '-c:a', 'libmp3lame', '-b:a', '112k', 'public/assets/audio/gore.mp3']);
writeFileSync('src/content/sfx.ts', `// Written by scripts/build-audio.mjs. Start and length, in seconds, of each take inside gore.mp3.\nexport const SFX_URL = '/assets/audio/gore.mp3', SFX_TICK = 0.05;\nexport const SFX = ${JSON.stringify(map)} as const satisfies Record<string, readonly (readonly [number, number])[]>;\nexport type Sfx = keyof typeof SFX;\n`);
console.log(`${parts.length} takes, ${at.toFixed(1)} s`);
