# Astra release candidate review

**Verdict: Hold release.** The physics fixes are substantial, but several acceptance criteria still fail on identifiable code paths.

**15 findings — 0 critical, 6 high, 7 medium, 2 low.**

I reviewed the supplied export read-only. I used the supplied test results and performance reports without rerunning the suite. No files were changed.

## Critical

None identified.

## High

### H1. A crawling fighter cannot complete a swipe

`src/sim/npc.ts:511,523–526` · `tests/sim.test.ts:81–84`

`swipe` is calculated before the NPC creates its new crawl attack. On the initiating tick it is therefore falsy. The subsequent `!swipe` branch immediately emits `ATTACK_WHIFF`, clears the move and starts its cooldown.

Every newly initiated crawl swipe follows this path. The regression test actually uses `gutshot`, so it misses this failure.

**Fix:** Create the move before calculating its active window. Test a successful crawl strike and a second strike interrupted by severing its selected arm.

### H2. Operator-held objects and bodies can lose operator attribution

`src/sim/sim.ts:294–295,313–314,381–387,398` · `src/sim/npc.ts:95,550–551`

A held prop receives operator influence when grabbed, but that influence expires after six seconds. A fighter swung into someone can similarly lose operator attribution after five seconds. Grabbing an already unconscious or dead fighter does not assign operator influence at all.

The operator can consequently use a corpse or long-held object as a weapon and have the impact credited to the world, the corpse or a previous attacker.

**Fix:** Give an active operator grab precedence over historical influence. Record physical operator influence independently of consciousness, while keeping speech and voluntary actions gated.

### H3. Reassigning opponents leaves an untracked fighter attacking

`src/sim/sim.ts:178–195` · `src/sim/npc.ts:141,209–230`

Starting A versus C while A is fighting B marks the A–B fight over and overwrites A's rival. B still targets A. The NPC decision loop continues attacking because A remains alive.

Breaking up A versus C does not clear B's stale rivalry. The fight controls and actual combat can disagree indefinitely.

**Fix:** Retire both participants' reciprocal assignments, grips and pending attacks when replacing a fight. Add a three-fighter reassignment and breakup regression.

### H4. A structurally incompatible close-up can break the render loop

`src/render/fighter.ts:15–19,44,67–78,97,120,147–150`

The importer validates names only. A valid GLB with named part groups containing child meshes can pass validation, but `paint()` assumes the mapped node itself has geometry. An unlit material can similarly reach the unconditional `emissive.setRGB()` call.

Close-up construction and stain replay occur outside the loading promise's error handler. An exception there can leave partially installed geometry and repeatedly interrupt rendering.

This is particularly relevant to future photo-based exports containing multiple material primitives.

**Fix:** Validate or normalize the actual node and material structure. Construct optional levels transactionally, dispose failed instances and retain the existing fight level. Test grouped, multi-primitive and unsupported-material exports.

### H5. An update in another tab can interrupt an active match

`src/app/pwa.ts:6–10` · `src/app/sw.js:4–6`

A newly opened tab automatically applies a waiting update before its workshop starts. The worker calls `skipWaiting()` and claims clients. Every previously controlled tab then reloads on `controllerchange`, including tabs running active fights.

The safe-point decision is local to one tab, while activation affects the entire registration.

**Fix:** Coordinate readiness across controlled clients or defer activation until existing clients close. Never force an active match to reload without that client's consent. Add a two-tab update regression.

### H6. First-load completion does not guarantee offline readiness

`src/main.ts:35–36` · `src/app/pwa.ts:8–11` · `src/app/sw.js:3` · `tests/browser/offline.mjs:11–12`

The workshop becomes available immediately after initiating registration. The entire core precache can still be downloading, and registration errors are silently discarded.

A player can successfully launch, immediately close the game and subsequently fail to reopen offline. The browser test explicitly waits for service-worker readiness and cache population, masking that interval.

**Fix:** Start registration earlier, expose offline readiness and handle installation failures with retry. Verify reopening after the first playable launch under a constrained connection.

## Medium

### M1. Fight requires two taps from launch

`src/main.ts:35–36` · `src/app/game.ts:51` · `tests/browser/touch.mjs:5` · `tests/browser/mouse.mjs:2–4`

The first interaction opens the workshop. The second starts combat. The touch test explicitly accepts two taps, while the mouse test describes the second click as one click from launch.

**Fix:** Make Fight available directly on the launch screen, using that gesture to unlock audio, enter the workshop and assign the initial fight. Test from the untouched launch screen.

### M2. Detached pieces cannot independently qualify for close-up detail

`src/render/stage.ts:89–92` · `src/render/fighter.ts:85–95` · `tests/browser/lod.mjs:14`

Close-up eligibility is awarded to one fighter based exclusively on chest size. Detached parts receive the same eligibility flag as their former owner.

A severed arm held directly in front of the camera cannot enter close-up if another fighter's chest wins that comparison. The existing independence test covers fight-to-far switching only.

**Fix:** Include detached pieces in close-up candidate selection using their own projected bounds. Apply the rendering budget across those candidates.

### M3. A model without a far level can retain close-up geometry at far distance

`src/render/fighter.ts:36–38,85–95`

The contract allows an absent far tree. However, `pick()` can return `far` even when that level does not exist. The subsequent level assignment is skipped.

A part moving directly from close-up to far can keep its close-up mesh visible while the reported body level becomes `far`.

**Fix:** Resolve unavailable levels to `fight` before updating either logical or visible LOD state. Test a fight-only GLB through all distance transitions.

### M4. Multi-touch gestures can accidentally operate the saw

`src/ui/input.ts:35,51–53,59`

When a second pointer arrives, existing pointers switch to orbit mode but retain their original hit and `moved` flag. Pointer-up still permits a tap in orbit mode.

A stationary first finger over a limb, followed by a short two-finger gesture, can therefore trigger a saw cut on release.

**Fix:** Permanently suppress tap eligibility for every pointer participating in a multi-touch gesture, including the original pointer. Test a stationary first finger with movement confined to the second.

### M5. A grab on a detached child segment attaches to the wrong body

`src/ui/input.ts:26–28,40–45` · `src/sim/sim.ts:256–258,281–293,341–343`

The collider ownership map preserves the contacting segment for detached pieces, but input reduces that information to the loose item. Grabbing a detached forearm belonging to a whole arm creates the joint against the upper arm's rigid body.

The resulting anchor follows the wrong segment as the elbow bends. Cutting a grabbed arm also recreates the grip at the root's centre.

**Fix:** Carry the contacted rigid body and local contact point through picking, grip creation, leash tracking and detachment transfer.

### M6. Limb dialogue can name the wrong detached piece

`src/sim/sim.ts:390` · `src/dialogue/director.ts:127–129`

A limb impact records whether the limb belongs to the victim, but omits its identity and anatomical kind. The director determines whether to say arm or leg by searching for the first influenced loose limb.

With an arm and a leg in play, a leg strike can produce dialogue about an arm.

**Fix:** Record the actual item ID, owner and limb kind in `PROP_HIT`. Resolve dialogue entirely from those event facts.

### M7. An old successful strike can satisfy a new injury recovery

`src/sim/npc.ts:87,100–105,258,531–535`

`moveHit` survives several paths that clear `move`. A fighter who successfully hit someone before losing a leg can enter crawl with that flag still true.

The injury logic accepts it as an attack recovery even if no attack occurred after detachment. The pending record still prevents duplicate recovery events, but the first event can describe a recovery that never happened.

**Fix:** Clear stale hit state on injury or associate successful hits with their simulation tick and require a hit after the relevant detach sequence.

## Low

### L1. Frame-loss telemetry undercounts long stalls

`src/app/game.ts:88–95` · `tests/browser/perf.mjs:11–13`

The frame loop clamps elapsed time to 100 ms before calculating dropped ticks. A 500 ms stall at normal speed represents approximately 30 ticks, but only six enter the accumulator. After four simulated ticks, roughly two are reported dropped and the other 24 disappear from telemetry.

The fixed physics timestep itself remains intact.

**Fix:** Account separately for elapsed time discarded by the clamp and ticks discarded by the catch-up limit. Add a synthetic long-frame regression.

### L2. The private-asset audit cannot establish that embedded references are absent

`scripts/audit-build.mjs:5–7` · `docs/asset-contract.md` — Private references

The audit checks approved filenames and a short list of text patterns. An approved GLB can still contain embedded reference imagery or metadata containing paths outside those patterns.

I found no evidence that the current placeholders contain private material. The issue is the audit's coverage when photo-based fighters arrive.

**Fix:** Inspect GLB JSON, metadata and embedded image inventories during export. Require approved texture provenance and reject unintended external resource URIs.

## Earlier spike findings

| Previous finding | Current assessment |
|---|---|
| H1 — hinge overshoot | Improved. Reported maximum now 6.1°. |
| H2 — anchor separation | Improved. Throw maximum now 35.01 mm, with isolated excursions. |
| H3 — detached motors reactivate | Fixed in `ragdoll.ts:132`. |
| H4 — grabbed limb retains old constraint | Original constraint replaced. Segment selection remains incomplete, see M5. |
| H5 — severed arm strikes | Selected-side validation fixed. Crawl initiation fails separately, see H1. |
| H6 — escaped limb rescues owner | Fixed in `sim.ts:422–425`. |
| M1 — collision restoration | Improved with actual collider penetration checks. |
| M2 — NPC takes operator-held item | Fixed by fetch-time revalidation in `npc.ts:262`. |
| M3 — wrong detached impact velocity | Partially fixed. Contacting segment linear velocity is used. Angular contact-point velocity remains unaccounted for. |
| M4 — unexplained timing stall | Improved reporting and measured results. |
| L1 — missing ball-limit measurements | Fixed. Throw scenario still records up to 15° excess. |
| L2 — incomplete detach coverage | Improved, including passive motor and collision restoration tests. |

The current physics report shows meaningful progress. It still records transient joint-limit and separation excursions, so I would retain those measurements as regression baselines.

## Acceptance summary

| Criterion | Assessment |
|---|---|
| Funny interaction within 60 seconds | Supported by supplied desktop results |
| One-tap Fight from launch | **Fail** |
| Correct instigator across instances and ownership changes | **Fail** |
| Dead and unconscious speech and autonomous behavior | No new direct autonomous action path identified |
| At most one recovery per detach | Supported, with incorrect recovery eligibility in M7 |
| Render-independent physics tick and injury rules | Pass on inspected paths |
| LOD, caps and detach consistency | **Partial** |
| Missing or failed close-up fallback | **Partial** |
| Offline after first load | **Partial** |
| Safe service-worker updates | **Fail** |
| Touch cancellation and interruption handling | **Partial** |
| Repeated reset resource cleanup | Supported by inspected cleanup and supplied tests |
| Build privacy | Current assets appear consistent with policy. Audit coverage remains incomplete. |
| Physical phone and Safari performance | Unverified |

**Recommended fix order:** H1–H3 for combat correctness, H4 for importer reliability, H5–H6 for offline release behavior, then the interaction and detail-level findings.

The supplied Intel HD 5500 results are encouraging. They do not establish physical Android or iPhone readiness.

**No files changed.**

---

# Claude's response

Every finding was checked against the code before anything changed.

| Finding | Result | Regression |
|---|---|---|
| H1 crawl swipe | Confirmed and fixed | `tests/release-review.test.ts` |
| H2 operator attribution | Confirmed and fixed, bodies and held props included | `tests/release-review.test.ts` |
| H3 stale opponents | Confirmed and fixed with `Npc.standDown()` | `tests/release-review.test.ts` |
| H4 importer | Confirmed and fixed: grouped and unlit exports work, unusable close-ups are dropped | `tests/browser/lod.mjs` |
| H5 update in another tab | Confirmed and fixed: a version only takes over when one copy is open | `tests/browser/update.mjs` |
| H6 offline readiness | Confirmed and fixed: status on the start screen, retries | `tests/browser/update.mjs`, `offline.mjs` |
| M1 one-tap Fight | Not changed. The owner's spec allows two taps. The request wrongly said one | |
| M2 close-up for loose limbs | Confirmed and fixed | `tests/browser/lod.mjs` |
| M3 missing far level | Confirmed and fixed | `tests/browser/lod.mjs` |
| M4 two-finger saw | Confirmed and fixed | `tests/browser/touch.mjs` |
| M5 grab on a loose forearm | Confirmed and fixed | `tests/release-review.test.ts` |
| M6 wrong limb named | Confirmed and fixed | `tests/release-review.test.ts` |
| M7 stale hit counted as recovery | Confirmed and fixed | `tests/release-review.test.ts` |
| L1 lost-time count | Confirmed and fixed. No dedicated test | |
| L2 GLB audit | Confirmed and fixed: `scripts/audit-build.mjs` reads inside each model | run on every build audit |

Also fixed while checking: idle fighters slid backwards by almost a metre. Astra has not reviewed these fixes. The spike note about angular contact velocity (M3) is still open.
