import type { Game } from './game.ts';
/** Install the offline cache. New versions wait until the player says so, or until nothing is in progress. */
export function registerPwa(game: Game) {
  let started = false, waiting: ServiceWorker | null = null, reloading = false; const none = { started() { started = true; } };
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return none;
  const had = !!navigator.serviceWorker.controller; navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !reloading) { reloading = true; location.reload(); } });
  const apply = () => waiting?.postMessage('apply'); const ready = (w: ServiceWorker) => { waiting = w; if (!started) apply(); else game.hud.toast('A new version is ready.', 'Restart', apply); };
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).then((r) => {
    if (r.waiting && had) ready(r.waiting); r.addEventListener('updatefound', () => { const w = r.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) ready(w); }); });
    void navigator.serviceWorker.ready.then((x) => setTimeout(() => x.active?.postMessage('extras'), 8000));
  }).catch(() => { /* still playable online */ });
  return none;
}
