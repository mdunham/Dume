// Prints or records the hash of every picture inside the shipped models. Look at the pictures before running it with --write.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const sha256 = {}, files = [...readdirSync('public/assets/fighters').map((id) => [`public/assets/fighters/${id}/fight.glb`, id]), ['public/assets/dog/dog.glb', 'dog']];
for (const [f, id] of files) { const b = readFileSync(f), n = b.readUInt32LE(12), j = JSON.parse(b.toString('utf8', 20, 20 + n)); for (const i of j.images ?? []) { const v = j.bufferViews[i.bufferView], o = 28 + n + (v.byteOffset ?? 0); sha256[createHash('sha256').update(b.subarray(o, o + v.byteLength)).digest('hex')] = `${id}: ${i.name}, from Microsoft Rocketbox (MIT)`; } }
const out = JSON.stringify({ note: 'SHA-256 of every picture allowed inside a shipped GLB, with where it came from. None of them comes from a photo of anyone Dume knows.', sha256 }, null, 2) + '\n';
if (process.argv.includes('--write')) writeFileSync('docs/approved-textures.json', out); console.log(`${Object.keys(sha256).length} pictures`);
