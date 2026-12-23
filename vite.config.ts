import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** Writes dist/sw.js with an exact, content-hashed list of what offline play needs. */
function offline(): Plugin {
  return { name: 'dume-offline', apply: 'build', closeBundle() {
    const out = 'dist', walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
    // The texture transcoder is built from our own origin; players only need it cached if an asset is actually compressed that way.
    const ktx = walk(out).some((f) => f.endsWith('.glb') && readFileSync(f).includes('KHR_texture_basisu')), skip = (u: string) => u.endsWith('.map') || u.endsWith('.woff') || (!ktx && /basis_transcoder|KTX2Loader/.test(u));
    const files = walk(out).map((f) => ({ url: '/' + relative(out, f).replaceAll('\\', '/'), f })).filter((x) => !/^\/(sw\.js|\.htaccess|third-party-notices\.txt)$/.test(x.url) && !skip(x.url));
    const extra = files.filter((x) => /closeup|voice-|music/.test(x.url)).sort((a, b) => Number(/closeup/.test(a.url)) - Number(/closeup/.test(b.url))), core = files.filter((x) => !extra.includes(x)), hash = createHash('sha256'); for (const x of files) hash.update(x.url).update(readFileSync(x.f)); const src = readFileSync('src/app/sw.js', 'utf8'); hash.update(src);
    writeFileSync(join(out, 'sw.js'), src.replace('__VERSION__', hash.digest('hex').slice(0, 12)).replace('__CORE__', JSON.stringify(core.map((x) => (x.url === '/index.html' ? '/' : x.url)))).replace('__EXTRA__', JSON.stringify(extra.map((x) => x.url))));
  } };
}
export default defineConfig({ plugins: [offline()], build: { target: 'es2022', chunkSizeWarningLimit: 6000, assetsInlineLimit: 0 }, server: { host: '127.0.0.1' }, preview: { host: '127.0.0.1' }, test: { testTimeout: 60000 } } as Parameters<typeof defineConfig>[0]);
