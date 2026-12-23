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
  m('crawlSwipe', 'Floor swipe', 'arm', 0.95, 0.3, 0.3, 0.6, 5, 45, 0.0, 0.4, 0.45, 2.4, 'legs'),
].map((x) => [x.id, x]));
