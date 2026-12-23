// Versioned fighter profile. A roster entry is plain data; nothing in it is executable.
import type { BodyShape, SeamId } from '../sim/rig.ts';
import type { EventType } from '../sim/events.ts';
export const PROFILE_SCHEMA_VERSION = 1;

export interface FightStyle {
  stanceWidth: number; crouch: number; lean: number; guard: [number, number, number]; guardElbow: number;
  speed: number; stepRate: number; stepLift: number; preferredRange: number; cadence: [number, number]; strafe: number; bob: number;
  feint: number; throwChance: number; omega: number; getup: number; poise: number; swagger: number;
  moves: Record<string, number>;
  /** Named strings of moves, how often one gets thrown, and how tempting a knife is, 0..1. */
  combos: [string, string[]][]; comboChance: number; knife: number;
}
export interface FighterProfile {
  schemaVersion: number; id: string; displayName: string; alias: string; ageBand: '25-34' | '35-44' | '45-54' | '55-64';
  biography: string; visualDescription: string; motivators: string[]; tells: string[];
  relationships: Record<string, string>;
  voice: { direction: string; vocabulary: string[]; pitch: number; rate: number; scream: 'low' | 'high' };
  shape: BodyShape; style: FightStyle;
  anger: { weights: Partial<Record<EventType, number>>; decayPerSecond: number; triggers: [string, string, string] };
  recovery: { armLost: string; legLost: string };
  assets: {
    fight: string; closeup: string | null; portrait: string;
    rigMapping: Record<string, string>; caps: Record<SeamId, [string, string]>;
    placeholder: boolean; referenceId: string | null;
  };
  look: { skin: string; hair: string; hairStyle: 'bun' | 'pompadour' | 'cap' | 'ballcap' | 'long' | 'topknot'; shirt: string; vest: string | null; pants: string; boots: string; accent: string; facialHair: 'none' | 'moustache' | 'beard' | 'full' | 'scruff';
    /** Optional extras. Anything left out keeps the plain version. */
    iris?: string; sleeves?: 'short'; gloves?: string | null; jacket?: string; band?: string; beard?: string; glasses?: boolean; soft?: boolean; belly?: number; jaw?: number; nose?: number };
  dialogueBank: string;
  provenance: { model: string; portrait: string; dialogue: string; audio: string };
}
