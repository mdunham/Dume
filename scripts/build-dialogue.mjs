import { mkdirSync, writeFileSync } from 'node:fs';
import * as src from './dialogue-source.mjs';
const REQUIRED = ['FIGHT_ASSIGNED', 'GRAB_REPEATED', 'PROP_HIT', 'LEDGE_FALL', 'ATTACK_WHIFF', 'TAUNT_HEARD', 'LIMB_LOST', 'INJURED_RECOVERY', 'FIGHT_WON', 'KO', 'DEATH'];
const errors = [], seen = new Map();
mkdirSync('src/content/dialogue', { recursive: true });
for (const speaker of ['mara', 'vic', 'len', 'boone', 'dusty', 'roz']) {
  const count = {}, out = src[speaker].map(([trigger, targetKind, angerBand, i, text, pre = {}, x = {}]) => {
    const key = `${speaker}_${trigger.toLowerCase()}_${targetKind}`; count[key] = (count[key] ?? 0) + 1;
    const need = {}; // placeholders are only legal when the record guarantees the binding
    if (text.includes('{{limb}}') && !['LIMB_LOST', 'INJURED_RECOVERY'].includes(trigger)) errors.push(`${speaker}: unbound limb: ${text}`);
    if (text.includes('{{prop}}') && trigger !== 'PROP_HIT') errors.push(`${speaker}: unbound prop: ${text}`);
    if (text.includes('{{rival}}')) { if (targetKind !== 'rival' && !['KO', 'DEATH'].includes(trigger)) errors.push(`${speaker}: unbound rival: ${text}`); need.rivalKnown = true; }
    if (text.length > 100) errors.push(`${speaker}: too long (${text.length}): ${text}`);
    const norm = text.toLowerCase().replace(/[^a-z ]/g, ''); if (seen.has(norm)) errors.push(`duplicate: ${text}`); seen.set(norm, speaker);
    return { id: `${key}_${String(count[key]).padStart(2, '0')}`, speakerProfileId: speaker, trigger, targetKind, angerBand, intensity: i === 'h' ? 'high' : 'medium', prerequisites: { speakerAlive: true, ...need, ...pre }, text, weight: Object.keys(pre).length ? 2 : 1, ...(x.reply ? { replyTag: x.reply } : {}), ...(x.replyTo ? { replyTo: x.replyTo } : {}) };
  });
  for (const t of REQUIRED) { const n = out.filter((l) => l.trigger === t).length; if (n < 3) errors.push(`${speaker}: only ${n} lines for ${t}`); }
  writeFileSync(`src/content/dialogue/${speaker}.json`, JSON.stringify(out, null, 1) + '\n');
  console.log(speaker, out.length, 'lines,', out.filter((l) => l.intensity === 'high').length, 'high');
}
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
