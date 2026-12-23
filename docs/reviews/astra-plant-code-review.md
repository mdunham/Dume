Read-only review. I traced the code and tests without running the simulation. Findings marked **verified** follow directly from the code. **Likely** findings depend on Rapier’s physical response.

1. **Fighters can permanently stop before reaching the stairs.**  
   `src/sim/npc.ts:313–317`, `src/sim/arena.ts:60` — **Verified.** A fighter at `(0, -1.58)` pursuing someone on the gallery gets waypoint `(0, -1.1)`. Its distance is 0.48, so `lost` becomes true and movement stops. The fighter never crosses the `-1.55` routing threshold.  
   **Fix:** Apply `lost` only to terminal waiting positions beside inaccessible machinery, never intermediate waypoints.

2. **The route can lead directly through a press.**  
   `src/sim/arena.ts:60,64` — **Verified route error, likely physical blockage.** From `(8.8, 5.6)` toward the east gallery, `lined` is false and the route selects `(8, -1.1)`. That segment crosses the east press. The press avoidance branch never runs because the gallery branch returns first. A fighter or dog can keep pushing against the machine.  
   **Fix:** Check the segment to the selected waypoint against expanded press bounds and insert an inside-corner waypoint before returning it.

3. **Opposite-stair pursuit can reverse repeatedly at the stair entrance.**  
   `src/sim/arena.ts:56–60` — **Likely.** An actor descending the east stair toward someone on the west stair is directed toward the east toe. Immediately after leaving the ramp, the destination forces selection of the west stair. While `z < -1.55`, the actor is redirected toward `(5.8, -1.1)`. Any drift back onto the east ramp reverses the steering again. This particularly affects slow crawlers and the dog.  
   **Fix:** Keep the current exit waypoint until the actor clears the stair toe by a small margin.

4. **A second throw into steel credits the previous thrower.**  
   `src/sim/sim.ts:532–540` — **Verified.** Fighter A throws B into steel. Three seconds later the operator grabs B and throws them back in. `again` preserves A’s `scaldBy`, despite the newer operator influence. The splash, damage and possible dismemberment all credit A.  
   **Fix:** Preserve attribution across repeat splashes only when no newer external influence or active grab supersedes it.

5. **Holding a fighter submerged produces unlimited repeat burns.**  
   `src/sim/sim.ts:532–540` — **Verified.** Hold a fighter by the pelvis below the steel surface. The grab suppresses ejection but leaves the 0.9-second damage, splash and detachment cycle active. Even after death, repeated splash events continue while submerged.  
   **Fix:** Track continuous immersion separately from the cooldown. Stop repeat effects on held corpses and trigger ejection when the grab is released.

6. **A fighter on a machine can remain unreachable indefinitely.**  
   `src/sim/arena.ts:47–50`, `src/sim/npc.ts:315–317` — **Verified.** Put a stationary opponent at `(9, 2.7)` on the east press. Their pursuer stops near `(7.3, 2.7)`, leaving at least 1.7 horizontal units and 1.65 vertical units between them. The attack branch rejects that distance indefinitely.  
   **Fix:** Add an unreachable-target timeout followed by a ranged attack, another target or an explicit disengagement.

7. **A grabbed loose object is completely immune to steel.**  
   `src/sim/sim.ts:542–549` — **Verified.** Drag a knife or severed limb into the trough and keep holding it. The initial steel check excludes grabbed items, and grabbing an already heated item clears its timer. It can stay submerged indefinitely.  
   **Fix:** Continue tracking heat while grabbed. Release the grab through the existing `dropLoose()` cleanup when consumption is due.

8. **The dog can deliberately back into the trough.**  
   `src/sim/dog.ts:86,113` — **Verified steering error.** At `(0, 5.8)` facing a fighter at `(0, 4.8)`, the dog’s `back` state requests positive Z velocity of 1.8 for up to 0.8 seconds. This bypasses `avoidSteel` and directs it over the kerb.  
   **Fix:** Apply `avoidSteel` to voluntary backing movement as well as chase movement.

9. **The camera hides the south wall while still well inside the arena.**  
   `src/render/stage.ts:176` — **Verified.** At camera position `(0, 3, 7.5)` looking north, the south wall disappears even though it is at `z = 9.5`, behind the camera. The other walls use a 0.3-unit margin, while this one uses 2.1 units.  
   **Fix:** Use `cam.z < 9.2` for the south wall and handle foreground machinery separately through the screen intersection checks.

10. **The crawl test can pass without completing a staircase.**  
    `tests/plant.test.ts:39` — **Verified.** The test succeeds at `groundY > 0.7`, less than one-third of the 2.2-unit climb. A crawler that subsequently stalls, slides backward or oscillates still passes.  
    **Fix:** Require reaching the gallery with `groundY > 2.15` and `z < -7`, then remaining there or approaching the opponent.

I found no confirmed freed-Rapier-handle access or NaN path in the reviewed steel cleanup. Detached limbs are disabled while their owner remains alive in the simulation, and the fetch path checks loose-item membership before reading the body.