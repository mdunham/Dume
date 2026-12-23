export type LimbUse = 'arm' | 'leg' | 'body' | 'head';
export interface Move {
  id: string; label: string; use: LimbUse; range: number; windup: number; active: number; recover: number;
  damage: number; impulse: number; lift: number; lunge: number; balance: number; gain: number; aim: 'head' | 'chest' | 'legs';
}
const m = (id: string, label: string, use: LimbUse, range: number, windup: number, active: number, recover: number, damage: number, impulse: number, lift: number, lunge: number, balance: number, gain: number, aim: Move['aim']): Move =>
  ({ id, label, use, range, windup, active, recover, damage, impulse, lift, lunge, balance, gain, aim });

export const MOVES: Record<string, Move> = Object.fromEntries([
  //  id           label               use    rng   wind  act   rec   dmg imp lift lunge bal gain aim
  m('jab', 'Jab', 'arm', 0.95, 0.16, 0.2, 0.22, 5, 32, 0.05, 1.2, 0.16, 2.4, 'head'),
  m('cross', 'Cross', 'arm', 1.0, 0.3, 0.24, 0.4, 9, 58, 0.1, 1.8, 0.32, 2.4, 'head'),
  m('haymaker', 'Haymaker', 'arm', 1.1, 0.62, 0.3, 0.75, 15, 105, 0.22, 2.6, 0.62, 2.6, 'head'),
  m('gutshot', 'Gut shot', 'arm', 0.9, 0.24, 0.22, 0.32, 7, 60, 0.12, 1.6, 0.28, 2.3, 'chest'),
  m('check', 'Body check', 'body', 1.15, 0.34, 0.42, 0.45, 8, 130, 0.12, 4.4, 0.6, 1.4, 'chest'),
  m('kick', 'Boot', 'leg', 1.15, 0.36, 0.28, 0.55, 11, 95, 0.14, 1.2, 0.5, 2.0, 'chest'),
  m('sweep', 'Shin sweep', 'leg', 1.0, 0.28, 0.26, 0.5, 6, 60, 0.0, 1.0, 0.55, 2.0, 'legs'),
  m('headbutt', 'Headbutt', 'head', 0.8, 0.34, 0.26, 0.5, 9, 70, 0.05, 2.6, 0.42, 2.0, 'head'),
  m('hook', 'Hook', 'arm', 0.92, 0.24, 0.24, 0.32, 10, 72, 0.05, 2.0, 0.38, 2.6, 'head'),
  m('uppercut', 'Uppercut', 'arm', 0.88, 0.26, 0.24, 0.44, 12, 92, 0.6, 2.0, 0.6, 2.6, 'head'),
  m('backfist', 'Spinning backfist', 'arm', 1.0, 0.38, 0.28, 0.5, 13, 95, 0.08, 2.2, 0.55, 2.6, 'head'),
  m('knee', 'Knee', 'leg', 0.85, 0.24, 0.26, 0.4, 10, 85, 0.25, 1.8, 0.5, 2.0, 'chest'),
  m('stab', 'Stab', 'arm', 1.0, 0.26, 0.24, 0.36, 13, 34, 0.0, 2.0, 0.22, 2.6, 'chest'),
  m('club', 'Borrowed limb', 'arm', 1.3, 0.42, 0.32, 0.45, 13, 95, 0.2, 2.0, 0.6, 2.4, 'head'),
  m('crawlSwipe', 'Floor swipe', 'arm', 0.95, 0.3, 0.3, 0.6, 5, 45, 0.0, 0.4, 0.45, 2.4, 'legs'),
].map((x) => [x.id, x]));
/** Moves that need something in the hand, so they never come up in an ordinary pick. */
export const ARMED = new Set(['stab', 'club']);
/** What a player's presses turn into: lefts and rights build toward an uppercut, and the other two buttons finish. */
export const PUNCHES = ['jab', 'cross', 'hook', 'uppercut'] as const;
