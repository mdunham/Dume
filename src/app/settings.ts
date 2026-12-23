import type { QualityId } from './quality.ts';
export interface Settings { gore: 0 | 1 | 2 | 3; music: 0 | 1 | 2 | 3; roast: 'high' | 'medium' | 'off'; nickname: string; quality: QualityId; captions: 'normal' | 'large'; camera: 'action' | 'steady'; debug: boolean; sound: boolean; seenHints: boolean }
const KEY = 'dume.settings', D: Settings = { gore: 3, music: 2, roast: 'high', nickname: '', quality: 'auto', captions: 'normal', camera: 'action', debug: false, sound: true, seenHints: false };
export function loadSettings(): Settings {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>, s = { ...D }; if (matchMedia('(prefers-reduced-motion: reduce)').matches) s.camera = 'steady'; if (r.camera === 'action' || r.camera === 'steady') s.camera = r.camera; if ([0, 1, 2, 3].includes(r.gore as number)) s.gore = r.gore!; if (r.gore === 2 && !(r as { v?: number }).v) s.gore = 3; /* High was the top setting before Extra existed */ if (['high', 'medium', 'off'].includes(r.roast!)) s.roast = r.roast!; if (typeof r.nickname === 'string') s.nickname = r.nickname.slice(0, 16);
    if ([0, 1, 2, 3].includes(r.music as number)) s.music = r.music!;
    if (['auto', 'low', 'medium', 'high'].includes(r.quality!)) s.quality = r.quality!; if (r.captions === 'large') s.captions = 'large'; if (typeof r.sound === 'boolean') s.sound = r.sound; s.seenHints = r.seenHints === true; return s;
  } catch { return { ...D }; }
}
export function saveSettings(s: Settings) { try { localStorage.setItem(KEY, JSON.stringify({ ...s, debug: false, v: 2 })); } catch { /* private mode: settings just don't stick */ } }
