import type { V3 } from './math.ts';
export interface StaticBox { id: string; at: V3; half: V3; yaw?: number; pitch?: number; look: 'platform' | 'ramp' | 'bench' | 'pillar' | 'wall' | 'lockers' }
export const ARENA = { half: 7, wallHeight: 8, ledge: { x: -4.4, z: -4.2, top: 1.35 } };
export const BOXES: StaticBox[] = [
  { id: 'ledge', at: { x: -4.4, y: 0.675, z: -4.2 }, half: { x: 2.6, y: 0.675, z: 2.0 }, look: 'platform' },
  { id: 'ramp', at: { x: 0.02, y: 0.62, z: -5.2 }, half: { x: 2.05, y: 0.06, z: 0.9 }, pitch: -0.72, look: 'ramp' },
  { id: 'bench', at: { x: 5.6, y: 0.45, z: -3.2 }, half: { x: 0.55, y: 0.45, z: 1.5 }, look: 'bench' },
  { id: 'lockers', at: { x: 6.55, y: 1, z: 1.6 }, half: { x: 0.35, y: 1, z: 1.2 }, look: 'lockers' },
  { id: 'pillar', at: { x: 3.6, y: 2.5, z: 4.2 }, half: { x: 0.22, y: 2.5, z: 0.22 }, look: 'pillar' },
];
// The ramp is authored as a tilt about Z so its high edge meets the platform.
export const RAMP_TILT = -Math.atan2(1.35, 3.85);
export const SPAWNS: V3[] = [{ x: -1.1, y: 0, z: 0.6 }, { x: 1.1, y: 0, z: 0.6 }, { x: 0, y: 0, z: 2.6 }, { x: 0, y: 0, z: -1.6 }, { x: -2.8, y: 0, z: 2.2 }, { x: 2.8, y: 0, z: 2.2 }];
