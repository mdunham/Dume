// Everything here is synthesised. No samples, no downloads. Sound is optional: captions carry all the meaning.
import type { SimEvent } from '../sim/events.ts';
import type { Caption } from '../dialogue/director.ts';
export class Sound {
  ctx: AudioContext | null = null; private out!: GainNode; private noise!: AudioBuffer; on = true; private last = 0; private babble: { stop(): void } | null = null; rate = 1;
  /** Call from a gesture. Also recovers iOS's "interrupted" state after a phone call. */
  unlock() {
    try {
      if (!this.ctx) { const c = (this.ctx = new AudioContext()); const comp = c.createDynamicsCompressor(); this.out = c.createGain(); this.out.gain.value = this.on ? 0.55 : 0; this.out.connect(comp).connect(c.destination); this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
      if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
    } catch { this.ctx = null; }
  }
  set(on: boolean) { this.on = on; if (this.ctx) this.out.gain.setTargetAtTime(on ? 0.55 : 0, this.ctx.currentTime, 0.02); }
  suspend() { if (this.ctx?.state === 'running') void this.ctx.suspend().catch(() => {}); }
  private hiss(f: number, qv: number, vol: number, dur: number, type: BiquadFilterType = 'bandpass', delay = 0) { const c = this.ctx!; const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime + delay; s.buffer = this.noise; s.playbackRate.value = this.rate; b.type = type; b.frequency.value = f; b.Q.value = qv; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); s.connect(b).connect(g).connect(this.out); s.start(t, Math.random() * 0.5, dur + 0.05); }
  private tone(f0: number, f1: number, vol: number, dur: number, type: OscillatorType = 'sine', delay = 0) { const c = this.ctx!; const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + delay; o.type = type; o.frequency.setValueAtTime(f0 * this.rate, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * this.rate), t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g).connect(this.out); o.start(t); o.stop(t + dur + 0.02); }
  event(e: SimEvent) {
    if (!this.ctx || this.ctx.state !== 'running' || !this.on) return; const s = Math.min(1.4, (e.data.strength ?? 8) / 14);
    switch (e.type) {
      case 'HIT': this.tone(150, 48, 0.55 * s, 0.13); this.hiss(1700, 0.8, 0.35 * s, 0.06); break;
      case 'ATTACK_WHIFF': this.hiss(900, 1.6, 0.13, 0.16); break;
      case 'PROP_HIT': this.tone(e.source === 'can' ? 620 : 190, e.source === 'can' ? 390 : 60, 0.5, e.source === 'can' ? 0.32 : 0.16, e.source === 'can' ? 'triangle' : 'sine'); this.hiss(e.source === 'can' ? 3200 : 700, 1, 0.4, 0.09); break;
      case 'BODY_HIT': case 'KNOCKDOWN': case 'LEDGE_FALL': this.tone(95, 34, 0.7, 0.22); this.hiss(320, 0.6, 0.4, 0.14, 'lowpass'); break;
      case 'LIMB_LOST': for (let i = 0; i < 5; i++) this.hiss(2300 + i * 260, 5, 0.32, 0.05, 'bandpass', i * 0.028); this.tone(210, 40, 0.5, 0.2, 'sawtooth', 0.12); this.hiss(520, 0.7, 0.5, 0.35, 'lowpass', 0.12); break;
      case 'KO': [523, 392, 262].forEach((f, i) => this.tone(f, f * 0.97, 0.16, 0.24, 'triangle', i * 0.12)); break;
      case 'DEATH': this.tone(196, 52, 0.3, 1.1, 'triangle'); break;
      case 'FIGHT_ASSIGNED': this.tone(1180, 1160, 0.22, 0.9, 'triangle'); this.tone(1770, 1750, 0.1, 0.6, 'sine'); break;
      case 'GRABBED': case 'GRAB_REPEATED': this.tone(230, 420, 0.13, 0.09, 'triangle'); break;
      default:
    }
  }
  click() { if (this.ctx?.state === 'running' && this.on) this.tone(700, 480, 0.06, 0.04, 'triangle'); }
  /** Mumbled speech: pitched syllables in time with the caption, cut dead when the line is cut. */
  speak(c: Caption, pitch: number, rate: number) {
    this.babble?.stop(); this.babble = null; if (!this.ctx || this.ctx.state !== 'running' || !this.on || c.cut) return;
    const x = this.ctx, o = x.createOscillator(), o2 = x.createOscillator(), f1 = x.createBiquadFilter(), g = x.createGain(), base = 118 * pitch; o.type = 'sawtooth'; o2.type = 'square'; f1.type = 'bandpass'; f1.Q.value = 2.6; g.gain.value = 0;
    o.connect(f1); o2.connect(f1); f1.connect(g).connect(this.out); let t = x.currentTime + 0.03; const syl = Math.min(34, Math.max(2, Math.round(c.text.length / 3.6))), shout = c.priority >= 7 ? 1.18 : 1;
    let k = 1; for (const ch of c.text) k = (k * 31 + ch.charCodeAt(0)) % 9973; const r = () => (k = (k * 137 + 71) % 9973) / 9973;
    for (let i = 0; i < syl; i++) { const f = base * shout * (0.88 + r() * 0.34) * (i === syl - 1 ? 0.8 : 1), d = (0.075 + r() * 0.075) / rate; o.frequency.setTargetAtTime(f, t, 0.012); o2.frequency.setTargetAtTime(f * 0.5, t, 0.012); f1.frequency.setTargetAtTime(420 + r() * 1300, t, 0.02); g.gain.setTargetAtTime(0.19 * shout, t, 0.01); g.gain.setTargetAtTime(0.015, t + d * 0.7, 0.014); t += d + (r() > 0.84 ? 0.09 : 0); }
    g.gain.setTargetAtTime(0, t, 0.02); o.start(); o2.start(); o.stop(t + 0.2); o2.stop(t + 0.2); this.last = t; const stop = () => { try { g.gain.cancelScheduledValues(0); g.gain.setTargetAtTime(0, x.currentTime, 0.01); o.stop(x.currentTime + 0.06); o2.stop(x.currentTime + 0.06); } catch { /* ended */ } }; this.babble = { stop };
  }
  hush() { this.babble?.stop(); this.babble = null; }
  get speakingUntil() { return this.last; }
}
