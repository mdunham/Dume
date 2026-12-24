import RAPIER from '@dimforge/rapier3d-compat';
import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import './ui/hud.css';
import { loadSkins } from './render/arena.ts';
import { loadDog } from './render/dog.ts';
import { Game, VOICES } from './app/game.ts';
import { registerPwa } from './app/pwa.ts';
import { loadSettings } from './app/settings.ts';
import { ROSTER } from './content/profiles.ts';
import { Director } from './dialogue/director.ts';
import { Stage } from './render/stage.ts';
import { Sim } from './sim/sim.ts';
import { Sound } from './ui/audio.ts';

document.documentElement.classList.add('booting');
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T, go = $<HTMLButtonElement>('go'), bar = $('load'), label = go.querySelector('span')!, quip = $('quip');
const progress = (v: number) => (bar.style.transform = `scaleX(${v})`);
const paint = () => new Promise<void>((r) => setTimeout(r, 0));

async function boot() {
  const s = loadSettings(), canvas = $<HTMLCanvasElement>('view'), params = new URLSearchParams(location.search);
  let stage: Stage; const fonts = Promise.all(['500', '600', '700'].map((w) => document.fonts.load(`${w} 40px "Barlow Condensed"`))).catch(() => {});
  await Promise.race([fonts, new Promise((r) => setTimeout(r, 1500))]);
  try { stage = new Stage(canvas); } catch { label.textContent = 'This browser has no 3D support'; return; }
  let done = 0; const tick = () => progress(++done / (ROSTER.length + 5));
  await Promise.all([RAPIER.init().then(tick), ...ROSTER.map((p) => stage.lib.load(p).then(tick)), loadDog(stage.lib).then(tick), loadSkins(stage.lib).then((k) => stage.dress(k)).then(tick)]);
  stage.setQuality(s.quality); await paint();
  // Compile the solver's hot paths now rather than during the first punch.
  const w = new Sim(9); const [a, b] = [w.spawn(ROSTER[0]!)!, w.spawn(ROSTER[1]!)!]; w.startFight(a, b); for (let i = 0; i < 90; i++) w.step(); w.detach(a, 'elbowL'); for (let i = 0; i < 10; i++) w.step();
  // Same idea for the graphics card: one of everything, drawn once, behind the title.
  w.npcCap = 6; for (const p of ROSTER.slice(2)) w.spawn(p); for (const k of ['crate', 'can', 'knife'] as const) w.addProp(k, { x: 0, y: 1, z: 0 }); w.unleash(); w.step(); const frame2 = () => new Promise<void>((r) => { const t = setTimeout(r, 120); requestAnimationFrame(() => { clearTimeout(t); setTimeout(r, 0); }); });
  stage.resize(innerWidth, innerHeight); await stage.warm(w, new Director(w, {}, { nickname: '', intensity: 'off' }), frame2); w.dispose(); tick(); await paint();
  const sound = new Sound(); sound.on = s.sound; const game = new Game(canvas, $('hud'), $('tags'), stage, sound, s);
  const fit = () => { stage.resize(innerWidth, innerHeight); }; fit(); addEventListener('resize', fit); visualViewport?.addEventListener('resize', fit); addEventListener('orientationchange', () => { game.input.cancelAll(); setTimeout(fit, 250); });
  game.frame(16); await game.hud.warm(frame2); tick();
  let last = performance.now(), lost = false; const loop = (t: number) => { requestAnimationFrame(loop); if (document.hidden || lost) { last = t; return; } const ms = Math.max(0.1, t - last); last = t; stage.sampleFrame(ms); game.frame(ms); }; requestAnimationFrame(loop);
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; game.input.cancelAll(); }); canvas.addEventListener('webglcontextrestored', () => { lost = false; });
  document.addEventListener('visibilitychange', () => { last = performance.now(); if (document.hidden) { sound.hush(); sound.suspend(); } else sound.unlock(); });
  addEventListener('pointerup', () => { if (game.running) sound.unlock(); }, { capture: true });
  const pwa = registerPwa(game, (t) => { $('offline').textContent = t; }); go.disabled = false; label.textContent = 'Clock in';
  // Someone is always already fighting when you turn up.
  const loose = $('loose'), calm = matchMedia('(prefers-reduced-motion:reduce)').matches; let said = -1; if (!calm) game.attract((hard) => loose.animate([{ transform: 'rotate(21deg)' }, { transform: `rotate(${21 + hard}deg)` }, { transform: `rotate(${21 - hard * 0.6}deg)` }, { transform: `rotate(${21 + hard * 0.3}deg)` }, { transform: 'rotate(21deg)' }], { duration: 900, easing: 'ease-in-out' }), (c, name, accent) => { const k = c?.key ?? 0; if (k === said) return; said = k; quip.classList.toggle('on', !!c); if (c) { const b = document.createElement('b'); b.textContent = name; b.style.color = accent; quip.replaceChildren(b, c.text); } });
  const still = $<HTMLButtonElement>('still'); still.hidden = calm; still.addEventListener('click', () => { game.hold = !game.hold; still.textContent = game.hold ? 'Resume' : 'Pause'; still.setAttribute('aria-label', game.hold ? 'Resume the background fight' : 'Pause the background fight'); });
  document.documentElement.classList.replace('booting', 'ready');
  const open = () => { sound.unlock(); $('start').hidden = true; $('hud').hidden = false; game.begin(); pwa.started(); }; go.addEventListener('click', open, { once: true });
  if (import.meta.env.DEV || params.has('debug')) (window as unknown as Record<string, unknown>).__dume = { game, stage, ROSTER, voices: VOICES };
}
boot().catch((e) => { console.error(e); go.disabled = false; document.documentElement.classList.remove('booting'); label.textContent = 'Loading failed. Try again'; go.onclick = () => location.reload(); });
