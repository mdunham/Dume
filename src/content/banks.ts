import type { Line } from '../dialogue/director.ts';
import mara from './dialogue/mara.json' with { type: 'json' };
import vic from './dialogue/vic.json' with { type: 'json' };
import len from './dialogue/len.json' with { type: 'json' };
import boone from './dialogue/boone.json' with { type: 'json' };
import dusty from './dialogue/dusty.json' with { type: 'json' };
import roz from './dialogue/roz.json' with { type: 'json' };
export const BANKS = { mara, vic, len, boone, dusty, roz } as unknown as Record<string, Line[]>;
