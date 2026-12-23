export type ActorId = string; // 'operator', 'world', or an NPC instance id such as 'npc-3'
export const OPERATOR: ActorId = 'operator';
export const WORLD: ActorId = 'world';
export const EVENT_TYPES = ['FIGHT_ASSIGNED', 'GRAB_REPEATED', 'PROP_HIT', 'LEDGE_FALL', 'ATTACK_WHIFF', 'TAUNT_HEARD', 'LIMB_LOST', 'INJURED_RECOVERY', 'FIGHT_WON', 'KO', 'DEATH',
  // Supporting events beyond the required set.
  'GRABBED', 'HIT', 'KNOCKDOWN', 'FIGHT_INTERRUPTED', 'BODY_HIT', 'RECOVERED', 'SPAWNED', 'COMBO', 'GRAPPLED', 'STABBED', 'KNIFE_PULLED', 'DOG_LOOSE', 'DOG_BITE', 'STEEL_SPLASH'] as const;
export type EventType = (typeof EVENT_TYPES)[number];
export type Source = 'crate' | 'can' | 'limb' | 'knife' | 'rip' | 'dog' | 'steel' | 'fist' | 'foot' | 'head' | 'body' | 'hand' | 'saw' | 'ledge' | 'tool' | 'voice' | 'none';

export interface SimEvent {
  seq: number; t: number; type: EventType;
  /** Who is answerable: resolved through props, throws and shoves back to an actor. */
  instigator: ActorId;
  victim: ActorId;
  /** What physically did it. */
  source: Source;
  data: {
    strength?: number; part?: string; seam?: string; lostPartKind?: 'arm' | 'leg'; whole?: boolean; ownLimb?: boolean;
    /** For PROP_HIT: which item, and for a limb whether it was an arm or a leg. */
    item?: string; limb?: 'arm' | 'leg';
    /** For ATTACK_WHIFF, who the swing was meant for. For INJURED_RECOVERY, how they managed it. */
    target?: ActorId; how?: 'brace' | 'attack' | 'crawl'; detachSeq?: number; count?: number; lineId?: string; name?: string; pos?: { x: number; y: number; z: number };
  };
}
export interface Influence { by: ActorId; source: Source; t: number }
