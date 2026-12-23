// The steel plant: a casting gallery along the north wall with a staircase at each end, an open floor, and a molten-steel
// trough along the south wall. Layout and route graph drafted by Astra, see docs/reviews/astra-plant-findings.md.
import type { V3 } from './math.ts';
export interface StaticBox { id: string; at: V3; half: V3; yaw?: number; pitch?: number; look: 'platform' | 'ramp' | 'rail' | 'roller' | 'press' | 'kerb' }
export const ARENA = { half: 9.5, wallHeight: 8, ledge: { x: 0, z: -8.25, top: 2.2 } };
const TOP = ARENA.ledge.top;
/** The stairs run from the floor at TOE up to the gallery edge at BACK, centred on x = ±LANE, right against the side walls. */
export const STAIR = { back: -7, toe: -2.6, lane: 8, width: 3, steps: 14 };
const { back: BACK, toe: TOE, lane: LANE, width: WIDTH } = STAIR, RUN = TOE - BACK;
/** Tilt about X. The high end is towards -Z. */
export const RAMP_TILT = Math.atan2(TOP, RUN);
export const STEEL = { minX: -4, maxX: 4, minZ: 7, maxZ: 9.5, surface: 0.16 };
const v = (x: number, y: number, z: number): V3 => ({ x, y, z });
const solid = (id: string, look: StaticBox['look'], x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): StaticBox => ({ id, look, at: v((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), half: v((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2) });
/** A smooth slope under the drawn steps. Deep enough to fill the space beneath, with its top face exactly on the line from floor to gallery. */
function stair(id: string, x: number): StaticBox {
  const h = TOP / (2 * Math.cos(RAMP_TILT));
  return { id, look: 'ramp', pitch: RAMP_TILT, at: v(x, TOP / 2 - h * Math.cos(RAMP_TILT), (BACK + TOE) / 2 - h * Math.sin(RAMP_TILT)), half: v(WIDTH / 2, h, Math.hypot(TOP, RUN) / 2) };
}
export const BOXES: StaticBox[] = [
  solid('gallery', 'platform', -9.5, 9.5, 0, TOP, -9.5, BACK),
  stair('stair-west', -LANE), stair('stair-east', LANE),
  // Rails low enough to be knocked over, with a gap in the middle for throwing people through.
  solid('rail-west', 'rail', -6.5, -1.5, TOP, 2.82, -7.14, -7), solid('rail-east', 'rail', 1.5, 6.5, TOP, 2.82, -7.14, -7),
  solid('roller-west', 'roller', -9.5, -4, 0, 1.45, 7, 9.5), solid('roller-east', 'roller', 4, 9.5, 0, 1.45, 7, 9.5),
  solid('kerb', 'kerb', -4, 4, 0, 0.34, 6.55, 7),
  solid('press-west', 'press', -9.5, -8, 0, 1.65, 1.2, 4.2), solid('press-east', 'press', 8, 9.5, 0, 1.65, 1.2, 4.2),
];
export const SPAWNS: V3[] = [v(-1.1, 0, 0.6), v(1.1, 0, 0.6), v(0, 0, 2.6), v(0, 0, -1.6), v(-2.8, 0, 2.2), v(2.8, 0, 2.2)];
export const DOG_DOOR: V3 = v(-7.3, 0.47, 5.7);

export const inSteel = (x: number, z: number, pad = 0) => x >= STEEL.minX - pad && x <= STEEL.maxX + pad && z >= STEEL.minZ - pad && z <= STEEL.maxZ + pad;
export const onStair = (x: number, z: number) => Math.abs(Math.abs(x) - LANE) <= WIDTH / 2 && z >= BACK && z <= TOE;
/** Height of the highest surface here that isn't above `below`. */
export function floorHeight(x: number, z: number, below = Infinity): number {
  let y = 0;
  for (const b of BOXES) { if (b.look === 'ramp' || Math.abs(x - b.at.x) > b.half.x || Math.abs(z - b.at.z) > b.half.z) continue; const top = b.at.y + b.half.y; if (top <= below + 1e-5 && top > y) y = top; }
  if (onStair(x, z)) { const top = (TOP * (TOE - z)) / RUN; if (top <= below + 1e-5 && top > y) y = top; }
  return y;
}

// Routes. Six points in a ring: along the gallery, down one staircase, across the floor and up the other.
const W_TOP = v(-LANE, TOP, -8.15), E_TOP = v(LANE, TOP, -8.15), W_TOE = v(-LANE, 0, -2.05), E_TOE = v(LANE, 0, -2.05), W_GATE = v(-LANE, 0, -1.1), E_GATE = v(LANE, 0, -1.1);
const clamp = (a: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, a)), finite = (p: V3) => Number.isFinite(p.x + p.y + p.z);
/** The nearest place feet can get to. Someone on top of a machine is waited for at its open side. */
export function reachable(p: V3): V3 {
  const x = clamp(p.x, -8.85, 8.85), z = clamp(p.z, -8.85, 5.85);
  if (Math.abs(x) > 7.35 && z > 0.55 && z < 4.85) return v(Math.sign(x) * 7.3, 0, z);
  if (z < TOE && z > BACK && !onStair(x, z)) return v(clamp(x, -5.85, 5.85), 0, z);
  return x === p.x && z === p.z ? p : v(x, floorHeight(x, z), z);
}
/** Where to walk next to get from one place to another. Returns the goal itself once the way there is clear. */
export function route(from: V3, to: V3): V3 {
  if (!finite(from) || !finite(to)) return SPAWNS[0]!;
  const goal = reachable(to), up = from.z <= BACK, destUp = goal.z <= BACK, ramp = onStair(from.x, from.z), destRamp = onStair(goal.x, goal.z);
  const west = ramp ? from.x < 0 : destRamp ? goal.x < 0 : from.x + goal.x < 0, top = west ? W_TOP : E_TOP, toe = west ? W_TOE : E_TOE, gate = west ? W_GATE : E_GATE;
  const lined = Math.abs(from.x - top.x) < 0.75;
  if (ramp) return destRamp && Math.sign(from.x) === Math.sign(goal.x) ? goal : destUp ? top : toe;
  if (up && destUp && from.z > -7.4 && Math.abs(goal.x - from.x) > 1) return v(from.x, TOP, -7.9); // off the edge before running along the railings
  if (up) return destUp ? goal : !lined ? top : destRamp ? goal : toe;
  // Round the presses: out of the corner behind one before heading north, and past its front edge before turning in.
  const side = Math.sign(from.x) || 1, wide = Math.abs(from.x) > 7.35, corner = (p: V3) => Math.abs(p.x) > 7.35 && p.z > 4.2;
  if (corner(from) && !(corner(goal) && side === Math.sign(goal.x)) && goal.z < 5) return v(side * 7, 0, 5.2);
  if (from.z > 0.9 && Math.abs(from.x) > 6 && (goal.z < -1 || destUp || destRamp || (goal.z < 1.2 && Math.abs(goal.x) > 6.9 && side === Math.sign(goal.x)))) return v(side * 7, 0, 0);
  if (wide && from.z > -1 && from.z <= 1.2 && goal.z > 1) return v(side * 7, 0, Math.min(from.z, 0.6));
  // Just off one staircase and wanting the other: clear the bottom step first, or a wobble sends them back up.
  if (destUp || destRamp) return !lined && from.z < -1.55 ? (Math.abs(from.x) > 6 ? (from.x < 0 ? W_GATE : E_GATE) : v(clamp(from.x, -5.8, 5.8), 0, -1.1)) : !lined ? gate : destRamp ? goal : top;
  // Out from between the stairs before crossing in front of them, and the other way round.
  if (from.z < TOE && Math.abs(goal.x) > 6) return v(clamp(from.x, -5.8, 5.8), 0, -1.1);
  if (goal.z < TOE && Math.abs(from.x) > 6) return v(clamp(goal.x, -5.8, 5.8), 0, -1.1);
  if (corner(goal) && Math.abs(from.x) > 6 && side === Math.sign(goal.x) && from.z < 4.6) return wide && from.z > -0.2 ? v(side * 7, 0, Math.max(0, from.z)) : v(side * 7, 0, 4.9);
  return goal;
}
/** Nobody walks into molten steel on purpose. Being thrown, shoved or staggering in is another matter. */
export function avoidSteel(p: V3, vel: V3): V3 {
  if (Math.abs(p.x + vel.x * 0.4) > 4.65 && Math.abs(p.x) > 4.65) return vel;
  const most = (5.85 - p.z) * 3; return vel.z <= most ? vel : { x: vel.x, y: vel.y, z: Math.max(-1.5, most) };
}
