# Astra review — Dume ragdoll spike

**Verdict: Not ready to accept.** The spike demonstrates viable standing physics and typical four-fighter performance, but joint stability, detached-limb control and several ownership transitions still fail the acceptance criteria.

**12 findings — 0 critical, 6 high, 4 medium, 2 low.**

I reviewed the supplied source, tests, spike script and report read-only. The workspace has no Git metadata, so I could not independently confirm the branch or HEAD. I used the supplied verification results without rerunning the suite.

## High

### H1. Hinges exceed their authored limits substantially
`reports/physics-spike.txt:28,37` · `src/sim/ragdoll.ts:81–82`

The two-fighter run records **20.8°** of hinge overshoot. The four-fighter run reaches **22.5°**. These are measured violations of the joint-limit criterion.

**Fix:** Identify the offending joint and tick, evaluate additional physics substeps or solver iterations, and enforce a maximum overshoot regression threshold.

### H2. Joint anchors separate significantly under impact
`reports/physics-spike.txt:27,36,46,54` · `src/sim/ragdoll.ts:191–194`

Maximum measured separation reaches 50.56 mm fighting, 60.38 mm with four fighters, 43.14 mm after detachment and **107.20 mm throwing**. The throw exceeds 20 mm on 15 sampled frames.

**Fix:** Record the worst joint and consecutive violation duration. Tune substeps, constraint solving and applied loads against explicit maximum-gap requirements.

### H3. Detached elbows and knees regain active motors
`src/sim/ragdoll.ts:130–148,168–172` · `src/sim/npc.ts:439,514,527`

Detach configures the retained hinge as limp but leaves it in `joints`. The next `drive()` processes every joint and restores powered stiffness and torque. A severed leg can even receive the owner's crawling knee targets.

**Fix:** Exclude joints belonging to detached subtrees from active motor updates. Retain their physical constraints and passive damping. Test the retained hinge over multiple subsequent ticks.

### H4. Cutting a grabbed limb retains the original grab constraint
`src/sim/sim.ts:256,287–291,338–340`

Detach transfers the grab record to the loose item without removing the original joint or anchor. Its motor remains sized for the whole fighter. When a grabbed forearm is detached at the shoulder, the leash calculation also switches to the upper arm while the joint remains attached to the forearm.

**Fix:** Release the grab when its targeted part leaves the fighter. If continuous holding becomes intentional, recreate the constraint against the correct segment using detached mass and local coordinates.

### H5. A crawling fighter can strike with a severed arm
`src/sim/npc.ts:100,192,299–303,520–523`

`moveAvailable()` checks whether *any* arm remains. During a crawl swipe, cutting the selected arm while leaving the opposite arm intact preserves the move. `strikeTip()` subsequently reads the detached forearm, allowing a remote hit credited to its former owner.

**Fix:** Validate the selected side when processing limb loss and immediately before resolving a strike. Cancel invalid attacks and clear their hit state.

### H6. Escaped detached pieces can repeatedly rescue their former owner
`src/sim/sim.ts:415–427`

The escape guard checks every enabled body, including detached pieces. If a loose arm escapes horizontally above ground, rescue skips that arm but relocates or knocks down its former owner. The escaped arm remains eligible to trigger another rescue next tick.

**Fix:** Restrict fighter rescue to attached bodies. Handle detached subtrees independently through loose-item cleanup or relocation.

## Medium

### M1. Collision restoration can remain suppressed indefinitely
`src/sim/ragdoll.ts:174,179–186`

Restoration requires every detached segment's center to clear every attached part by `0.55 * scale`. Physically separated shapes can remain closer than this indefinitely. The timeout merely extends itself by another 60 ticks.

**Fix:** Use actual collider separation with a small clearance margin. Restore eligible collision pairs and test a severed limb resting beside its owner.

### M2. An NPC can acquire an operator-held item
`src/sim/sim.ts:149–156,279–283` · `src/sim/npc.ts:257–263`

Throwable selection excludes operator grabs, but the subsequent fetch state does not recheck them. The operator can grab an item during pursuit, after which the NPC creates a second constraint and overwrites its influence.

**Fix:** Revalidate exclusive ownership immediately before `takeGrip()`. Cancel the fetch if the item is currently grabbed.

### M3. Detached subtree impacts use the wrong segment's velocity
`src/sim/sim.ts:252,333,358,371–385`

A whole detached arm registers both segments under one loose item. Contact processing uses only the root body's linear velocity. A rapidly swinging forearm attached to a nearly stationary upper arm can therefore miss the damage threshold, while the reverse can produce excessive damage.

**Fix:** Preserve the contacting collider or segment identity through event processing. Calculate relative velocity at the contact point, including angular motion.

### M4. Four-fighter timing has an unexplained 375 ms stall
`reports/physics-spike.txt:38` · `scripts/spike.ts:17–19` · `src/sim/sim.ts:55–56,330–345`

The fixed timestep is correctly configured. Four fighters achieve a good 4.18 ms p95, but the maximum **375.08 ms** consumes approximately 22.5 frame budgets at 60 Hz. The report provides insufficient information to distinguish initialization, garbage collection or simulation workload.

**Fix:** Separate cold-start and warmed-up measurements. Record p99, worst tick, consecutive budget misses and timings for NPC updates, Rapier, contacts and guard processing.

## Low

### L1. The spike does not measure ball-joint limit violations
`scripts/spike.ts:24–27` · `tests/rapier-contract.test.ts:18–25`

The spike measures hinge overshoot but records ball-joint target error only during idle and approach. The isolated Rapier contract test covers one impulse direction. Neither establishes ball-joint compliance during fights, detachments or throws.

**Fix:** Measure per-axis ball-limit excess for every live joint across all scenarios and assert the resulting maxima.

### L2. Detachment continuity tests cover only the root body
`tests/sim.test.ts:28–45`

The seam tests compare root translation, linear velocity and angular velocity. They omit rotation and the retained descendant's complete state. The whole-arm test checks elbow existence without checking subsequent passive behavior.

**Fix:** Snapshot translation, quaternion, linear velocity and angular velocity for every subtree member before and after detachment. Add subsequent-tick checks for passive hinge behavior and collision restoration.

## Acceptance summary

| Criterion | Assessment |
|---|---|
| Joint stability and limits | **Fail** — measured violations |
| Idempotent seam transitions | Pass on inspected paths |
| Subtree motion continuity | Implementation looks sound at transition, incomplete coverage |
| Retained elbow behavior | **Fail** — active motors resume |
| Grip and grab cleanup | **Fail** |
| Collision restoration | **Fail** — potentially indefinite suppression |
| Event attribution | Partial — duplicate identity works on tested path, ownership edge cases remain |
| Dead-state behavior | No direct autonomous command path found |
| Reset counts | Pass on inspected implementation and supplied tests |
| Fixed 60 Hz simulation | Pass |
| Bounded four-fighter cost | Unverified — significant timing outlier |

**Recommended fix order:** H3–H6 first, then H1–H2 alongside the timing instrumentation. Resolve the ownership and detached-body defects before treating another physics benchmark as representative.

No files changed.