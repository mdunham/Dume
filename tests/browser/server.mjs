// A static server for dist/ that a test can change or switch off. It sends the security policy players get from .htaccess.
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.ktx2': 'image/ktx2', '.jpg': 'image/jpeg', '.wasm': 'application/wasm' };
const csp = readFileSync('public/.htaccess', 'utf8').match(/Content-Security-Policy "([^"]+)"/)[1];
export async function serve(edit = (path, body) => body) {
  const srv = createServer((q, a) => { const u = new URL(q.url, 'http://x').pathname, f = join('dist', u === '/' ? 'index.html' : u); const body = existsSync(f) ? edit(u, readFileSync(f)) : null; if (!body) { a.writeHead(404).end(); return; } a.writeHead(200, { 'content-type': MIME[extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-store', 'content-security-policy': csp }).end(body); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); process.env.DUME_URL = `http://127.0.0.1:${srv.address().port}/`;
  return { stop: async () => { srv.closeAllConnections(); await new Promise((r) => srv.close(r)); } };
}
