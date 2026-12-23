import { createHash } from 'node:crypto';
import { cpSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** Writes dist/sw.js with an exact, content-hashed list of what offline play needs. */
function offline(): Plugin {
  return { name: 'dume-offline', apply: 'build', closeBundle() {
    const out = 'dist', walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
    // Compressed textures need the transcoder; ship it from our own origin only when an asset uses it.
    if (walk(out).some((f) => f.endsWith('.glb') && readFileSync(f).includes('KHR_texture_basisu')) && existsSync('node_modules/three/examples/jsm/libs/basis')) cpSync('node_modules/three/examples/jsm/libs/basis', join(out, 'decoders/basis'), { recursive: true, filter: (s) => !/README|gltf/.test(s) });
    const files = walk(out).map((f) => ({ url: '/' + relative(out, f).replaceAll('\\', '/'), f })).filter((x) => !/^\/(sw\.js|\.htaccess|third-party-notices\.txt)$/.test(x.url) && !x.url.endsWith('.map'));
    const extra = files.filter((x) => /closeup/.test(x.url)), core = files.filter((x) => !extra.includes(x)), hash = createHash('sha256'); for (const x of files) hash.update(x.url).update(readFileSync(x.f)); const src = readFileSync('src/app/sw.js', 'utf8'); hash.update(src);
    writeFileSync(join(out, 'sw.js'), src.replace('__VERSION__', hash.digest('hex').slice(0, 12)).replace('__CORE__', JSON.stringify(core.map((x) => (x.url === '/index.html' ? '/' : x.url)))).replace('__EXTRA__', JSON.stringify(extra.map((x) => x.url))));
  } };
}
export default defineConfig({ plugins: [offline()], build: { target: 'es2022', chunkSizeWarningLimit: 4000, assetsInlineLimit: 0 }, server: { host: '127.0.0.1' }, preview: { host: '127.0.0.1' }, test: { testTimeout: 60000 } } as Parameters<typeof defineConfig>[0]);
