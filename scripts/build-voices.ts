// Records every line with Kokoro 82M (Apache 2.0), a speech model that runs on this computer. Stock voices, nobody's voice is copied, nothing is uploaded.
// KOKORO_DIR=<folder whose node_modules has kokoro-js> node scripts/build-voices.ts [fighter ...]      Add PART=1/2 to split the recording over two runs, then run once more without it to pack.
// It rests between clips (REST, in ms) and waits while private/voices/pause exists, which keeps a small laptop cool.
// Raw takes stay in private/voices, so only new or changed lines are recorded again.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { BANKS } from '../src/content/banks.ts';
import { ROSTER } from '../src/content/profiles.ts';
import { variants, voiceKey } from '../src/dialogue/spoken.ts';
const CAST: Record<string, [string, number]> = { mara: ['bf_emma', 1.1], vic: ['bm_fable', 1.12], len: ['bm_lewis', 1.02], boone: ['am_fenrir', 1.16], dusty: ['am_echo', 1.0], roz: ['af_bella', 1.22] };
const names = Object.fromEntries(ROSTER.map((p) => [p.id, p.displayName])), want = process.argv.slice(2), ids = want.length ? want : ROSTER.map((p) => p.id), ff = process.env.FFMPEG ?? 'ffmpeg', run = promisify(execFile);
const rest = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Shouted capitals would be read out as letters. */
const say = (t: string) => t.replace(/[’‘]/g, "'").replace(/[“”]/g, '').replace(/\b[A-Z]{2,}(?:'[A-Z]+)?\b/g, (w) => (w === 'HR' ? 'H R' : w.toLowerCase())).replace(/^./, (c) => c.toUpperCase());
const jobs = ids.flatMap((id) => { mkdirSync(`private/voices/${id}`, { recursive: true }); return [...new Set(BANKS[id]!.flatMap((l) => variants(l, names)))].map((text) => ({ id, text, key: voiceKey(text), raw: `private/voices/${id}/${CAST[id]![0]}-${CAST[id]![1]}-${voiceKey(text)}.wav` })); });
const todo = jobs.filter((j) => !existsSync(j.raw)); console.log(jobs.length, 'clips,', todo.length, 'to record');
if (todo.length) {
  const [k, n] = (process.env.PART ?? '1/1').split('/').map(Number) as [number, number], mine = todo.filter((_, i) => i % n === k - 1).slice(0, Number(process.env.LIMIT ?? 1e9)), dir = process.env.KOKORO_DIR; if (!dir) throw new Error('Set KOKORO_DIR');
  const { KokoroTTS } = (await import(pathToFileURL(`${dir}/node_modules/kokoro-js/dist/kokoro.js`).href)) as { KokoroTTS: { from_pretrained(m: string, o: object): Promise<{ generate(t: string, o: object): Promise<{ save(f: string): Promise<void> }> }> } };
  const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' }), t0 = Date.now();
  for (const [i, j] of mine.entries()) { const [voice, speed] = CAST[j.id]!; await (await tts.generate(say(j.text), { voice, speed })).save(j.raw); await rest(Number(process.env.REST ?? 1200)); while (existsSync("private/voices/pause")) await rest(1000); if (i % 25 === 24 || i === mine.length - 1) console.log(`${i + 1}/${mine.length}`, `${((Date.now() - t0) / 1000 / (i + 1)).toFixed(2)} s each`); }
  if (process.env.PART || process.env.LIMIT) process.exit(0);
}
// Pack: one small MP3 per line, end to end in one file per fighter, with a table saying where each starts.
const table = (existsSync('src/content/voices.json') ? JSON.parse(readFileSync('src/content/voices.json', 'utf8')) : {}) as Record<string, Record<string, [number, number, number]>>;
const clean = async (raw: string) => { const mp3 = raw.replace('.wav', '.mp3'); if (!existsSync(mp3) || statSync(mp3).mtimeMs < statSync(raw).mtimeMs) await run(ff, ['-v', 'error', '-y', '-i', raw, '-af', 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.03,areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.08,areverse,highpass=f=100,loudnorm=I=-16:TP=-2:LRA=9', '-ac', '1', '-ar', '24000', '-c:a', 'libmp3lame', '-b:a', '32k', '-write_xing', '0', '-id3v2_version', '0', '-map_metadata', '-1', mp3]); return readFileSync(mp3); };
mkdirSync('public/assets/audio', { recursive: true });
for (const id of ids) {
  const mine = jobs.filter((j) => j.id === id), bufs: Buffer[] = []; for (let i = 0; i < mine.length; i += 4) bufs.push(...(await Promise.all(mine.slice(i, i + 4).map((j) => clean(j.raw)))));
  let at = 0; table[id] = Object.fromEntries(mine.map((j, i) => { const n = bufs[i]!.length, r: [number, number, number] = [at, n, +(n / 4000).toFixed(2)]; at += n; return [j.key, r]; })); if (Object.keys(table[id]!).length !== mine.length) throw new Error(`${id}: two lines share a key`);
  writeFileSync(`public/assets/audio/voice-${id}.mp3`, Buffer.concat(bufs)); console.log(id, mine.length, 'clips', (at / 1024).toFixed(0), 'KB', (at / 4000).toFixed(0), 's');
}
writeFileSync('src/content/voices.json', JSON.stringify(table) + '\n');
