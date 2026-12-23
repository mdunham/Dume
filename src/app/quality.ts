// Render-only quality. Nothing in here may reach the simulation: physics tick and injury rules are identical on every tier.
export type QualityId = 'auto' | 'low' | 'medium' | 'high';
export interface Tier { dprCap: number; minScale: number; shadow: number; closeup: boolean; lodBias: number; budget: number; antialias: boolean }
export const TIERS: Record<Exclude<QualityId, 'auto'>, Tier> = {
  low: { dprCap: 1, minScale: 0.7, shadow: 512, closeup: false, lodBias: 1.7, budget: 0.4, antialias: false },
  medium: { dprCap: 1.5, minScale: 0.6, shadow: 1024, closeup: true, lodBias: 1.15, budget: 0.7, antialias: true },
  high: { dprCap: 2, minScale: 0.6, shadow: 2048, closeup: true, lodBias: 0.8, budget: 1, antialias: true },
};
export function autoTier(): Exclude<QualityId, 'auto'> {
  const touch = matchMedia('(pointer: coarse)').matches, cores = navigator.hardwareConcurrency || 4, mem = (navigator as { deviceMemory?: number }).deviceMemory ?? 4;
  if (touch) return mem <= 3 || cores <= 4 ? 'low' : 'medium'; return cores <= 4 ? 'medium' : 'high';
}
export const STEPS = [1, 0.87, 0.75, 0.66, 0.6];
/** Drops 3D resolution when frames are slow for a sustained window; climbs back slowly, and backs off if climbing hurt. */
export class AdaptiveScale {
  i = 0; enabled = true; private samples: number[] = []; private cool = 0; private climbWait = 8; min = 0.6;
  /** 30 FPS is the floor we defend; above it we aim for smoothness only where the display allows. */
  slowMs = 27; fastMs = 18.5;
  get scale() { return STEPS[this.i]!; }
  reset() { this.i = 0; this.samples = []; this.cool = 2; this.climbWait = 8; }
  push(ms: number): boolean {
    if (!this.enabled || ms > 250) return false; this.cool -= ms / 1000; this.samples.push(ms); if (this.samples.length < 75) return false;
    const s = [...this.samples].sort((a, b) => a - b), mid = s[37]!; this.samples = []; if (this.cool > 0) return false;
    if (mid > this.slowMs && this.i < STEPS.length - 1 && STEPS[this.i + 1]! >= this.min) { this.i++; this.cool = 2.5; this.climbWait = Math.min(60, this.climbWait * 1.6); return true; }
    if (mid < this.fastMs && this.i > 0) { this.i--; this.cool = this.climbWait; return true; }
    return false;
  }
}
