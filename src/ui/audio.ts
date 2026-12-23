// Gore is real close-up recordings, packed into one file. Everything else is synthesised, and stands in until that file is ready or when blood is off.
// Sound is optional: captions carry all the meaning.
import { SFX, SFX_TICK, SFX_URL, type Sfx } from '../content/sfx.ts';
import { MUSIC } from '../content/music.ts';
import type { SimEvent } from '../sim/events.ts';
import type { Caption } from '../dialogue/director.ts';
export class Sound {
  ctx: AudioContext | null = null; private out!: GainNode; private noise!: AudioBuffer; on = true; private last = 0; private babble: { stop(): void } | null = null; rate = 1;
  /** Same scale as the Gore setting: 0 keeps to the clean synthesised sounds. */
  gore = 3; played: Partial<Record<Sfx, number>> = {}; private wet: AudioBuffer | null = null; private shift = 0; private loading = false; private voices = 0; private lastTake: Partial<Record<Sfx, number>> = {}; private lastAt: Partial<Record<Sfx, number>> = {};
  /** Call from a gesture. Also recovers iOS's "interrupted" state after a phone call. */
  unlock() {
    try {
      if (!this.ctx) { const c = (this.ctx = new AudioContext()); const comp = c.createDynamicsCompressor(); this.out = c.createGain(); this.out.gain.value = this.on ? 0.55 : 0; this.out.connect(comp).connect(c.destination); this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
      if (!this.wet && !this.loading) void this.load();
      if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
    } catch { this.ctx = null; }
    void this.band();
  }
  set(on: boolean) { this.on = on; if (this.ctx) this.out.gain.setTargetAtTime(on ? 0.55 : 0, this.ctx.currentTime, 0.02); }
  suspend() { if (this.ctx?.state === 'running') void this.ctx.suspend().catch(() => {}); }
  /** The soundtrack. Written and played for Dume by scripts/build-music.mjs. It runs at its own level, gets out of the way of anyone talking, and slows down like a hand on the record in slow motion. */
  private tune: { s: AudioBufferSourceNode; level: GainNode; dip: GainNode; tone: BiquadFilterNode } | null = null; private tuning = false; private tuneFail = 0; music = 2; dips = 0; private mood = '';
  get playing() { return !!this.tune; }
  private async band() {
    if (this.tune || this.tuning || !this.music || !this.ctx || this.tuneFail > 3) return; this.tuning = true;
    try {
      const r = await fetch(MUSIC.url); if (!r.ok) throw new Error(String(r.status)); const raw = await r.arrayBuffer();
      // Unpacked at a lower rate on phones, where 77 seconds of full-rate stereo would be 30 MB of memory for very little.
      const small = matchMedia('(pointer: coarse)').matches, dec: BaseAudioContext = small ? new OfflineAudioContext(2, 1, 32000) : this.ctx, b = await new Promise<AudioBuffer>((ok, no) => { const p = dec.decodeAudioData(raw, ok, no) as Promise<AudioBuffer> | undefined; p?.catch(no); });
      const c = this.ctx, s = c.createBufferSource(), level = c.createGain(), dip = c.createGain(), tone = c.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 18000; tone.Q.value = 0.4; level.gain.value = 0;
      // The file carries a little of the far end of the loop on both sides, so looping anywhere inside it has no seam.
      s.buffer = b; s.loop = true; s.loopStart = MUSIC.lead / 2; s.loopEnd = MUSIC.lead / 2 + MUSIC.loop; s.connect(tone).connect(dip).connect(level).connect(this.out); s.start(0, MUSIC.lead); this.tune = { s, level, dip, tone }; this.mood = ''; this.volume(this.music);
    } catch { this.tuneFail++; /* the next tap tries again */ } this.tuning = false;
  }
  /** 0 off, 1 quiet, 2 normal, 3 loud. */
  volume(v: number) { this.music = v; const t = this.tune, c = this.ctx; if (t && c) t.level.gain.setTargetAtTime([0, 0.16, 0.34, 0.6][v] ?? 0.34, c.currentTime, 0.08); else if (v) void this.band(); }
  /** Called every frame. Paused, it's heard through a wall. In slow motion the record drags. */
  scene(paused: boolean, slow: boolean) { const t = this.tune, c = this.ctx, m = `${paused}${slow}`; if (!t || !c || m === this.mood) return; this.mood = m; t.tone.frequency.setTargetAtTime(paused ? 260 : 18000, c.currentTime, 0.06); t.s.playbackRate.setTargetAtTime(slow ? 0.6 : 1, c.currentTime, 0.09); }
  /** Someone's talking: drop to a third until they're done. */
  private duck(from: number, secs: number) { const t = this.tune; if (!t) return; const g = t.dip.gain; this.dips++; g.cancelScheduledValues(from); g.setTargetAtTime(0.32, from, 0.05); g.setTargetAtTime(1, from + secs, 0.28); }
  private lift() { const t = this.tune, c = this.ctx; if (!t || !c) return; t.dip.gain.cancelScheduledValues(c.currentTime); t.dip.gain.setTargetAtTime(1, c.currentTime + 0.15, 0.28); }
  private async load() {
    this.loading = true;
    try {
      const r = await fetch(SFX_URL); if (!r.ok) throw new Error(String(r.status)); const raw = await r.arrayBuffer(), b = await new Promise<AudioBuffer>((ok, no) => { const p = this.ctx!.decodeAudioData(raw, ok, no) as Promise<AudioBuffer> | undefined; p?.catch(no); });
      // Browsers leave different amounts of padding at the front of an MP3. A tick at a known time says how much.
      const d = b.getChannelData(0), n = Math.floor(b.sampleRate * 0.2); let i = 0; while (i < n && Math.abs(d[i]!) < 0.35) i++; this.shift = i < n ? i / b.sampleRate - SFX_TICK : 0; this.wet = b;
    } catch { this.loading = false; /* the next tap tries again */ }
  }
  get ready() { return !!this.wet; }
  /** One close-up take, never the same one twice running. Returns false when the recordings can't be used, so the caller can fall back. */
  play(name: Sfx, o: { vol?: number; pan?: number; rate?: number; delay?: number; gap?: number; wide?: boolean } = {}): boolean {
    const c = this.ctx; if (!c || !this.wet || !this.gore) return false; if (c.state !== 'running' || !this.on) return true;
    if (c.currentTime - (this.lastAt[name] ?? -9) < (o.gap ?? 0) || this.voices >= 20) return true; this.lastAt[name] = c.currentTime;
    // Wide lays two different takes either side of the head, a hair apart. On headphones it sits right at your ears.
    const spots = o.wide ? [(o.pan ?? 0) - 0.75, (o.pan ?? 0) + 0.75] : [o.pan ?? 0];
    spots.forEach((pan, k) => {
      const all = SFX[name]; let i = Math.floor(Math.random() * all.length); if (i === this.lastTake[name]) i = (i + 1) % all.length; this.lastTake[name] = i; const [at, len] = all[i]!;
      const s = c.createBufferSource(), g = c.createGain(), p = c.createStereoPanner(), t = c.currentTime + (o.delay ?? 0) + k * 0.013; s.buffer = this.wet; s.playbackRate.value = this.rate * (o.rate ?? 1) * (0.93 + Math.random() * 0.14); g.gain.value = (o.vol ?? 1) * (o.wide ? 0.75 : 1); p.pan.value = Math.max(-1, Math.min(1, pan));
      s.connect(g).connect(p).connect(this.out); this.voices++; s.onended = () => { this.voices--; s.disconnect(); g.disconnect(); p.disconnect(); }; s.start(t, Math.max(0, at + this.shift), len); this.played[name] = (this.played[name] ?? 0) + 1;
    }); return true;
  }
  /** Snarls run long, so only one at a time. */
  private snarlEnd = 0;
  dog(kind: 'snarl' | 'bark' | 'growl' | 'yelp', vol: number, pan: number) {
    const c = this.ctx; if (!c || c.state !== 'running' || !this.on) return; const long = kind === 'snarl' || kind === 'growl'; if (long && c.currentTime < this.snarlEnd) { if (kind === 'growl') return; kind = 'bark'; } if (long) this.snarlEnd = c.currentTime + 0.95;
    const g = this.gore; this.gore ||= 1; const ok = this.play(kind, { vol: vol * (kind === 'growl' ? 0.6 : 0.85), pan, gap: 0.16, rate: kind === 'yelp' ? 0.8 : 0.86 }); this.gore = g; if (!ok) this.tone(kind === 'yelp' ? 700 : 170, kind === 'yelp' ? 380 : 90, 0.3 * vol, 0.12, 'sawtooth');
  }
  private hiss(f: number, qv: number, vol: number, dur: number, type: BiquadFilterType = 'bandpass', delay = 0) { const c = this.ctx!; const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime + delay; s.buffer = this.noise; s.playbackRate.value = this.rate; b.type = type; b.frequency.value = f; b.Q.value = qv; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); s.connect(b).connect(g).connect(this.out); s.start(t, Math.random() * 0.5, dur + 0.05); }
  private tone(f0: number, f1: number, vol: number, dur: number, type: OscillatorType = 'sine', delay = 0) { const c = this.ctx!; const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + delay; o.type = type; o.frequency.setValueAtTime(f0 * this.rate, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * this.rate), t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g).connect(this.out); o.start(t); o.stop(t + dur + 0.02); }
  event(e: SimEvent, pan = 0) {
    if (!this.ctx || this.ctx.state !== 'running' || !this.on) return; const s = Math.min(1.4, (e.data.strength ?? 8) / 14);
    switch (e.type) {
      case 'HIT':
        this.tone(150, 48, 0.5 * s, 0.13); if (!this.play('thud', { vol: 0.75 * s, pan })) { this.hiss(1700, 0.8, 0.35 * s, 0.06); break; }
        if (s > 0.55) this.play('squelch', { vol: 0.5 * s, pan, delay: 0.03 }); if (s > 0.95 || (e.data.part === 'head' && s > 0.6)) this.play('crunch', { vol: 0.6 * s, pan, delay: 0.01 }); break;
      case 'COMBO': [0, 1, 2].forEach((i) => this.tone(520 + i * 170, 510 + i * 170, 0.12, 0.09, 'triangle', i * 0.055)); break;
      case 'GRAPPLED': this.play('squeeze', { vol: 0.8, pan, wide: true }); this.play('crunch', { vol: 0.35, pan, delay: 0.5, rate: 0.7 }); this.play('crunch', { vol: 0.5, pan, delay: 1, rate: 0.65 }); break;
      case 'KNIFE_PULLED': this.play('squelch', { vol: 0.9, pan, rate: 0.8 }); this.play('gush', { vol: 0.6, pan, delay: 0.1 }); break;
      case 'ATTACK_WHIFF': this.hiss(900, 1.6, 0.13, 0.16); break;
      case 'PROP_HIT': this.tone(e.source === 'can' ? 620 : 190, e.source === 'can' ? 390 : 60, 0.5, e.source === 'can' ? 0.32 : 0.16, e.source === 'can' ? 'triangle' : 'sine'); if (s > 0.35) { this.play('crunch', { vol: 0.75 * s, pan }); this.play('thud', { vol: 0.7 * s, pan }); } this.hiss(e.source === 'can' ? 3200 : 700, 1, 0.4, 0.09); break;
      case 'BODY_HIT': case 'KNOCKDOWN': case 'LEDGE_FALL': this.tone(95, 34, 0.6, 0.22); if (this.play('fall', { vol: 0.7, pan, delay: e.type === 'KNOCKDOWN' ? 0.25 : 0, gap: 0.3 })) { if (e.type === 'LEDGE_FALL') this.play('crunch', { vol: 0.8, pan, wide: true }); break; } this.hiss(320, 0.6, 0.4, 0.14, 'lowpass'); break;
      case 'LIMB_LOST':
        if (this.play('tear', { wide: true, pan: pan * 0.4 })) { this.play('crunch', { vol: 1, pan }); this.play('crunch', { vol: 0.7, pan: -pan, rate: 0.75, delay: 0.11 }); this.play('squelch', { wide: true, pan: pan * 0.4, vol: 0.9, delay: 0.34 }); this.play('gush', { vol: 0.9, pan, delay: 0.42, rate: 0.85 }); this.tone(120, 34, 0.5, 0.25); break; }
        for (let i = 0; i < 5; i++) this.hiss(2300 + i * 260, 5, 0.32, 0.05, 'bandpass', i * 0.028); this.tone(210, 40, 0.5, 0.2, 'sawtooth', 0.12); this.hiss(520, 0.7, 0.5, 0.35, 'lowpass', 0.12); break;
      case 'KO': [523, 392, 262].forEach((f, i) => this.tone(f, f * 0.97, 0.16, 0.24, 'triangle', i * 0.12)); break;
      case 'DEATH': this.play('gush', { wide: true, vol: 0.8, rate: 0.62 }); this.play('squelch', { vol: 0.6, pan, rate: 0.7, delay: 0.3 }); this.tone(196, 52, 0.3, 1.1, 'triangle'); break;
      case 'FIGHT_ASSIGNED': this.tone(1180, 1160, 0.22, 0.9, 'triangle'); this.tone(1770, 1750, 0.1, 0.6, 'sine'); break;
      case 'GRABBED': case 'GRAB_REPEATED': this.tone(230, 420, 0.13, 0.09, 'triangle'); break;
      default:
    }
  }
  /** Into the steel: a slap, a long sizzle and some spitting. */
  sizzle(vol: number, pan: number) { if (!this.ctx || this.ctx.state !== 'running' || !this.on) return; this.tone(110, 40, 0.4 * vol, 0.25); this.hiss(4200, 0.5, 0.5 * vol, 1.5, 'highpass'); this.hiss(900, 0.8, 0.4 * vol, 0.5); for (let i = 0; i < 9; i++) this.hiss(2600 + Math.random() * 3000, 6, 0.4 * vol, 0.04, 'bandpass', 0.1 + Math.random() * 1.2); this.play('squeeze', { vol: 0.6 * vol, pan, rate: 1.3 }); }
  click() { if (this.ctx?.state === 'running' && this.on) this.tone(700, 480, 0.06, 0.04, 'triangle'); }
  private howl: { who: string; g: GainNode; until: number } | null = null;
  /** A real scream. One at a time each, and it gives way when they find the words. */
  scream(who: string, kind: 'low' | 'high', vol: number, pan: number, pitch = 1) {
    const c = this.ctx; if (!c || !this.wet || c.state !== 'running' || !this.on || (this.howl && this.howl.until > c.currentTime + (this.howl.who === who ? -1.5 : 0.3))) return;
    const name: Sfx = kind === 'high' ? 'screamHigh' : 'screamLow', all = SFX[name]; let i = Math.floor(Math.random() * all.length); if (i === this.lastTake[name]) i = (i + 1) % all.length; this.lastTake[name] = i; const [at, len] = all[i]!;
    const s = c.createBufferSource(), g = c.createGain(), p = c.createStereoPanner(), r = this.rate * pitch * (0.95 + Math.random() * 0.1); s.buffer = this.wet; s.playbackRate.value = r; g.gain.value = vol; p.pan.value = Math.max(-1, Math.min(1, pan)); s.connect(g).connect(p).connect(this.out); s.start(c.currentTime + 0.04, Math.max(0, at + this.shift), len); s.onended = () => { s.disconnect(); g.disconnect(); p.disconnect(); };
    this.howl = { who, g, until: c.currentTime + len / r }; this.played[name] = (this.played[name] ?? 0) + 1;
  }
  private tapes = new Map<string, ArrayBuffer | 'loading'>(); private takes = new Map<string, Promise<AudioBuffer | null>>(); private turn = 0; spoke = 0;
  /** Fetch a fighter's recordings. Safe to call as often as you like. */
  async cast(id: string, url: string) {
    if (this.tapes.has(id)) return; this.tapes.set(id, 'loading');
    try { const r = await fetch(url); if (!r.ok) throw new Error(String(r.status)); this.tapes.set(id, await r.arrayBuffer()); } catch { this.tapes.delete(id); }
  }
  hasTape(id: string) { return this.tapes.get(id) instanceof ArrayBuffer; }
  /** Unpack one line. Kept for a while, because the same few lines tend to come round again. */
  private take(id: string, clip: string, at: [number, number, number]): Promise<AudioBuffer | null> {
    const k = `${id}:${clip}`, old = this.takes.get(k); if (old) return old; const t = this.tapes.get(id); if (!(t instanceof ArrayBuffer)) return Promise.resolve(null);
    const p = new Promise<AudioBuffer | null>((ok) => { const d = this.ctx!.decodeAudioData(t.slice(at[0], at[0] + at[1]), ok, () => ok(null)) as Promise<AudioBuffer> | undefined; d?.catch(() => ok(null)); });
    this.takes.set(k, p); if (this.takes.size > 40) this.takes.delete(this.takes.keys().next().value!); return p;
  }
  /** Say a caption out loud: the recording if it's here, a mumble if it isn't. */
  voice(c: Caption, at: [number, number, number] | undefined, pan: number, pitch: number, rate: number) {
    const turn = ++this.turn; if (c.cut && this.babble) this.lift(); this.babble?.stop(); this.babble = null; if (!this.ctx || this.ctx.state !== 'running' || !this.on || c.cut) return;
    if (!at || !this.hasTape(c.profileId)) { this.speak(c, pitch, rate); return; }
    const x = this.ctx, t0 = x.currentTime;
    void this.take(c.profileId, c.clip, at).then((b) => {
      if (turn !== this.turn || !this.on) return; if (!b) { this.speak(c, pitch, rate); return; }
      const s = x.createBufferSource(), g = x.createGain(), p = x.createStereoPanner(), r = this.rate < 1 ? 0.72 : 1; s.buffer = b; s.playbackRate.value = r; g.gain.value = c.priority >= 7 ? 1.55 : 1.3; p.pan.value = Math.max(-0.6, Math.min(0.6, pan * 0.6)); s.connect(g).connect(p).connect(this.out);
      const from = Math.max(x.currentTime, t0 + c.lead); if (this.howl?.who === c.speaker && this.howl.until > from) this.howl.g.gain.setTargetAtTime(0, from, 0.04);
      // The decoder leaves a few hundredths of silence in front. Start past most of it.
      s.start(from, 0.03); this.last = from + b.duration / r; this.spoke++; this.duck(from, b.duration / r);
      const stop = () => { try { g.gain.cancelScheduledValues(0); g.gain.setTargetAtTime(0, x.currentTime, 0.012); s.stop(x.currentTime + 0.06); } catch { /* ended */ } }; this.babble = { stop }; s.onended = () => { s.disconnect(); g.disconnect(); p.disconnect(); };
    });
  }
  /** Mumbled speech: pitched syllables in time with the caption, cut dead when the line is cut. */
  speak(c: Caption, pitch: number, rate: number) {
    this.babble?.stop(); this.babble = null; if (!this.ctx || this.ctx.state !== 'running' || !this.on || c.cut) return;
    const x = this.ctx, o = x.createOscillator(), o2 = x.createOscillator(), f1 = x.createBiquadFilter(), g = x.createGain(), base = 118 * pitch; o.type = 'sawtooth'; o2.type = 'square'; f1.type = 'bandpass'; f1.Q.value = 2.6; g.gain.value = 0;
    o.connect(f1); o2.connect(f1); f1.connect(g).connect(this.out); let t = x.currentTime + 0.03; const syl = Math.min(34, Math.max(2, Math.round(c.text.length / 3.6))), shout = c.priority >= 7 ? 1.18 : 1;
    let k = 1; for (const ch of c.text) k = (k * 31 + ch.charCodeAt(0)) % 9973; const r = () => (k = (k * 137 + 71) % 9973) / 9973;
    for (let i = 0; i < syl; i++) { const f = base * shout * (0.88 + r() * 0.34) * (i === syl - 1 ? 0.8 : 1), d = (0.075 + r() * 0.075) / rate; o.frequency.setTargetAtTime(f, t, 0.012); o2.frequency.setTargetAtTime(f * 0.5, t, 0.012); f1.frequency.setTargetAtTime(420 + r() * 1300, t, 0.02); g.gain.setTargetAtTime(0.19 * shout, t, 0.01); g.gain.setTargetAtTime(0.015, t + d * 0.7, 0.014); t += d + (r() > 0.84 ? 0.09 : 0); }
    g.gain.setTargetAtTime(0, t, 0.02); this.duck(x.currentTime, t - x.currentTime); o.start(); o2.start(); o.stop(t + 0.2); o2.stop(t + 0.2); this.last = t; const stop = () => { try { g.gain.cancelScheduledValues(0); g.gain.setTargetAtTime(0, x.currentTime, 0.01); o.stop(x.currentTime + 0.06); o2.stop(x.currentTime + 0.06); } catch { /* ended */ } }; this.babble = { stop };
  }
  hush() { this.turn++; if (this.babble) this.lift(); this.babble?.stop(); this.babble = null; }
  get speakingUntil() { return this.last; }
}
