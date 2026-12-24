// The match loop and everything the operator can do. The HUD, keyboard and pointer all go through here.
import * as THREE from 'three';
import { BANKS } from '../content/banks.ts';
import { ROSTER, profileById } from '../content/profiles.ts';
import voices from '../content/voices.json' with { type: 'json' };
import type { FighterProfile } from '../content/schema.ts';
import { type Caption, Director, type VoiceTable } from '../dialogue/director.ts';
import type { Stage } from '../render/stage.ts';
import { OPERATOR, type SimEvent, WORLD } from '../sim/events.ts';
import type { Npc, Press } from '../sim/npc.ts';
import type { SeamId } from '../sim/rig.ts';
import { DT, type PropKind, Sim } from '../sim/sim.ts';
import type { Sound } from '../ui/audio.ts';
import { Hud } from '../ui/hud.ts';
import { type Hit, Input, type Tool } from '../ui/input.ts';
import { saveSettings, type Settings } from './settings.ts';

export const VOICES = voices as unknown as VoiceTable, voiceUrl = (id: string) => `${import.meta.env.BASE_URL}assets/audio/voice-${id}.mp3`;
const MOVE_KEYS = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);
const HINTS = ['Press Fight', 'Now drag one of them away', 'Do it again. They keep count', 'Drop a crate on someone who can see it coming'];
/** Saw travel, in screen pixels, for one stroke and for a whole joint. */
const SAW_STROKE = 85, SAW_CUT = 520;
export class Game {
  sim: Sim; dir: Director; input: Input; hud: Hud; stage: Stage; sound: Sound; s: Settings;
  paused = false; slow = false; running = false; picked: string[] = []; private acc = 0; private hint = -1; private hintT = 0; private cam = 0; private sawTip = 0; onReset: (() => void) | null = null;
  /** Movement keys held right now, and where the thumb stick is. */
  private held = new Set<string>(); private stick = { x: 0, y: 0 }; private dogTip = 0; private driveTip = 0;
  perf = { step: [] as number[], frame: [] as number[], cpu: [] as number[], ticks: 0, dropped: 0 };

  constructor(canvas: HTMLElement, hudEl: HTMLElement, tags: HTMLElement, stage: Stage, sound: Sound, s: Settings) {
    this.stage = stage; this.sound = sound; this.s = s; this.sim = new Sim(this.seed()); this.dir = new Director(this.sim, BANKS, { nickname: s.nickname, intensity: s.roast }, VOICES);
    const hear = this.sim.onEvent!; this.sim.onEvent = (e) => { hear(e); this.heard(e); };
    this.dir.onCaption = (c) => { const v = profileById(c.profileId).voice; const at = this.sim.npc(c.speaker)?.rag.pos('head'); this.sound.voice(c, VOICES[c.profileId]?.[c.clip], at ? this.pan(at) : 0, v.pitch, v.rate); };
    this.input = new Input(canvas, stage, this.sim, { punch: (b) => this.press(b === 2 ? 'heavy' : 'punch'), tap: this.tap, grabbed: (n) => { if (n) { this.pick(n.id); this.next(1); } }, released: () => {}, sawed: this.sawed });
    stage.onWet = (k, at, power) => { const pan = this.pan(at), v = Math.min(1, power); if (k === 'drop') sound.play('drip', { vol: 0.2 + v * 0.35, pan, gap: 0.075, rate: 0.72 + Math.random() * 0.3 }); else if (k === 'pulse') sound.play('gush', { vol: 0.18 + v * 0.4, pan, gap: 0.12 }); else if (k === 'splat') sound.play('squelch', { vol: 0.25 + v * 0.65, pan, gap: 0.05 }); else if (k === 'bark') sound.dog(Math.random() < 0.35 ? 'snarl' : Math.random() < 0.25 ? 'growl' : 'bark', v, pan); else if (k === 'steel') sound.sizzle(v, pan); else if (k === 'yelp') sound.dog('yelp', v, pan); else if (k === 'chew') { sound.dog('snarl', 0.9, pan); sound.play('squeeze', { vol: 0.7, pan, gap: 0.1 }); sound.play('tear', { vol: 0.45, pan, gap: 0.5, delay: 0.08 }); } else if (k === 'stab') { sound.play('squelch', { vol: 1, pan, rate: 1.25 }); sound.play('tear', { vol: 0.5, pan, rate: 1.3 }); sound.play('gush', { vol: 0.7, pan, delay: 0.16 }); } else sound.play('squeeze', { vol: 0.25 + v * 0.5, pan, gap: 0.17, wide: v > 0.7 }); };
    this.hud = new Hud(hudEl, tags, { spawn: this.spawn, fight: this.fight, drop: this.drop, dog: this.dog, drive: () => this.drive(), next: this.nextFighter, release: () => this.drive(null), press: this.press, stick: (x, y) => { this.stick.x = x; this.stick.y = y; }, tool: this.setTool, pause: this.togglePause, slow: this.toggleSlow, step: this.stepOnce, reset: () => this.reset(), sound: this.toggleSound, fullscreen: this.fullscreen, ko: () => this.act((n) => this.sim.knockOut(n)), kill: () => this.act((n) => this.sim.kill(n)), remove: () => this.act((n) => { this.input.cancelAll(); this.sim.remove(n); this.picked = this.picked.filter((x) => x !== n.id); }), setting: this.setting, any: () => { this.sound.unlock(); this.sound.click(); } }, s);
    stage.gore.level = sound.gore = s.gore; sound.music = s.music; stage.debug = s.debug; stage.shot.steady = s.camera === 'steady'; this.lineup(['mara', 'vic']); this.keys();
  }
  private seed() { return 1 + Math.floor(Math.random() * 1e6); }
  private lineup(ids: string[]) { ids.forEach((id) => this.sim.spawn(profileById(id))); this.sim.addProp('crate', { x: 0.1, y: 0.28, z: -1.3 }); this.sim.addProp('can', { x: 2.4, y: 0.15, z: 1.6 }); }
  /** Take the controls of the picked fighter, or let go with null. */
  drive = (id: string | null = this.picked[0] ?? null) => {
    const n = this.sim.takeOver(id); this.input.cancelAll(); this.input.driving = !!n; this.stick.x = this.stick.y = 0; this.held.clear(); this.hud.driving(n ? n.name : null); if (n) { this.picked = [n.id]; this.paused = false; this.driveTip = this.driveTip < 0 ? this.driveTip : 9; this.stage.pitch = Math.min(this.stage.pitch, 0.42); this.next(HINTS.length - 1); }
  };
  nextFighter = () => { const up = this.sim.npcs.filter((n) => n.conscious), i = up.findIndex((n) => n.pilot); if (up.length) this.drive(up[(i + 1) % up.length]!.id); };
  press = (p: Press) => { this.sound.unlock(); this.sim.press(p); };
  /** Screen directions to floor directions, by where the camera is. */
  private steer() {
    const p = this.sim.piloted?.pilot; if (!p) { if (this.input.driving) this.drive(null); return; } const h = (a: string, b: string) => (this.held.has(a) || this.held.has(b) ? 1 : 0); let x = this.stick.x + h('d', 'arrowright') - h('a', 'arrowleft'), y = this.stick.y + h('w', 'arrowup') - h('s', 'arrowdown'); const L = Math.hypot(x, y); if (L > 1) { x /= L; y /= L; }
    const c = Math.cos(this.stage.yaw), s = Math.sin(this.stage.yaw); p.x = x * c - y * s; p.z = -x * s - y * c;
  }
  /** Out it comes. Press again to call it off. If you're driving someone, it's their dog. */
  dog = () => { if (this.sim.dog && !this.sim.dog.off) { this.sim.dog.callOff(); return; } const me = this.sim.piloted, t = this.picked.find((id) => id !== me?.id) ?? null; this.sim.unleash(me?.id ?? OPERATOR, t); this.paused = false; if (this.dogTip === 0) this.dogTip = 7; };
  private act(f: (n: Npc) => void) { const n = this.sim.npc(this.picked[0] ?? null); if (n) f(n); }

  private pan(p: { x: number; y: number; z: number }) { const s = this.stage.project(p); return s ? Math.max(-1, Math.min(1, (s.x / this.stage.w) * 2 - 1)) * 0.8 : 0; }
  private cuts = new Map<string, { px: number; strokes: number }>();
  /** A slow cut keeps its progress, so a half-sawn joint stays half sawn. */
  private sawed = (n: Npc, seam: SeamId, px: number): boolean => {
    const k = `${n.id} ${seam}`, c = this.cuts.get(k) ?? { px: 0, strokes: 0 }, j = n.rag.joints.get(seam)!; this.cuts.set(k, c); c.px += Math.min(60, px);
    if (c.px >= c.strokes * SAW_STROKE) { c.strokes++; const at = n.rag.point(j.spec.parent, j.a1), pan = this.pan(at), deep = c.px / SAW_CUT; this.stage.sawStroke(n, seam, at, deep); this.sound.play('saw', { vol: 0.75, pan, rate: 1.25 - deep * 0.3 }); this.sound.play(c.strokes % 2 ? 'squelch' : 'squeeze', { vol: 0.35 + deep * 0.4, pan: -pan * 0.5, delay: 0.05 }); if (deep > 0.35) this.sound.play('crunch', { vol: 0.25 + deep * 0.4, pan, delay: 0.1, rate: 0.8 }); }
    if (c.px < SAW_CUT) return false; this.cuts.delete(k); this.sim.detach(n, seam); return true;
  };
  private heard(e: SimEvent) { if (this.show && (e.type === 'KNOCKDOWN' || e.type === 'KO' || (e.type === 'HIT' && (e.data.strength ?? 0) > 9))) this.show.jolt(e.type === 'HIT' ? 3 : 8); if (e.type === 'COMBO' && !this.show) this.hud.combo(e.data.name || 'Combo', e.data.count ?? 3); const at = e.data.pos ?? this.sim.npc(e.victim)?.rag.pos('chest'); const side = at ? this.pan(at) : 0; this.film(e); this.sound.event(e, side); this.howl(e, side); if (e.type === 'KO' || e.type === 'DEATH') { if (this.dir.current === null) this.sound.hush(); } if (e.type === 'PROP_HIT' && e.instigator === OPERATOR) this.next(3); if (e.type === 'GRAB_REPEATED') this.next(2); }
  /** Tell the camera which way a blow went, and keep it off the big moments while the player's hands are full. */
  private film(e: SimEvent) { const a = this.sim.npc(e.instigator)?.rag.pos('pelvis'), b = this.sim.npc(e.victim)?.rag.pos('pelvis'); this.stage.shot.hear(e, a && b && a !== b ? new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize() : null, !!this.sim.grab || !!this.sim.piloted || this.input.active > 0 || this.paused); }
  /** Losing a limb, dying awake, getting stabbed, bitten or thrown off something is worth a scream. */
  private howl(e: SimEvent, pan: number) {
    const vol = ({ LIMB_LOST: 0.95, DEATH: 0.85, STABBED: 0.75, DOG_BITE: 0.7, LEDGE_FALL: 0.6, STEEL_SPLASH: 0.95 } as Record<string, number>)[e.type], n = vol && this.sim.npc(e.victim); if (!n || n.state === 'ko' || (e.type !== 'DEATH' && !n.conscious)) return;
    const v = n.profile.voice; this.sound.scream(n.id, v.scream, vol, pan, v.scream === 'high' ? 1 : 0.7 + v.pitch * 0.32);
  }
  /** Whoever is on the floor first, then everyone else, one file at a time so play stays smooth. */
  private async cast() { for (const id of new Set([...this.sim.npcs.map((n) => n.profile.id), ...ROSTER.map((p) => p.id)])) if (VOICES[id]) await this.sound.cast(id, voiceUrl(id)); }
  /** First-run hints move on when the player has done the thing. */
  private next(done: number) { if (this.hint < 0 || done < this.hint) return; this.hint = done + 1; this.hintT = 0; if (this.hint >= HINTS.length) { this.hint = -1; this.s.seenHints = true; saveSettings(this.s); } }

  // ---- the title screen: strangers brawling, silently, until someone clocks in ----
  /** Nothing moves on the title for people who asked for less motion, or pressed pause. */
  hold = false; private get still() { return !this.running && (this.hold || !this.show); }
  private show: { t: number; idle: number; n: number; jolt: (hard: number) => void; quip: (c: Caption | null, name: string, accent: string) => void } | null = null;
  attract(jolt: (hard: number) => void, quip: (c: Caption | null, name: string, accent: string) => void) { this.show = { t: 0, idle: 0, n: 0, jolt, quip }; this.stage.aside = this.stage.asideTo = 1; this.bout(); }
  private bout() { const CARD = [['boone', 'vic'], ['mara', 'dusty'], ['roz', 'len'], ['vic', 'mara'], ['dusty', 'boone'], ['len', 'roz']], x = this.show!; this.reset(CARD[(x.n++ + Math.floor(Math.random() * (x.n === 1 ? 6 : 1))) % 6]!); x.t = x.idle = 0; this.stage.dist = 4.5; const [a, b] = this.sim.npcs; if (a && b) this.sim.startFight(a, b); }
  private host(dt: number) { const x = this.show!; if (this.hold) return; x.t += dt; x.idle = this.sim.activeFights.length ? 0 : x.idle + dt; if (x.idle > 5 || x.t > 50) this.bout(); const c = this.dir.current, p = c && profileById(c.profileId); x.quip(c, c?.name ?? '', p?.look.accent ?? ''); }

  begin() { if (this.show) { this.show = null; this.stage.home(); this.reset(['mara', 'vic']); } this.running = true; this.input.enabled = true; void this.cast(); if (!this.s.seenHints) this.hint = 0; }
  spawn = (p: FighterProfile) => { const n = this.sim.spawn(p); if (VOICES[p.id]) void this.sound.cast(p.id, voiceUrl(p.id)); if (n) this.pick(n.id); };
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
  drop = (k: PropKind) => { const n = this.sim.npc(this.picked[0] ?? null) ?? this.sim.npcs.filter((x) => x.conscious).at(-1), o = n ? n.rag.pos('chest') : { x: 0, y: 1, z: 0.6 }; const j = () => (Math.random() - 0.5) * 0.24; this.sim.dropProp(k, { x: o.x + j(), y: o.y, z: o.z + j() }); };
  setTool = (t: Tool) => { if (t === 'saw' && this.input.tool !== 'saw') this.sawTip = 6; this.input.tool = t; this.input.cancelAll(); };
  togglePause = () => { this.paused = !this.paused; if (this.paused) this.sound.hush(); };
  toggleSlow = () => { this.slow = !this.slow; this.sound.rate = this.slow ? 0.6 : 1; };
  stepOnce = () => { this.paused = true; this.tick(); };
  toggleSound = () => { this.s.sound = !this.s.sound; this.sound.set(this.s.sound); if (!this.s.sound) this.sound.hush(); saveSettings(this.s); };
  reset(ids = this.sim.npcs.slice(-4).map((n) => n.profile.id), seed = this.seed()) {
    const drove = this.sim.piloted?.profile.id; this.drive(null); this.input.cancelAll(); this.sound.hush(); this.stage.clear(); this.hud.reset(); this.sim.reset(seed); this.dir.reset(); this.picked = []; this.cuts.clear(); this.acc = 0; this.paused = false; this.lineup(ids.length ? ids : ['mara', 'vic']); if (drove) this.drive(this.sim.npcs.find((n) => n.profile.id === drove)?.id ?? null); this.onReset?.();
  }
  fullscreen = () => {
    const d = document as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void }, r = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    if (d.fullscreenElement || d.webkitFullscreenElement) { void (d.exitFullscreen?.() ?? d.webkitExitFullscreen?.()); return; }
    if (r.requestFullscreen) r.requestFullscreen({ navigationUI: 'hide' }).then(() => (screen.orientation as { lock?: (o: string) => Promise<void> }).lock?.('landscape').catch(() => {})).catch(() => this.noFull()); else if (r.webkitRequestFullscreen) r.webkitRequestFullscreen(); else this.noFull();
  };
  private noFull() { this.hud.toast('This browser can’t go full screen. Use Share, then Add to Home Screen, and open Dume from there.', 'OK'); }
  setting = (p: Partial<Settings>) => {
    Object.assign(this.s, p); saveSettings(this.s); this.stage.gore.level = this.sound.gore = this.s.gore; this.stage.debug = this.s.debug; this.stage.shot.steady = this.s.camera === 'steady'; this.dir.opts = { nickname: this.s.nickname, intensity: this.s.roast }; if (p.music !== undefined) { this.sound.unlock(); this.sound.volume(p.music); } if (p.quality) this.stage.setQuality(p.quality); if (p.gore === 0) this.stage.gore.clear();
  };
  /** First tap picks a fighter, a tap on a second one pairs them up, a tap on nothing lets go. */
  pick(id: string) { this.picked = this.picked[0] === id ? this.picked : [id]; }
  private tap = (h: Hit | null, tool: Tool) => {
    this.sound.unlock();
    if (tool === 'saw' && h?.npc && h.part) { const s = this.sim.seamFor(h.npc, h.part, h.at); if (s) { this.sound.play('saw', { vol: 0.6, rate: 1.5, pan: this.pan(h.at) }); this.sim.detach(h.npc, s); this.stage.seamHint = null; return; } }
    if (!h?.npc) { this.picked = []; return; }
    const id = h.npc.id; if (this.sim.dog) this.sim.dog.sic(id); if (this.picked.includes(id)) this.picked = this.picked.length === 2 ? this.picked.filter((x) => x !== id) : []; else this.picked = this.picked.length === 1 ? [id, this.picked[0]!] : [id];
  };
  private keys() {
    addEventListener('keydown', (e) => {
      if (!this.running || this.hud.modal || e.ctrlKey || e.metaKey || e.altKey || e.repeat || (e.target as HTMLElement)?.matches?.('input,select')) return;
      if (this.input.driving) { const k = e.key.toLowerCase(), hit: Record<string, () => void> = { j: () => this.press('punch'), k: () => this.press('heavy'), q: () => this.press('kick'), e: () => this.press('grab'), tab: this.nextFighter, escape: () => this.drive(null), t: () => this.drive(null) }; if (MOVE_KEYS.has(k)) { this.held.add(k); e.preventDefault(); return; } if (hit[k]) { e.preventDefault(); hit[k]!(); return; } }
      const onBtn = (e.target as HTMLElement)?.matches?.('button'); const k = e.key.toLowerCase();
      if (k === ' ' && onBtn) return; const m: Record<string, () => void> = { ' ': this.togglePause, f: this.fight, s: this.toggleSlow, '.': this.stepOnce, r: () => this.reset(), g: () => this.setTool('grab'), l: () => this.setTool('look'), x: () => this.setTool('saw'), c: () => this.drop('crate'), v: () => this.drop('can'), n: () => this.drop('knife'), b: this.dog, t: () => this.drive(this.picked[0] ?? this.sim.npcs.find((n) => n.conscious)?.id ?? null), m: this.toggleSound, escape: () => (this.picked = []), ...Object.fromEntries(ROSTER.map((p, i) => [String(i + 1), () => this.spawn(p)])) };
      const f = m[k]; if (f) { e.preventDefault(); this.sound.unlock(); f(); }
    });
    addEventListener('keyup', (e) => this.held.delete(e.key.toLowerCase())); addEventListener('blur', () => { this.held.clear(); this.stick.x = this.stick.y = 0; });
  }

  private tick() { if (this.perf.ticks % 30 === 0) this.sim.operatorAt = this.stage.stand; const t = performance.now(); this.sim.step(); this.dir.update(DT); const p = this.perf.step; p.push(performance.now() - t); if (p.length > 4000) p.splice(0, 2000); this.perf.ticks++; }
  /** One display frame. ms is real time since the last one. */
  frame(ms: number) {
    const c0 = performance.now(), dt = Math.min(0.1, ms / 1000); this.input.tick(); this.steer();
    const rate = this.paused || this.still ? 0 : (this.slow ? 0.2 : 1) * this.stage.shot.rate(dt); this.acc += dt * rate; this.perf.dropped += Math.floor((Math.max(0, ms / 1000 - dt) * rate) / DT);
    // At most four ticks a frame: a phone that can't keep up slows down a little instead of spiralling.
    let n = 0; while (this.acc >= DT && n < 4) { this.acc -= DT; this.tick(); n++; } if (this.acc >= DT) { this.perf.dropped += Math.floor(this.acc / DT); this.acc %= DT; }
    if (this.paused) this.acc = 0; this.picked = this.picked.filter((id) => this.sim.npc(id));
    this.sound.scene(this.paused, this.slow || this.stage.shot.slowing); this.stage.selected = this.picked[0] ?? null; this.stage.effects(this.sim); this.stage.frame(this.sim, this.dir, this.paused ? 1 : this.acc / DT, dt, dt * rate);
    if (this.show) this.host(dt); if (this.running) this.draw(dt); const f = this.perf; f.frame.push(ms); f.cpu.push(performance.now() - c0); if (f.frame.length > 4000) { f.frame.splice(0, 2000); f.cpu.splice(0, 2000); }
  }
  private draw(dt: number) {
    const { sim, hud, dir } = this, p = this.plan(); hud.state({ tool: this.input.tool, dog: !!sim.dog && !sim.dog.off, paused: this.paused, slow: this.slow, sound: this.s.sound, live: sim.liveCount, cap: sim.npcCap, fight: { label: p.label, sub: p.sub, stop: p.stop }, captions: this.s.captions });
    const who = (id: string | null) => (id === OPERATOR ? 'you' : id === WORLD || !id ? '' : (sim.npc(id)?.name ?? '')), c = dir.current; hud.caption(c, c ? profileById(c.profileId).look.accent : '', c && c.targetKind !== 'self' && c.targetKind !== 'room' ? who(c.target) : '');
    const ids = new Set<string>(), put: { x: number; y: number }[] = []; for (const n of sim.npcs) { ids.add(n.id); const h = this.stage.views.get(n.id)?.partGroup('head').position; const s = h && this.stage.project({ x: h.x, y: h.y + 0.23, z: h.z }); if (s) { while (put.some((o) => Math.abs(o.x - s.x) < 50 && Math.abs(o.y - s.y) < 25)) s.y -= 5; put.push(s); } hud.tag(n.id, n.name, s ?? null, dir.peak(n.id).value, !n.conscious, this.picked.includes(n.id)); } if (sim.dog && this.stage.dog) { const d = this.stage.dog.at; ids.add('dog'); hud.tag('dog', 'Biscuit', this.stage.project({ x: d.x, y: d.y + 0.42, z: d.z }), 0, false, false); } hud.pruneTags(ids);
    const sel = sim.npc(this.picked[0] ?? null) ?? null, pk = sel ? dir.peak(sel.id) : { at: null, value: 0 }; hud.card(this.input.driving && innerWidth < 1121 ? null : sel, pk.value, who(pk.at), sel?.rival ? who(sel.rival) : '');
    this.hintT += dt; this.sawTip -= dt; if (this.dogTip > 0) this.dogTip = Math.max(-1, this.dogTip - dt) || -1; if (this.driveTip > 0) this.driveTip = Math.max(-1, this.driveTip - dt) || -1; hud.hint(this.input.driving && this.driveTip > 0 ? (hud.touch ? 'Stick moves. Hit someone to start something' : 'WASD moves, click punches, right-click hits harder, Q kicks, E grabs') : this.dogTip > 0 ? 'Biscuit is loose. Tap someone to point him at them' : this.sawTip > 0 && this.input.tool === 'saw' ? 'Tap for a quick cut. Hold a joint and saw for a slow one' : this.hint >= 0 && this.hintT > (this.hint === 0 ? 0.6 : 2.5) && this.hintT < 30 ? HINTS[this.hint]! : null);
    if (this.s.debug && (this.cam = (this.cam + 1) % 12) === 0) { const st = this.stage.stats(), f = this.perf, q = (a: number[], x: number) => { const z = a.slice(-240).sort((m, n) => m - n); return (z[Math.floor(z.length * x)] ?? 0).toFixed(1); }; const k = sim.counts(); hud.debug(`frame ${q(f.frame, 0.5)} p95 ${q(f.frame, 0.95)} ms   step ${q(f.step, 0.5)} p95 ${q(f.step, 0.95)} ms\ndraws ${st.calls}  tris ${(st.tris / 1000).toFixed(0)}k  scale ${st.scale} @${st.pixelRatio.toFixed(2)} ${st.tier}\nbodies ${k.bodies} colliders ${k.colliders} joints ${k.joints} dropped ${f.dropped}\n${sim.npcs.map((n) => `${n.name.padEnd(8)} ${n.state.padEnd(9)} ${this.stage.views.get(n.id)?.lod} sta ${n.stamina.toFixed(0)} drift ${(n.rag.drift() * 1000).toFixed(1)}mm cut ${[...'LR'].length && 8 - [...n.rag.joints.keys()].filter((j) => /[LR]$/.test(j)).length}`).join('\n')}`); } else if (!this.s.debug) hud.debug(null);
  }
}
