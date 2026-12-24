// The camera operator: what a shot does on top of the framing. Kicks, breath, and the beats that deserve a closer look.
import * as THREE from 'three';
import { OPERATOR, type SimEvent } from '../sim/events.ts';

const ease = (t: number) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
/** Smooth noise in -1..1. Three sines that never line up read as a hand, one reads as a motor. */
const sway = (t: number, k: number) => Math.sin(t * 1.0 + k * 1.7) * 0.5 + Math.sin(t * 2.3 + k * 4.1) * 0.3 + Math.sin(t * 5.1 + k * 2.9) * 0.2;
/** Seconds of real time, how slow the world runs, how far to push in, how far to swing round. */
interface Beat { who: string; age: number; dur: number; rate: number; push: number; swing: number; dip: number }
const BEATS: Record<string, [dur: number, rate: number, push: number, swing: number, dip: number]> = {
  KO: [1.5, 0.3, 0.36, 0.5, 0.12], DEATH: [1.7, 0.26, 0.4, 0.55, 0.12], LIMB_LOST: [1.25, 0.28, 0.4, 0.4, 0.08], STEEL_SPLASH: [1.1, 0.35, 0.2, 0.25, 0.1], LEDGE_FALL: [0.9, 0.5, 0.15, 0.2, 0.1], DOG_LOOSE: [1.4, 1, 0.1, 0, 0.06], WON: [2.6, 1, 0.3, 0.35, 0.14],
};

export class CameraOperator {
  /** Steady keeps the framing and drops shake, slow motion and swings. */
  steady = false;
  /** How far into a beat we are, 0..1, and what it does to the shot. */
  m = 0; push = 0; swing = 0; dip = 0; focus: string | null = null;
  private beat: Beat | null = null; private next: { beat: Beat; wait: number } | null = null; private rest = 0; private stop = 0; private trauma = 0; private t = 0; private side = 1;
  private kick = new THREE.Vector3(); private kickV = new THREE.Vector3(); private fov = 0; private fovV = 0; private e = new THREE.Euler();

  /** Everything the fight does that a camera operator would flinch at. */
  hear(e: SimEvent, dir: THREE.Vector3 | null, busy: boolean) {
    if (this.steady) return; const s = e.data.strength ?? 0;
    if (e.type === 'HIT' || e.type === 'PROP_HIT' || e.type === 'STABBED' || e.type === 'BODY_HIT') {
      const k = Math.min(1, s / 13); this.bump(0.12 + k * 0.3); if (dir) this.kickV.addScaledVector(dir, 0.25 + k * 1.1); this.fovV -= 6 + k * 26;
      // A beat of stillness on contact is what makes a punch weigh something.
      if (s > 6) this.stop = Math.max(this.stop, 0.035 + k * 0.05);
    }
    if (e.type === 'KNOCKDOWN') this.bump(0.25);
    if (e.type === 'GRAPPLED' || e.type === 'DOG_BITE') this.bump(0.2);
    const b = BEATS[e.type]; if (b) { this.bump(e.type === 'DOG_LOOSE' ? 0 : 0.45); this.roll(e.type === 'DOG_LOOSE' ? 'dog' : e.victim, b, busy || (e.type === 'LIMB_LOST' && e.instigator === OPERATOR)); }
    if (e.type === 'FIGHT_WON' && !busy) { const w = BEATS.WON!; this.next = { beat: this.make(e.victim, w), wait: 1.1 }; }
  }
  private make(who: string, [dur, rate, push, swing, dip]: (typeof BEATS)[string]): Beat { this.side = -this.side; return { who, age: 0, dur, rate, push, swing: swing * this.side, dip }; }
  private roll(who: string, b: (typeof BEATS)[string], busy: boolean) { if (busy || this.rest > 0 || (this.beat && this.beat.age < this.beat.dur * 0.6)) return; this.beat = this.make(who, b); this.rest = 4.5; }
  bump(k: number) { if (!this.steady) this.trauma = Math.min(1, this.trauma + k); }
  /** The player took the camera or picked something up: hand it back at once. */
  yield() { this.beat = this.next = null; }
  clear() { this.yield(); this.rest = this.stop = this.trauma = this.m = this.push = this.swing = this.dip = this.fov = this.fovV = 0; this.kick.set(0, 0, 0); this.kickV.set(0, 0, 0); this.focus = null; }

  /** How fast the world should run this frame. */
  rate(dt: number) {
    if (this.steady) return 1; const b = this.beat; let r = 1; if (b && b.rate < 1) { const x = b.age / b.dur; r = 1 + (b.rate - 1) * ease(x / 0.06) * (1 - ease((x - 0.55) / 0.4)); }
    // Only the part of the frame that is still held stands still, so a slow phone doesn't hold every punch for longer.
    const held = Math.min(dt, this.stop); if (held <= 0) return r; this.stop -= held; return (held * 0.04 + (dt - held) * r) / dt;
  }
  get slowing() { const b = this.beat; return !!b && b.rate < 0.6 && b.age < b.dur * 0.7; }

  update(dt: number) {
    this.t += dt; this.rest = Math.max(0, this.rest - dt); this.trauma = Math.max(0, this.trauma - dt * 1.5);
    if (this.next && (this.next.wait -= dt) <= 0) { if (!this.beat) { this.beat = this.next.beat; this.next = null; } else if (this.next.wait < -3) this.next = null; }
    const b = this.beat; let to = 0; if (b) { b.age += dt; const x = b.age / b.dur; to = ease(x / 0.22) * (1 - ease((x - 0.72) / 0.28)); this.focus = b.who; if (x >= 1) this.beat = null; }
    this.m += (to - this.m) * (1 - Math.exp(-dt * 9)); if (this.m < 0.002) { this.m = 0; this.focus = null; }
    const k = 1 - Math.exp(-dt * 6); this.push += ((b?.push ?? 0) * to - this.push) * k; this.swing += ((b?.swing ?? 0) * to - this.swing) * k; this.dip += ((b?.dip ?? 0) * to - this.dip) * k;
    // Two stiff springs: one throws the camera along with the punch, one snaps the lens in.
    const h = Math.min(dt, 0.033); this.kickV.addScaledVector(this.kick, -190 * h).multiplyScalar(Math.exp(-h * 15)); this.kick.addScaledVector(this.kickV, h); this.fovV += -260 * this.fov * h; this.fovV *= Math.exp(-h * 17); this.fov += this.fovV * h;
  }
  /** Lay the hand, the shake and the kick over a camera that has just been placed. `hold` stills it while the player is aiming. */
  touch(cam: THREE.PerspectiveCamera, hold: number) {
    if (this.steady) { this.lens(cam, 0); return; } const s = this.trauma * this.trauma * hold, f = this.t * 21, slow = this.t * 0.85;
    cam.position.addScaledVector(this.kick, hold); cam.position.x += sway(f, 1) * 0.045 * s; cam.position.y += sway(f, 2) * 0.05 * s + sway(slow, 3) * 0.007 * hold;
    this.e.set(sway(f, 4) * 0.014 * s + sway(slow, 5) * 0.0028 * hold, sway(f, 6) * 0.014 * s + sway(slow, 7) * 0.0034 * hold, sway(f, 8) * 0.022 * s + sway(slow, 9) * 0.0022 * hold); cam.quaternion.multiply(Q.setFromEuler(this.e)); this.lens(cam, this.fov * hold);
  }
  private lens(cam: THREE.PerspectiveCamera, off: number) { const base = cam.aspect < 0.8 ? 56 : 40, f = base + Math.max(-3, Math.min(3, off)); if (Math.abs(cam.fov - f) > 0.004) { cam.fov = f; cam.updateProjectionMatrix(); } }
}
const Q = new THREE.Quaternion();
