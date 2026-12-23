// Fails when dist/ holds anything that isn't on the list, or text that looks like a private path or key.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p.replaceAll('\\', '/')]; });
const OK = [/^dist\/(index\.html|sw\.js|manifest\.webmanifest|\.htaccess|third-party-notices\.txt)$/, /^dist\/icons\/[\w-]+\.png$/, /^dist\/assets\/fighters\/(mara|vic|len)\/(fight\.glb|closeup\.glb|portrait\.webp)$/, /^dist\/assets\/[\w.-]+-[\w-]{8}\.(js|css|woff2?|wasm)$/];
const bad = [], files = walk('dist'); let size = 0;
for (const f of files) { size += statSync(f).size; if (!OK.some((r) => r.test(f))) bad.push(`unexpected file ${f}`); const t = readFileSync(f).toString('latin1'); for (const r of [/[A-Z]:[\\/]+Users[\\/]/i, /references?-private/, /BEGIN [A-Z ]*PRIVATE KEY/, /sk-[A-Za-z0-9]{20}/, /api[_-]?key["']?\s*[:=]\s*["'][\w-]{12}/i]) if (r.test(t)) bad.push(`${f} matches ${r}`); }
console.log(`${files.length} files, ${(size / 1048576).toFixed(1)} MB`); if (bad.length) { console.error(bad.join('\n')); process.exit(1); } console.log('Only intended assets.');
