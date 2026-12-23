# Dume — 12 ways to make the carnage funnier

Ranked by expected laughs or shock per line of code. The biggest opportunity is **giving fighters terrible judgment and letting the physics deliver the punchline.** Dume already has most of the machinery.

## 1. Return to sender
**NPC · Severed limbs**

An NPC deliberately retrieves its opponent’s severed arm and throws it back at their face.

- **Comedy** — Lose arm → opponent helpfully retrieves it → get punched by your own hand. Len says, “That was still under warranty.”
- **Hook** — `Sim.nearestThrowable()`, `Sim.launch()`, `PROP_HIT` with `ownLimb`. Add rival-targeted lines in `dialogue-source.mjs`.
- **Start** — Prefer rival-owned limbs within 2.6 m, 70% selection chance, aim at head.
- **Risk** — Low. Existing throwable physics.
- **Test** — Seeded fight with a can and rival arm nearby. Assert selection, ownership and impact attribution.

## 2. The detachable shin
**New injury**

An exceptionally good sweep sends the opponent’s lower leg cartwheeling across the room.

- **Comedy** — Routine low kick → spectacular separation → opponent tries to continue walking.
- **Hook** — `Sim.resolveStrike()` after `impact()`, then `Sim.detach()` at the corresponding knee.
- **Start** — Sweep striking a shin, power ≥1.15, 25% chance. Add 5 N·s outward impulse.
- **Risk** — Low. Reuses existing detachment and recovery.
- **Test** — Force qualifying and ordinary sweeps. Assert exactly one `LIMB_LOST`, correct side and reduced move availability.

## 3. The victory sprinkler
**NPC · Gore**

A one-armed winner enthusiastically waves their bleeding stump over the defeated opponent.

- **Comedy** — Triumphant pose → rhythmic arterial spray → immaculate victory speech. Mara says, “Right. Who’s closing tonight?”
- **Hook** — `Npc.pose()` celebration branch and `Stage.bleed()`.
- **Start** — Three emphatic swings over 2.6 seconds, three synchronized spray pulses at power 1.2.
- **Risk** — Low. Use existing particle budgets and surviving upper-arm motors.
- **Test** — Advance an elbow-detached celebrating NPC. Inspect pose targets and count pulses with a mocked gore sink.

## 4. Still talking?
**Voice · Gore**

A sufficiently hard punch cuts a boast off mid-word with a wet crunch.

- **Comedy** — Vic begins “Nobody interrupts the great—” → impact → silence, followed by a tiny drip.
- **Hook** — `Director.hear()` already interrupts `HIT` above 9.5 strength. Connect `Director.interrupt()` to voice playback cancellation.
- **Start** — 35 ms audio fade, crunch immediately, drip 0.4 seconds later.
- **Risk** — Very low. Reuse the local SFX atlas.
- **Test** — Fake audio clock, inject weak and strong hits, verify cancellation timing and no overlapping speech.

## 5. The windmill of regret
**NPC**

A furious fighter who misses a haymaker immediately commits to another, even worse haymaker.

- **Comedy** — Huge miss → wounded pride → second miss → faceplant.
- **Hook** — `Npc.think()` strike completion, `Npc.beginMove()`, existing whiff balance penalty.
- **Start** — Fury ≥0.65, 55% retry chance, 0.22-second delay, maximum one retry, additional 0.25 balance loss.
- **Risk** — Low. Prevent infinite retries and recheck arm availability.
- **Test** — Move rival out of range during windup. Assert two whiffs maximum and increased knockdown frequency.

## 6. Percussive disassembly
**New injury**

A crushing crate hit knocks an arm clean off at the elbow.

- **Comedy** — Fighter raises guard → crate lands → guard continues across the room independently.
- **Hook** — `Sim.looseHit()` when `item.kind === 'crate'` and contact is a forearm, then `Sim.detach()`.
- **Start** — Impact energy ≥95, 40% chance, one separation per crate per second.
- **Risk** — Low–medium. Defer detachment until contact processing finishes.
- **Test** — Launch identical crates just below and above threshold. Verify seam, original thrower attribution and no duplicate losses.

## 7. The replacement weapon
**NPC · Severed limbs**

A fighter picks up an opponent’s severed leg and uses it as a club.

- **Comedy** — Opponent loses kicking ability → rival borrows it → opponent gets kicked anyway.
- **Hook** — `Npc.takeGrip()`, `Npc.think()` throwing branch, `Npc.pose()` and `Sim.looseHit()`.
- **Start** — Rival leg, target within 1.5 m, 0.55-second overhead swing, release after 0.3 seconds of follow-through.
- **Risk** — Medium. Held ragdolls can destabilize joints. Limit motor gain and let actual contact determine damage.
- **Test** — Run 100 seeded swings. Check grip release, finite velocities, hit attribution and rescue count.

## 8. The ketchup counterpunch
**Gore**

A heavy headshot sprays blood backwards into the attacker’s smug face.

- **Comedy** — Perfect punch → attacker admires handiwork → attacker looks considerably worse than victim.
- **Hook** — `Stage.effects()` blood branch, `Stage.splash()` and fighter-view `stain()`.
- **Start** — Head hits above power 1.15, reverse spray at 0.55 power, stain nearest attacker within 1.3 m.
- **Risk** — Low. Restrict additional stain queries to qualifying hits.
- **Test** — Feed synthetic blood effects into mocked views. Verify direction, distance cutoff and unchanged simulation state.

## 9. The emergency forehead
**NPC**

After losing their last arm, a fighter immediately becomes an aggressively committed human battering ram.

- **Comedy** — Apparently helpless → ominous pause → full-speed forehead delivery.
- **Hook** — `Npc.limbLost()`, `Npc.chooseMove()`, existing `headbutt` and `check`.
- **Start** — First three eligible attacks weighted 75% headbutt, 25% check. Approach speed ×1.2 for four seconds when standing.
- **Risk** — Low. Preserve existing crawl and get-up restrictions.
- **Test** — Remove both arms. Verify legal attacks, movement limits and recovery transitions.

## 10. The industrial pancake
**New injury**

Throwing one fighter onto another crushes the unfortunate fighter underneath.

- **Comedy** — Player throws heavyweight → innocent spectator catches them → two bodies bounce apart in a red fountain.
- **Hook** — `Sim.bodyHit()` and `Npc.impact()`.
- **Start** — Downward speed >5.5 m/s, torso landing on torso, additional 12 damage and 0.65 balance loss to receiver. Landing fighter takes 5 damage.
- **Risk** — Medium. Reuse existing one-second contact deduplication. Avoid additional downward impulses.
- **Test** — Drop a ragdoll onto standing and prone targets. Assert one bonus impact and correct thrower blame.

## 11. The world's worst referee
**NPC · Voice**

An idle spectator declares a winner prematurely and gets dragged into the fight.

- **Comedy** — Fighter falls → spectator starts counting → fighter gets up and absolutely decks the referee.
- **Hook** — `KNOCKDOWN`, `RECOVERED`, `Director.hear()`, `Director.grudges()`, `Sim.startFight()`.
- **Start** — 20% chance, spectator within 3 m, “One! Two! Oh, shit.” Add 60 anger toward spectator upon recovery. Respect existing fight availability.
- **Risk** — Low. Limit to one pending count and one incident per 20 seconds.
- **Test** — Script three NPCs through knockdown and recovery. Check anger, eventual legal pairing and cancellation on KO.

## 12. The bloody autograph
**Gore**

A fighter sliding across the floor leaves an enormous, humiliating blood streak punctuated by little bouncing splats.

- **Comedy** — Massive launch → long silent skid → final pathetic squeak and puddle.
- **Hook** — `Stage.bleed()`, `Gore.smear()`, `Gore.pool()` and `Gore.splat()`.
- **Start** — Bleeding fighter below 0.35 m, horizontal speed >2 m/s, one smear per 0.18 m, width 0.22 m, final pool radius 0.35 m.
- **Risk** — Low. Extra gore tier only, maximum 12 decals per skid.
- **Test** — Replay sampled positions through a mocked decal sink. Assert spacing, cap and termination.

---

## Build first

| Order | Feature | Why |
|---|---|---|
| 1 | Return to sender | Existing ownership, throwing and dialogue systems make this unusually cheap. |
| 2 | Detachable shin | Makes ordinary combat capable of producing spectacular surprises. |
| 3 | Victory sprinkler | Gives the aftermath its own punchline. |

**For the three new fighters**, give one a compulsive double-haymaker habit, one a preference for improvised limb weapons, and one a tendency to referee. Those differences should be recognizable even with audio muted.

**Rejected — explosive corpses on every KO.** Funny once, then predictable. It also destroys the awkward aftermath where ragdoll comedy thrives.

**Implementation guardrails:** Keep AI decisions disabled for directly controlled fighters. Use seeded simulation randomness for injuries and behaviour, and renderer-only randomness for decoration. Extend `Sim.detach()` to preserve non-saw injury sources. Bundle voice clips locally. Across all twelve ideas, compare seeded `Sim.logical()` results with rendering disabled and at every quality tier.

Read-only review. No files changed or tests executed. The thresholds are proposed starting values.