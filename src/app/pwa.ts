import type { Game } from './game.ts';
const SAVE = { saving: 'Saving for offline play', saved: 'Saved. Works without a connection', retry: 'Not saved for offline play yet. It will try again', none: '' };
/** Install the offline cache and say when it's really there. New versions wait until the player says so, or until nothing is in progress. */
export function registerPwa(game: Game, status: (text: string) => void) {
  let started = false, waiting: ServiceWorker | null = null, applying = false, tries = 0, toldSaved = false; const seen = new WeakSet<ServiceWorker>(), none = { started() { started = true; } };
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return none;
  const sw = navigator.serviceWorker, had = !!sw.controller;
  // Another copy of the game may switch versions. This one only reloads if it asked to, or if nothing has started.
  sw.addEventListener('controllerchange', () => { if (had && (applying || !started)) { applying = false; location.reload(); } });
  sw.addEventListener('message', (e) => { if (e.data === 'whole') saved(); if (e.data === 'partial') again(); if (e.data === 'busy') { applying = false; if (started) game.hud.toast('Dume is open somewhere else. Close it there, then restart here.', 'OK'); } });
  const apply = () => { applying = true; waiting?.postMessage('apply'); }, ready = (w: ServiceWorker) => { waiting = w; if (!started) apply(); else game.hud.toast('A new version is ready.', 'Restart', apply); };
  const saved = () => { status(SAVE.saved); if (started && !had && !toldSaved) game.hud.toast('Saved. Dume now works without a connection.'); toldSaved = true; };
  const again = () => { status(SAVE.retry); if (tries++ < 6) setTimeout(install, Math.min(120, 5 * 2 ** tries) * 1000); };
  const install = () => {
    if (!had) status(SAVE.saving);
    sw.register(`${import.meta.env.BASE_URL}sw.js`).then((r) => {
      if (r.active) r.active.postMessage('check'); if (r.waiting && had) ready(r.waiting);
      const watch = (w: ServiceWorker | null) => { if (!w || seen.has(w)) return; seen.add(w); w.addEventListener('statechange', () => { if (w.state === 'installed' && sw.controller) ready(w); if (w.state === 'activated') saved(); if (w.state === 'redundant' && !r.active) again(); }); };
      watch(r.installing); r.addEventListener('updatefound', () => watch(r.installing));
      // Ask now: left alone, a browser can take its time noticing a new version.
      if (r.active) r.update().catch(() => { /* offline, or the server is busy */ });
      void sw.ready.then((x) => setTimeout(() => x.active?.postMessage('extras'), 8000));
    }).catch(() => { if (had) status(SAVE.saved); else again(); });
  };
  install(); addEventListener('online', () => { if (!toldSaved) { tries = 0; install(); } });
  return none;
}
