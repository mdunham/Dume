// Dume offline cache. Version and file lists are filled in at build time.
const V = '__VERSION__', CORE = __CORE__, EXTRA = __EXTRA__, NAME = `dume-${V}`;
self.addEventListener('install', (e) => e.waitUntil(caches.open(NAME).then((c) => c.addAll(CORE.map((u) => new Request(u, { cache: 'no-cache' }))))));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n.startsWith('dume-') && n !== NAME).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('message', (e) => {
  // Taking over reloads every open copy of the game, so only do it when the one asking is the only one.
  if (e.data === 'apply') e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((c) => (c.length > 1 ? e.source?.postMessage('busy') : self.skipWaiting())));
  // Browsers may throw the cache away and keep the worker. Put back whatever is missing before promising anything.
  if (e.data === 'check') e.waitUntil(caches.open(NAME).then(async (c) => { let whole = true; for (const u of CORE) if (!(await c.match(u))) await c.add(new Request(u, { cache: 'no-cache' })).catch(() => { whole = false; }); e.source?.postMessage(whole ? 'whole' : 'partial'); }));
  // Voices and music are a bonus: fetched after the game is up, one at a time, and never required.
  if (e.data === 'extras') e.waitUntil(caches.open(NAME).then(async (c) => { for (const u of EXTRA) if (!(await c.match(u))) await c.add(u).catch(() => {}); }));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (e.request.mode === 'navigate') { if (u.pathname === '/' || u.pathname === '/index.html') e.respondWith(caches.open(NAME).then((c) => c.match('/')).then((r) => r || fetch(e.request))); return; }
  e.respondWith(caches.open(NAME).then(async (c) => { const hit = await c.match(u.pathname); if (hit) return hit; const r = await fetch(e.request); if (r.ok && r.status === 200 && EXTRA.includes(u.pathname)) c.put(u.pathname, r.clone()); return r; }));
});
