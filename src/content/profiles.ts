import type { FighterProfile } from './schema.ts';
import mara from './fighters/mara.json' with { type: 'json' };
import vic from './fighters/vic.json' with { type: 'json' };
import len from './fighters/len.json' with { type: 'json' };
export const ROSTER = [mara, vic, len] as unknown as FighterProfile[];
export const profileById = (id: string) => ROSTER.find((p) => p.id === id)!;
