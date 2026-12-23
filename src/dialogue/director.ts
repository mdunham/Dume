// Anger, short memory and line selection. Runs on simulation time inside the step, with no network or model calls.
import { type ActorId, type EventType, OPERATOR, type SimEvent, WORLD } from '../sim/events.ts';
import { Rng } from '../sim/math.ts';
import type { Npc } from '../sim/npc.ts';
import type { Sim } from '../sim/sim.ts';
import { spoken, voiceKey } from './spoken.ts';

export type Band = 'any' | 'irritated' | 'angry' | 'furious';
export type TargetKind = 'operator' | 'rival' | 'self' | 'room';
export type Trigger = EventType | 'IDLE' | 'NEUTRAL' | 'CHATTER';
export interface Line {
  id: string; speakerProfileId: string; trigger: Trigger; targetKind: TargetKind; angerBand: Band; intensity: 'medium' | 'high';
  prerequisites: Record<string, string | number | boolean>; text: string; weight: number; replyTag?: string; replyTo?: string;
}
export interface Caption { key: number; speaker: ActorId; name: string; profileId: string; text: string; targetKind: TargetKind; target: ActorId; lineId: string; trigger: Trigger; start: number; until: number; priority: number; cut: boolean; /** Which recording goes with it, and how long to wait before it starts. */ clip: string; lead: number }
export interface DirectorOptions { nickname: string; intensity: 'medium' | 'high' | 'off' }
/** Recordings by fighter and clip: byte offset, byte length, seconds. */
export type VoiceTable = Record<string, Record<string, [number, number, number]>>;
interface Memory { type: EventType; by: ActorId; t: number }
interface Request { trigger: Trigger; speaker: ActorId; targetKind: TargetKind; target: ActorId; event: SimEvent | null; expires: number; priority: number; replyTo?: string; repeat: boolean }

const BAND: Record<Band, number> = { any: 0, irritated: 20, angry: 45, furious: 70 };
export const bandOf = (v: number): Band => (v >= 70 ? 'furious' : v >= 45 ? 'angry' : v >= 20 ? 'irritated' : 'any');
const PRIORITY: Partial<Record<Trigger, number>> = { LIMB_LOST: 10, DEATH: 9, STEEL_SPLASH: 8, INJURED_RECOVERY: 8, GRAB_REPEATED: 8, KO: 8, LEDGE_FALL: 7, PROP_HIT: 7, FIGHT_WON: 7, FIGHT_INTERRUPTED: 6, TAUNT_HEARD: 6, STABBED: 7, DOG_LOOSE: 7, DOG_BITE: 6, GRAPPLED: 6, KNIFE_PULLED: 6, COMBO: 5, FIGHT_ASSIGNED: 5, BODY_HIT: 4, ATTACK_WHIFF: 3, KNOCKDOWN: 3, GRABBED: 2, CHATTER: 2, NEUTRAL: 1, IDLE: 0 };
export const TUNING = { globalGap: 2, speakerGap: 5, urgentSpeakerGap: 2.5, urgentGap: 0.3, expiry: 3, urgentExpiry: 4.5, memory: 45, replyCooldown: 14, coalesce: 0.8, lineRest: 150, lineRestMin: 40, chatter: 3.2 };

export class Director {
  sim: Sim; banks: Record<string, Line[]>; opts: DirectorOptions;
  current: Caption | null = null; history: Caption[] = [];
  private anger = new Map<ActorId, Map<ActorId, number>>();
  private memory = new Map<ActorId, Memory[]>();
  private queue: Request[] = []; private used = new Map<string, number>();
  private lastEnd = -9; private lastBy = new Map<ActorId, number>(); private pair = new Map<string, number>(); private recentImpact = new Map<string, number>();
  private rng: Rng; private nextIdle = 9; private keys = 0; private nextGrudge = 0; private nextChatter = 0;
  onCaption: ((c: Caption) => void) | null = null;

  voices: VoiceTable;
  constructor(sim: Sim, banks: Record<string, Line[]>, opts: DirectorOptions, voices: VoiceTable = {}) {
    this.voices = voices; this.sim = sim; this.banks = banks; this.opts = opts; this.rng = new Rng(sim.seed ^ 0x51ed);
    sim.onEvent = (e) => this.hear(e);
  }
  reset() {
    this.anger.clear(); this.memory.clear(); this.queue = []; this.used.clear(); this.current = null; this.history = []; this.lastEnd = -9; this.lastBy.clear(); this.pair.clear(); this.recentImpact.clear(); this.nextIdle = 9; this.nextGrudge = 0; this.nextChatter = 0;
    this.rng = new Rng(this.sim.seed ^ 0x51ed);
  }
  angerAt(who: ActorId, at: ActorId) { return this.anger.get(who)?.get(at) ?? 0; }
  /** Strongest feeling this fighter has, for faces and meters. */
  peak(who: ActorId): { at: ActorId | null; value: number } { let best = { at: null as ActorId | null, value: 0 }; for (const [at, value] of this.anger.get(who) ?? []) if (value > best.value) best = { at, value }; return best; }
  private feel(n: Npc, at: ActorId, type: EventType, scale = 1) {
    if (at === n.id || at === WORLD) return;
    const w = (n.profile.anger.weights[type] ?? 0) * scale; if (!w) return;
    const m = this.anger.get(n.id) ?? new Map<ActorId, number>(); m.set(at, Math.max(0, Math.min(100, (m.get(at) ?? 0) + w))); this.anger.set(n.id, m);
  }
  private remember(n: Npc, type: EventType, by: ActorId): boolean {
    const m = (this.memory.get(n.id) ?? []).filter((x) => this.sim.time - x.t < TUNING.memory);
    const repeat = m.some((x) => x.type === type && x.by === by && this.sim.time - x.t > 1);
    m.push({ type, by, t: this.sim.time }); if (m.length > 24) m.shift(); this.memory.set(n.id, m); return repeat;
  }
  private kindOf(speaker: ActorId, target: ActorId): TargetKind { return target === OPERATOR ? 'operator' : target === WORLD ? 'room' : target === speaker ? 'self' : 'rival'; }

  private ask(trigger: Trigger, speaker: ActorId, target: ActorId, event: SimEvent | null, repeat = false, replyTo?: string, delay = 0) {
    const priority = PRIORITY[trigger] ?? 1;
    this.queue.push({ trigger, speaker, target, targetKind: this.kindOf(speaker, target), event, priority, repeat, expires: this.sim.time + delay + (priority >= 7 ? TUNING.urgentExpiry : TUNING.expiry), ...(replyTo ? { replyTo } : {}) });
    if (this.queue.length > 8) { this.queue.sort((a, b) => b.priority - a.priority); this.queue.length = 8; }
  }

  private hear(e: SimEvent) {
    const v = this.sim.npc(e.victim), by = e.instigator;
    if (!v) return;
    const others = this.sim.npcs.filter((n) => n !== v && n.conscious);
    switch (e.type) {
      case 'FIGHT_ASSIGNED': {
        const foe = this.sim.npc(e.data.target ?? null); if (!foe) return;
        const rep = this.remember(v, e.type, by); this.feel(v, by, e.type); this.feel(foe, by, e.type);
        if (by === OPERATOR) { const [a, b] = this.rng.next() < 0.5 ? [v, foe] : [foe, v]; this.ask(e.type, a.id, this.rng.next() < 0.3 ? OPERATOR : b.id, e, rep); } else this.ask(e.type, v.id, foe.id, e);
        return;
      }
      case 'FIGHT_INTERRUPTED': { const foe = this.sim.npc(e.data.target ?? null); for (const n of [v, foe]) if (n) this.feel(n, by, e.type); const s = this.rng.next() < 0.5 && foe ? foe : v; this.ask(e.type, s.id, by, e, this.remember(s, e.type, by)); return; }
      case 'ATTACK_WHIFF': {
        const foe = this.sim.npc(e.data.target ?? null); this.feel(v, foe?.id ?? WORLD, e.type);
        if (this.rng.next() < 0.45) { if (foe?.conscious && this.rng.next() < 0.7) this.ask(e.type, foe.id, v.id, e); else this.ask(e.type, v.id, this.angerAt(v.id, OPERATOR) > 45 ? OPERATOR : v.id, e); }
        return;
      }
      case 'HIT': this.feel(v, by, e.type); { const n = this.sim.npc(by); if (n && n.rival !== v.id) this.feel(v, by, e.type, 2); } if ((e.data.strength ?? 0) > 9.5) this.interrupt(v.id); return;
      case 'FIGHT_WON': { this.feel(v, e.data.target!, e.type); this.ask(e.type, v.id, this.rng.next() < 0.25 ? OPERATOR : e.data.target!, e); return; }
      case 'KO': case 'DEATH': {
        this.silence(v.id);
        for (const n of others) if (by !== n.id) this.feel(n, by, e.type, n.rival === v.id ? 1.3 : 0.7);
        if (by !== OPERATOR && e.type === 'KO') return; // the winner already has the floor
        const w = others.find((n) => n.rival === v.id) ?? (others.length ? this.rng.pick(others) : null);
        if (w) this.ask(e.type, w.id, by === OPERATOR && this.rng.next() < 0.65 ? OPERATOR : v.id, e);
        return;
      }
      case 'PROP_HIT': case 'BODY_HIT': case 'LEDGE_FALL': {
        this.interrupt(v.id);
        const key = `${v.id}`, last = this.recentImpact.get(key); this.recentImpact.set(key, this.sim.time);
        const rep = this.remember(v, e.type, by); this.feel(v, by, e.type);
        // One pile-up, one complaint.
        if (last !== undefined && this.sim.time - last < TUNING.coalesce) return;
        this.ask(e.type, v.id, by, e, rep); return;
      }
      case 'LIMB_LOST': {
        this.queue = this.queue.filter((q) => q.speaker !== v.id); this.interrupt(v.id, true);
        this.feel(v, by, e.type); const m = this.anger.get(v.id); if (m && by !== WORLD && by !== v.id) m.set(by, Math.max(m.get(by) ?? 0, 72));
        this.ask(e.type, v.id, by, e, this.remember(v, e.type, by)); return;
      }
      case 'COMBO': this.feel(v, by, e.type); if (this.sim.npc(by)?.conscious && this.rng.next() < 0.6) this.ask(e.type, by, v.id, e); return;
      case 'GRAPPLED': this.feel(v, by, e.type); if (this.rng.next() < 0.8) this.ask(e.type, v.id, by, e); return;
      case 'STABBED': this.interrupt(v.id); this.feel(v, by, e.type); this.ask(e.type, v.id, by, e, this.remember(v, e.type, by)); return;
      case 'STEEL_SPLASH': { const rep = this.remember(v, e.type, by); this.interrupt(v.id, true); this.feel(v, by, e.type); if (e.data.count === 1 || this.rng.next() < 0.5) this.ask(e.type, v.id, by, e, rep); return; }
      case 'KNIFE_PULLED': this.ask(e.type, v.id, e.data.target ?? v.id, e); return;
      case 'DOG_LOOSE': { const all = this.sim.npcs.filter((n) => n.conscious && n.id !== by); for (const n of all) this.feel(n, by, e.type); if (all.length) this.ask(e.type, this.rng.pick(all).id, by, e); return; }
      case 'DOG_BITE': { const rep = this.remember(v, e.type, by); this.feel(v, by, e.type); this.interrupt(v.id); if (!rep || this.rng.next() < 0.5) this.ask(e.type, v.id, by, e, rep); return; }
      case 'GRABBED': this.feel(v, by, e.type); this.interrupt(v.id); if (this.rng.next() < 0.55) this.ask(e.type, v.id, by, e); return;
      case 'GRAB_REPEATED': this.feel(v, by, e.type); this.interrupt(v.id); this.ask(e.type, v.id, by, e, this.remember(v, e.type, by)); return;
      case 'KNOCKDOWN': this.feel(v, by, e.type); if (this.rng.next() < 0.3) this.ask(e.type, v.id, this.rng.next() < 0.5 || by === OPERATOR ? v.id : by, e); return;
      case 'TAUNT_HEARD': this.feel(v, by, e.type); this.ask(e.type, v.id, by, e, false, e.data.lineId?.split('#')[1], 1.5); return;
      case 'INJURED_RECOVERY': this.feel(v, by, e.type); this.ask(e.type, v.id, by, e, false, undefined, 2.5); return;
      default: return;
    }
  }

  /** Cut a speaker off mid-sentence. */
  private interrupt(speaker: ActorId, force = false) {
    const c = this.current; if (!c || c.speaker !== speaker || c.cut) return;
    // The big lines get finished. Only something bigger, or lights out, stops them.
    if (c.priority >= 8 && !force) return;
    const p = (this.sim.time - c.start) / (c.until - c.start); if ((p > 0.5 || p < 0.22) && !force) return;
    const words = c.text.split(' '), keep = Math.max(1, Math.floor(words.length * Math.min(0.85, p + 0.15)));
    if (keep >= words.length) return;
    c.text = words.slice(0, keep).join(' ').replace(/[.,!?;:]+$/, '') + '—'; c.cut = true; c.until = Math.min(c.until, this.sim.time + 0.7);
    this.onCaption?.(c);
  }
  /** Drop everything a fighter was saying or about to say. */
  private silence(id: ActorId) { this.queue = this.queue.filter((q) => q.speaker !== id); if (this.current?.speaker === id) { this.interrupt(id, true); this.current.until = Math.min(this.current.until, this.sim.time + 0.35); } }

  private facts(q: Request, n: Npc): Record<string, string | number | boolean | undefined> {
    const e = q.event, d = e?.data, about = this.sim.npc(q.trigger === 'KO' || q.trigger === 'DEATH' ? e!.victim : q.targetKind === 'rival' ? q.target : null);
    const prop = e?.type === 'PROP_HIT' ? (e.source === 'limb' ? d?.limb : e.source) : undefined;
    return { speakerAlive: n.alive, remainingArms: n.arms, remainingLegs: n.legs, lostPartKind: d?.lostPartKind, how: d?.how, ownLimb: !!d?.ownLimb, ahead: !!about && n.stamina > about.stamina + 15, behind: !!about && n.stamina < about.stamina - 15, repeat: q.repeat, onFloor: !n.upright, selfStarted: e?.type === 'FIGHT_ASSIGNED' && e.instigator !== OPERATOR, byOperator: e?.instigator === OPERATOR, rivalKnown: !!about, rivalProfile: about?.profile.id, rivalAlive: about?.alive, source: e?.source, rivalName: about?.name, rivalCalled: about?.profile.displayName, sameProfile: !!about && about.profile.id === n.profile.id, prop };
  }

  /** Reject contradictions first, then rank what is left. */
  select(q: Request): { line: Line; text: string; clip: string } | null {
    const n = this.sim.npc(q.speaker); if (!n || !n.conscious) return null;
    const facts = this.facts(q, n), anger = this.angerAt(n.id, q.target), band = Math.max(anger, 0);
    const rested = (l: Line, s: number) => this.sim.time - (this.used.get(`${n.id}:${l.id}`) ?? -999) > s;
    const ok = (l: Line, rest = TUNING.lineRest) => (l.intensity === 'medium' || this.opts.intensity === 'high') && band >= BAND[l.angerBand] && rested(l, rest) && Object.entries(l.prerequisites).every(([k, v]) => facts[k] === v);
    const bank = this.banks[n.profile.id] ?? [];
    let pool = bank.filter((l) => l.trigger === q.trigger && l.targetKind === q.targetKind && ok(l));
    // Out of fresh material: an old line is better than a wrong one, as long as it isn't a recent one.
    if (!pool.length) pool = bank.filter((l) => l.trigger === q.trigger && l.targetKind === q.targetKind && ok(l, TUNING.lineRestMin));
    // Self-started fights and severed-limb hits must use lines that admit it.
    if (facts.selfStarted) pool = pool.filter((l) => l.prerequisites.selfStarted);
    if (facts.ownLimb && pool.some((l) => l.prerequisites.ownLimb)) pool = pool.filter((l) => l.prerequisites.ownLimb);
    // How it came off matters. Being pulled apart by hand, or by a dog, gets its own complaint.
    if (q.trigger === 'LIMB_LOST' && pool.some((l) => l.prerequisites.source)) pool = pool.filter((l) => l.prerequisites.source);
    if (q.replyTo && pool.some((l) => l.replyTo === q.replyTo)) pool = pool.filter((l) => l.replyTo === q.replyTo); else pool = pool.filter((l) => !l.replyTo);
    if (!pool.length && (PRIORITY[q.trigger] ?? 0) >= 4 && q.trigger !== 'TAUNT_HEARD') pool = bank.filter((l) => l.trigger === 'NEUTRAL' && ok(l));
    if (!pool.length) return null;
    const w = pool.map((l) => l.weight * (l.prerequisites.repeat ? 2 : 1) * (l.intensity === 'high' ? 0.9 + anger / 80 : 1));
    let r = this.rng.next() * w.reduce((a, b) => a + b, 0), i = 0; while (i < pool.length - 1 && (r -= w[i]!) > 0) i++;
    const line = pool[i]!;
    const bind: Record<string, string | undefined> = { operator: this.opts.nickname || 'boss', rival: facts.rivalName as string | undefined, prop: facts.prop as string | undefined, limb: facts.lostPartKind as string | undefined };
    let missing = false; const text = line.text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => { const v = bind[k]; if (!v) missing = true; return v ?? ''; });
    return missing ? null : { line, text: text.charAt(0).toUpperCase() + text.slice(1), clip: voiceKey(spoken(line.text, { rival: facts.rivalCalled as string | undefined, prop: bind.prop, limb: bind.limb })) };
  }

  update(dt: number) {
    const t = this.sim.time;
    for (const n of this.sim.npcs) {
      const m = this.anger.get(n.id); if (m) for (const [k, v] of m) { const x = v - n.profile.anger.decayPerSecond * dt; if (x <= 0) m.delete(k); else m.set(k, x); }
      n.fury = n.rival ? this.angerAt(n.id, n.rival) / 100 : 0;
      n.speaking = this.current?.speaker === n.id && t < this.current.until;
    }
    this.grudges(t);
    if (this.current && t >= this.current.until) { this.lastEnd = this.current.until; this.current = null; }
    if (this.opts.intensity === 'off') { this.queue = []; return; }
    if (t > this.nextIdle) { this.nextIdle = t + this.rng.range(11, 19); const c = this.sim.npcs.filter((n) => n.conscious && !n.rival); if (!this.current && !this.queue.length && c.length) { const n = this.rng.pick(c); this.ask('IDLE', n.id, this.rng.next() < 0.75 ? OPERATOR : WORLD, null); } }
    // Nobody here fights in silence.
    if (!this.current && !this.queue.length && t - this.lastEnd > TUNING.chatter && t > this.nextChatter) {
      this.nextChatter = t + this.rng.range(1.2, 3); const f = this.sim.activeFights.length ? this.rng.pick(this.sim.activeFights) : null, pair = f && [this.sim.npc(f.a), this.sim.npc(f.b)].filter((n) => n?.conscious) as Npc[];
      if (pair?.length === 2) { pair.sort((a, b) => (this.lastBy.get(a.id) ?? -99) - (this.lastBy.get(b.id) ?? -99)); const n = pair[this.rng.next() < 0.75 ? 0 : 1]!; this.ask('CHATTER', n.id, this.rng.next() < 0.14 ? OPERATOR : n.rival ?? OPERATOR, null); }
    }
    this.queue = this.queue.filter((q) => t < q.expires && this.sim.npc(q.speaker)?.conscious);
    if (!this.queue.length) return;
    this.queue.sort((a, b) => b.priority - a.priority || a.expires - b.expires);
    for (const q of [...this.queue]) {
      const urgent = q.priority >= 7, reply = q.trigger === 'TAUNT_HEARD';
      if (this.current) { if (!(urgent && q.priority > this.current.priority && t - this.current.start > 0.8)) continue; if (this.current.speaker !== q.speaker) this.interrupt(this.current.speaker, true); this.current = null; this.lastEnd = t - TUNING.urgentGap; }
      if (t - this.lastEnd < (urgent || reply ? TUNING.urgentGap : TUNING.globalGap)) continue;
      if (q.priority < 8 && !reply && t - (this.lastBy.get(q.speaker) ?? -99) < (urgent ? TUNING.urgentSpeakerGap : TUNING.speakerGap)) continue;
      this.queue.splice(this.queue.indexOf(q), 1);
      const s = this.select(q); if (!s) continue;
      this.say(q, s.line, s.text, s.clip); return;
    }
  }
  private say(q: Request, line: Line, text: string, clip: string) {
    // A scream comes first. The caption stays up for as long as the line takes to say.
    const n = this.sim.npc(q.speaker)!, t = this.sim.time, lead = line.trigger === 'LIMB_LOST' || line.trigger === 'STEEL_SPLASH' ? 0.6 : line.trigger === 'STABBED' || line.trigger === 'DOG_BITE' ? 0.45 : 0, len = this.voices[n.profile.id]?.[clip]?.[2] ?? 0;
    const c: Caption = { key: ++this.keys, speaker: n.id, name: n.name, profileId: n.profile.id, text, targetKind: line.targetKind, target: q.target, lineId: line.id, trigger: line.trigger, start: t, until: t + lead + Math.max(1.3 + text.length * 0.042, len + 0.2), priority: q.priority, cut: false, clip, lead };
    this.current = c; this.history.push(c); if (this.history.length > 60) this.history.shift();
    this.lastBy.set(n.id, t); this.used.set(`${n.id}:${line.id}`, t);
    this.onCaption?.(c);
    // A jab at a rival can earn exactly one answer, then the pair cools off.
    const foe = line.targetKind === 'rival' ? this.sim.npc(q.target) : undefined;
    if (foe?.conscious && line.trigger !== 'TAUNT_HEARD') { const k = [n.id, foe.id].sort().join(); if (t - (this.pair.get(k) ?? -99) > TUNING.replyCooldown) { this.pair.set(k, t); this.sim.emit('TAUNT_HEARD', n.id, foe.id, 'voice', { lineId: `${line.id}#${line.replyTag ?? ''}` }); } }
  }

  /** Enough resentment and nobody has to press Fight. */
  private grudges(t: number) {
    if (t < this.nextGrudge) return; this.nextGrudge = t + 1;
    for (const n of this.sim.npcs) {
      if (!n.conscious || !n.upright || n.rival || n.state === 'celebrate') continue;
      const p = [...(this.anger.get(n.id) ?? [])].filter(([k]) => k !== OPERATOR).sort((a, b) => b[1] - a[1])[0];
      const foe = p && p[1] >= 55 ? this.sim.npc(p[0]) : undefined;
      if (foe?.conscious && foe.upright && !foe.rival) { this.sim.startFight(n, foe, n.id); this.nextGrudge = t + 8; return; }
    }
  }
}
