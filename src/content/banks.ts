import type { Line } from '../dialogue/director.ts';
import mara from './dialogue/mara.json' with { type: 'json' };
import vic from './dialogue/vic.json' with { type: 'json' };
import len from './dialogue/len.json' with { type: 'json' };
export const BANKS = { mara, vic, len } as unknown as Record<string, Line[]>;
