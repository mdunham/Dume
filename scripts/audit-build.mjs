// Fails when dist/ holds anything that isn't on the list, or text that looks like a private path or key.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p.replaceAll('\\', '/')]; });
const OK = [/^dist\/(index\.html|sw\.js|manifest\.webmanifest|\.htaccess|third-party-notices\.txt)$/, /^dist\/icons\/[\w-]+\.png$/, /^dist\/assets\/fighters\/(mara|vic|len|boone|dusty|roz)\/(fight\.glb|portrait\.webp)$/, /^dist\/assets\/dog\/dog\.glb$/, /^dist\/assets\/fx\/fx\.webp$/, /^dist\/assets\/plant\/(floor_[cnr]|wall_[cn]|tread_[cnr]|paint_[mn]|wood_[cn])\.ktx2$/, /^dist\/assets\/plant\/probe\.hdr$/, /^dist\/og\.jpg$/, /^dist\/assets\/audio\/(gore|music|voice-(mara|vic|len|boone|dusty|roz))\.mp3$/, /^dist\/assets\/[\w.-]+-[\w-]{8}\.(js|css|woff2?|wasm)$/];
const bad = [], files = walk('dist'); let size = 0;
for (const f of files) { size += statSync(f).size; if (!OK.some((r) => r.test(f))) bad.push(`unexpected file ${f}`); const t = readFileSync(f).toString('latin1'); for (const r of [/[A-Z]:[\\/]+Users[\\/]/i, /references?-private/, /BEGIN [A-Z ]*PRIVATE KEY/, /sk-[A-Za-z0-9]{20}/, /api[_-]?key["']?\s*[:=]\s*["'][\w-]{12}/i]) if (r.test(t)) bad.push(`${f} matches ${r}`); }
// Look inside each model. Pictures must be on the approved list, nothing may point outside the file, and no metadata may hold a path.
const approved = new Set(Object.keys(JSON.parse(readFileSync('docs/approved-textures.json', 'utf8')).sha256));
export function auditGlb(name, b) {
  const out = [], n = b.readUInt32LE(12), j = JSON.parse(b.toString('utf8', 20, 20 + n)), bin = 28 + n;
  for (const x of [...(j.buffers ?? []), ...(j.images ?? [])]) if (x.uri) out.push(`${name} points outside itself: ${x.uri.slice(0, 60)}`);
  for (const i of j.images ?? []) { if (i.bufferView === undefined) continue; const v = j.bufferViews[i.bufferView], h = createHash('sha256').update(b.subarray(bin + (v.byteOffset ?? 0), bin + (v.byteOffset ?? 0) + v.byteLength)).digest('hex'); if (!approved.has(h)) out.push(`${name} holds a picture that isn't approved: ${i.name ?? 'unnamed'} ${h}`); }
  const text = (o, at) => { if (typeof o === 'string') { if (/[\\/].*\.\w{2,5}$|^[A-Za-z]:|\.(jpe?g|png|heic|psd|blend|tiff?)$/i.test(o)) out.push(`${name} ${at} looks like a file path: ${o.slice(0, 60)}`); } else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (k !== 'mimeType') text(v, `${at}.${k}`); };
  text({ ...j, images: j.images?.map((i) => ({ name: i.name, extras: i.extras })) }, 'glTF'); return out;
}
for (const f of files) if (f.endsWith('.glb')) bad.push(...auditGlb(f, readFileSync(f)));
console.log(`${files.length} files, ${(size / 1048576).toFixed(1)} MB`); if (bad.length) { console.error(bad.join('\n')); process.exit(1); } console.log('Only intended assets.');
