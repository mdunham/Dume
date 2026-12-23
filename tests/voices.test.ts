import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BANKS } from '../src/content/banks.ts';
import { ROSTER } from '../src/content/profiles.ts';
import { variants, voiceKey } from '../src/dialogue/spoken.ts';
const table = JSON.parse(readFileSync('src/content/voices.json', 'utf8')) as Record<string, Record<string, [number, number, number]>>, names = Object.fromEntries(ROSTER.map((p) => [p.id, p.displayName]));
describe('voices', () => {
  for (const { id } of ROSTER) it(`${id}: every way every line can come out has a recording`, () => {
    const said = [...new Set(BANKS[id]!.flatMap((l) => variants(l, names)))], file = `public/assets/audio/voice-${id}.mp3`; expect(existsSync(file)).toBe(true); const tape = readFileSync(file), t = table[id] ?? {};
    expect(said.filter((s) => !t[voiceKey(s)])).toEqual([]); expect(new Set(said.map(voiceKey)).size).toBe(said.length); expect(Object.keys(t).length).toBe(said.length);
    // Each clip is inside the tape, starts on an MP3 frame, and takes about as long as somebody saying it would.
    for (const s of said) { const [at, n, sec] = t[voiceKey(s)]!; expect(at + n).toBeLessThanOrEqual(tape.length); expect(tape[at] === 0xff && (tape[at + 1]! & 0xe0) === 0xe0, s).toBe(true); expect(sec, s).toBeGreaterThan(Math.min(0.5, s.length * 0.02)); expect(sec, s).toBeLessThan(2.5 + s.length * 0.16); }
  });
});
