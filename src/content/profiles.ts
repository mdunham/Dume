import type { FighterProfile } from './schema.ts';
import mara from './fighters/mara.json' with { type: 'json' };
import vic from './fighters/vic.json' with { type: 'json' };
import len from './fighters/len.json' with { type: 'json' };
import boone from './fighters/boone.json' with { type: 'json' };
import dusty from './fighters/dusty.json' with { type: 'json' };
import roz from './fighters/roz.json' with { type: 'json' };
export const ROSTER = [mara, vic, len, boone, dusty, roz] as unknown as FighterProfile[];
export const profileById = (id: string) => ROSTER.find((p) => p.id === id)!;
