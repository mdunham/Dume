// The match loop and everything the operator can do. The HUD, keyboard and pointer all go through here.
import { BANKS } from '../content/banks.ts';
import { ROSTER, profileById } from '../content/profiles.ts';
import type { FighterProfile } from '../content/schema.ts';
import { Director } from '../dialogue/director.ts';
import type { Stage } from '../render/stage.ts';
import { OPERATOR, type SimEvent, WORLD } from '../sim/events.ts';
import type { Npc } from '../sim/npc.ts';
import { DT, Sim } from '../sim/sim.ts';
import type { Sound } from '../ui/audio.ts';
import { Hud } from '../ui/hud.ts';
import { type Hit, Input, type Tool } from '../ui/input.ts';
import { saveSettings, type Settings } from './settings.ts';

const HINTS = ['Press Fight', 'Now drag one of them away', 'Do it again. They keep count', 'Drop a crate on someone who can see it coming'];
export class Game {
  sim: Sim; dir: Director; input: Input; hud: Hud; stage: Stage; sound: Sound; s: Settings;
  paused = false; slow = false; running = false; picked: string[] = []; private acc = 0; private hint = -1; private hintT = 0; private cam = 0; onReset: (() => void) | null = null;
  perf = { step: [] as number[], frame: [] as number[], cpu: [] as number[], ticks: 0, dropped: 0 };

  constructor(canvas: HTMLElement, hudEl: HTMLElement, tags: HTMLElement, stage: Stage, sound: Sound, s: Settings) {
    this.stage = stage; this.sound = sound; this.s = s; this.sim = new Sim(this.seed()); this.dir = new Director(this.sim, BANKS, { nickname: s.nickname, intensity: s.roast });
    const hear = this.sim.onEvent!; this.sim.onEvent = (e) => { hear(e); this.heard(e); };
    this.dir.onCaption = (c) => { const v = profileById(c.profileId).voice; this.sound.speak(c, v.pitch, v.rate); };
    this.input = new Input(canvas, stage, this.sim, { tap: this.tap, grabbed: (n) => { if (n) { this.pick(n.id); this.next(1); } }, released: () => {} });
    this.hud = new Hud(hudEl, tags, { spawn: this.spawn, fight: this.fight, drop: this.drop, tool: this.setTool, pause: this.togglePause, slow: this.toggleSlow, step: this.stepOnce, reset: () => this.reset(), sound: this.toggleSound, fullscreen: this.fullscreen, ko: () => this.act((n) => this.sim.knockOut(n)), kill: () => this.act((n) => this.sim.kill(n)), remove: () => this.act((n) => { this.input.cancelAll(); this.sim.remove(n); this.picked = this.picked.filter((x) => x !== n.id); }), setting: this.setting, any: () => { this.sound.unlock(); this.sound.click(); } }, s);
    stage.gore.level = s.gore; stage.debug = s.debug; this.lineup(['mara', 'vic']); this.keys();
  }
  private seed() { return 1 + Math.floor(Math.random() * 1e6); }
  private lineup(ids: string[]) { ids.forEach((id) => this.sim.spawn(profileById(id))); this.sim.addProp('crate', { x: 0.1, y: 0.28, z: -1.3 }); this.sim.addProp('can', { x: 2.4, y: 0.15, z: 1.6 }); }
  private act(f: (n: Npc) => void) { const n = this.sim.npc(this.picked[0] ?? null); if (n) f(n); }

  private heard(e: SimEvent) { this.sound.event(e); if (e.type === 'KO' || e.type === 'DEATH') { if (this.dir.current === null) this.sound.hush(); } if (e.type === 'PROP_HIT' && e.instigator === OPERATOR) this.next(3); if (e.type === 'GRAB_REPEATED') this.next(2); }
  /** First-run hints move on when the player has done the thing. */
  private next(done: number) { if (this.hint < 0 || done < this.hint) return; this.hint = done + 1; this.hintT = 0; if (this.hint >= HINTS.length) { this.hint = -1; this.s.seenHints = true; saveSettings(this.s); } }

  begin() { this.running = true; this.input.enabled = true; if (!this.s.seenHints) this.hint = 0; }
  spawn = (p: FighterProfile) => { const n = this.sim.spawn(p); if (n) this.pick(n.id); };
  /** What the big button will do right now. It always does something. */
  plan(): { label: string; sub: string; stop: boolean; run: () => void } {
    const [a0, b0] = this.picked.map((id) => this.sim.npc(id)), up = this.sim.npcs.filter((n) => n.conscious), names = (x: Npc, y: Npc) => `${x.name} v ${y.name}`;
    const pair = a0?.conscious && b0?.conscious ? ([b0, a0] as [Npc, Npc]) : this.sim.defaultPair(this.picked[0]);
    if (pair && !(pair[0].rival === pair[1].id && pair[1].rival === pair[0].id)) return { label: 'Fight', sub: names(...pair), stop: false, run: () => this.sim.startFight(pair[0], pair[1]) };
    const f = this.sim.activeFights; if (f.length) { const one = f.find((x) => x.a === a0?.id || x.b === a0?.id) ?? f[f.length - 1]!; return { label: 'Break it up', sub: names(this.sim.npc(one.a)!, this.sim.npc(one.b)!), stop: true, run: () => this.sim.breakUp(one.a) }; }
    const need = up[0], fresh = ROSTER.find((p) => !this.sim.npcs.some((n) => n.profile.id === p.id)) ?? ROSTER[this.sim.npcs.length % ROSTER.length]!;
    return { label: 'Fight', sub: need ? `${need.name} v someone new` : 'Send in two more', stop: false, run: () => {
      while (this.sim.npcs.filter((n) => n.conscious).length < 2) { if (this.sim.liveCount >= this.sim.npcCap) { const out = this.sim.npcs.find((n) => n.state === 'ko'); if (!out) return; this.sim.remove(out); } const p = this.sim.npcs.some((n) => n.profile === fresh && n.conscious) ? ROSTER[(ROSTER.indexOf(fresh) + 1) % ROSTER.length]! : fresh; if (!this.sim.spawn(p)) return; }
      const d = this.sim.defaultPair(); if (d) this.sim.startFight(d[0], d[1]);
    } };
  }
  fight = () => { this.plan().run(); this.paused = false; this.next(0); };
  drop = (k: 'crate' | 'can') => { const n = this.sim.npc(this.picked[0] ?? null) ?? this.sim.npcs.filter((x) => x.conscious).at(-1), o = n ? n.rag.pos('chest') : { x: 0, y: 1, z: 0.6 }; const j = () => (Math.random() - 0.5) * 0.24; this.sim.dropProp(k, { x: o.x + j(), y: o.y, z: o.z + j() }); };
  setTool = (t: Tool) => { this.input.tool = t; this.input.cancelAll(); };
  togglePause = () => { this.paused = !this.paused; if (this.paused) this.sound.hush(); };
  toggleSlow = () => { this.slow = !this.slow; this.sound.rate = this.slow ? 0.6 : 1; };
  stepOnce = () => { this.paused = true; this.tick(); };
  toggleSound = () => { this.s.sound = !this.s.sound; this.sound.set(this.s.sound); if (!this.s.sound) this.sound.hush(); saveSettings(this.s); };
  reset(ids = this.sim.npcs.slice(-4).map((n) => n.profile.id), seed = this.seed()) {
    this.input.cancelAll(); this.sound.hush(); this.stage.clear(); this.hud.reset(); this.sim.reset(seed); this.dir.reset(); this.picked = []; this.acc = 0; this.paused = false; this.lineup(ids.length ? ids : ['mara', 'vic']); this.onReset?.();
  }
  fullscreen = () => {
    const d = document as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void }, r = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    if (d.fullscreenElement || d.webkitFullscreenElement) { void (d.exitFullscreen?.() ?? d.webkitExitFullscreen?.()); return; }
    if (r.requestFullscreen) r.requestFullscreen({ navigationUI: 'hide' }).then(() => (screen.orientation as { lock?: (o: string) => Promise<void> }).lock?.('landscape').catch(() => {})).catch(() => this.noFull()); else if (r.webkitRequestFullscreen) r.webkitRequestFullscreen(); else this.noFull();
  };
  private noFull() { this.hud.toast('This browser can’t go full screen. Use Share, then Add to Home Screen, and open Dume from there.', 'OK'); }
  setting = (p: Partial<Settings>) => {
    Object.assign(this.s, p); saveSettings(this.s); this.stage.gore.level = this.s.gore; this.stage.debug = this.s.debug; this.dir.opts = { nickname: this.s.nickname, intensity: this.s.roast }; if (p.quality) this.stage.setQuality(p.quality); if (p.gore === 0) this.stage.gore.clear();
  };
  /** First tap picks a fighter, a tap on a second one pairs them up, a tap on nothing lets go. */
  pick(id: string) { this.picked = this.picked[0] === id ? this.picked : [id]; }
  private tap = (h: Hit | null, tool: Tool) => {
    this.sound.unlock();
    if (tool === 'saw' && h?.npc && h.part) { const s = this.sim.seamFor(h.npc, h.part, h.at); if (s) { this.sim.detach(h.npc, s); this.stage.seamHint = null; return; } }
    if (!h?.npc) { this.picked = []; return; }
    const id = h.npc.id; if (this.picked.includes(id)) this.picked = this.picked.length === 2 ? this.picked.filter((x) => x !== id) : []; else this.picked = this.picked.length === 1 ? [id, this.picked[0]!] : [id];
  };
  private keys() {
    addEventListener('keydown', (e) => {
      if (!this.running || this.hud.modal || e.ctrlKey || e.metaKey || e.altKey || e.repeat || (e.target as HTMLElement)?.matches?.('input,select')) return; const onBtn = (e.target as HTMLElement)?.matches?.('button'); const k = e.key.toLowerCase();
      if (k === ' ' && onBtn) return; const m: Record<string, () => void> = { ' ': this.togglePause, f: this.fight, s: this.toggleSlow, '.': this.stepOnce, r: () => this.reset(), g: () => this.setTool('grab'), l: () => this.setTool('look'), x: () => this.setTool('saw'), c: () => this.drop('crate'), v: () => this.drop('can'), m: this.toggleSound, escape: () => (this.picked = []), 1: () => this.spawn(ROSTER[0]!), 2: () => this.spawn(ROSTER[1]!), 3: () => this.spawn(ROSTER[2]!) };
      const f = m[k]; if (f) { e.preventDefault(); this.sound.unlock(); f(); }
    });
  }

  private tick() { const t = performance.now(); this.sim.step(); this.dir.update(DT); const p = this.perf.step; p.push(performance.now() - t); if (p.length > 4000) p.splice(0, 2000); this.perf.ticks++; }
  /** One display frame. ms is real time since the last one. */
  frame(ms: number) {
    const c0 = performance.now(), dt = Math.min(0.1, ms / 1000); this.input.tick();
    const rate = this.paused ? 0 : this.slow ? 0.2 : 1; this.acc += dt * rate; this.perf.dropped += Math.floor((Math.max(0, ms / 1000 - dt) * rate) / DT);
    // At most four ticks a frame: a phone that can't keep up slows down a little instead of spiralling.
    let n = 0; while (this.acc >= DT && n < 4) { this.acc -= DT; this.tick(); n++; } if (this.acc >= DT) { this.perf.dropped += Math.floor(this.acc / DT); this.acc %= DT; }
    if (this.paused) this.acc = 0; this.picked = this.picked.filter((id) => this.sim.npc(id));
    this.stage.selected = this.picked[0] ?? null; this.stage.effects(this.sim); this.stage.frame(this.sim, this.dir, this.paused ? 1 : this.acc / DT, dt, dt * rate);
    if (this.running) this.draw(dt); const f = this.perf; f.frame.push(ms); f.cpu.push(performance.now() - c0); if (f.frame.length > 4000) { f.frame.splice(0, 2000); f.cpu.splice(0, 2000); }
  }
  private draw(dt: number) {
    const { sim, hud, dir } = this, p = this.plan(); hud.state({ tool: this.input.tool, paused: this.paused, slow: this.slow, sound: this.s.sound, live: sim.liveCount, cap: sim.npcCap, fight: { label: p.label, sub: p.sub, stop: p.stop }, captions: this.s.captions });
    const who = (id: string | null) => (id === OPERATOR ? 'you' : id === WORLD || !id ? '' : (sim.npc(id)?.name ?? '')), c = dir.current; hud.caption(c, c ? profileById(c.profileId).look.accent : '', c && c.targetKind !== 'self' && c.targetKind !== 'room' ? who(c.target) : '');
    const ids = new Set<string>(), put: { x: number; y: number }[] = []; for (const n of sim.npcs) { ids.add(n.id); const h = this.stage.views.get(n.id)?.partGroup('head').position; const s = h && this.stage.project({ x: h.x, y: h.y + 0.23, z: h.z }); if (s) { while (put.some((o) => Math.abs(o.x - s.x) < 50 && Math.abs(o.y - s.y) < 25)) s.y -= 5; put.push(s); } hud.tag(n.id, n.name, s ?? null, dir.peak(n.id).value, !n.conscious, this.picked.includes(n.id)); } hud.pruneTags(ids);
    const sel = sim.npc(this.picked[0] ?? null) ?? null, pk = sel ? dir.peak(sel.id) : { at: null, value: 0 }; hud.card(sel, pk.value, who(pk.at), sel?.rival ? who(sel.rival) : '');
    this.hintT += dt; hud.hint(this.hint >= 0 && this.hintT > (this.hint === 0 ? 0.6 : 2.5) && this.hintT < 30 ? HINTS[this.hint]! : null);
    if (this.s.debug && (this.cam = (this.cam + 1) % 12) === 0) { const st = this.stage.stats(), f = this.perf, q = (a: number[], x: number) => { const z = a.slice(-240).sort((m, n) => m - n); return (z[Math.floor(z.length * x)] ?? 0).toFixed(1); }; const k = sim.counts(); hud.debug(`frame ${q(f.frame, 0.5)} p95 ${q(f.frame, 0.95)} ms   step ${q(f.step, 0.5)} p95 ${q(f.step, 0.95)} ms\ndraws ${st.calls}  tris ${(st.tris / 1000).toFixed(0)}k  scale ${st.scale} @${st.pixelRatio.toFixed(2)} ${st.tier}\nbodies ${k.bodies} colliders ${k.colliders} joints ${k.joints} dropped ${f.dropped}\n${sim.npcs.map((n) => `${n.name.padEnd(8)} ${n.state.padEnd(9)} ${this.stage.views.get(n.id)?.lod} sta ${n.stamina.toFixed(0)} drift ${(n.rag.drift() * 1000).toFixed(1)}mm cut ${[...'LR'].length && 8 - [...n.rag.joints.keys()].filter((j) => /[LR]$/.test(j)).length}`).join('\n')}`); } else if (!this.s.debug) hud.debug(null);
  }
}
