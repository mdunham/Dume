## Findings

Read-only static review. No files changed. Confidence reflects the code paths traced, without runtime reproduction.

1. **Rendering feeds back into physics.** `src/render/stage.ts:184`, `src/sim/sim.ts:427–431`, `src/sim/npc.ts:308–309,645–648`  
   Every rendered frame writes the animated camera position into `sim.operatorAt`. Idle fighters physically turn toward it, and neck motors follow it. Different rendering rates, camera shake and framing therefore produce different physics inputs for the same simulation steps.  
   **Confidence: High.** Keep the simulation's operator target independent of rendered camera effects and update it at a fixed simulation cadence.

2. **Reduced-motion players inherit a running simulation from the title.** `src/main.ts:38,44`, `src/app/game.ts:83,137–144`  
   Enable reduced motion, leave the title open, then clock in. The frame loop still advances physics and dialogue, but `attract()` is skipped and `begin()` only resets when `show` exists. Players inherit elapsed time, fighter state and dialogue history.  
   **Confidence: High.** Stop simulation stepping before play when attract mode is inactive, and reset unconditionally on first entry.

3. **An interrupted offline installation can be reported as successful.** `src/app/pwa.ts:16–24`, `src/app/sw.js:3,13–14`  
   If the browser evicts Cache Storage while retaining the worker registration, reopening online reports “Saved” because `r.active` exists. The worker fetches missing core assets without putting them back. The next offline launch can fail indefinitely.  
   **Confidence: High.** Verify the current core cache before reporting success and repair missing entries on an online launch.

4. **The supposedly silent title can start playing fight sounds.** `src/main.ts:40–41`, `src/app/game.ts:33,35,64`, `src/ui/audio.ts:12–18`  
   Tap anywhere outside Clock in with sound enabled. The global pointer handler unlocks audio, while attract events still reach impact, voice and wet-effect playback. Clocking in also only hushes speech, so scheduled effects can overlap the new game.  
   **Confidence: High.** Gate audio unlock and gameplay sound dispatch on `running`, leaving the Clock in handler responsible for initial unlock.

5. **The camera can lose fighters on narrow phones.** `src/render/stage.ts:174`  
   Separate two conscious fighters across the arena in portrait orientation. The calculated framing distance is capped at 14 metres. At a 9:19.5 aspect ratio and 56° vertical FOV, that covers only about 6.9 metres horizontally, even before framing margins. Fighters farther apart cannot both remain visible.  
   **Confidence: High.** Derive the maximum distance or FOV from the required projected bounds, with an explicit fallback for portrait screens.

6. **Hit-stop lasts longer at low frame rates.** `src/render/camera.ts:28,44`, `src/app/game.ts:138–141`  
   A maximum-strength hit requests 85 ms of hit-stop. At 15 FPS, two complete frames run at 4% speed, consuming roughly 133 ms. Repeated heavy impacts amplify the difference on slower devices.  
   **Confidence: High.** Apply the slow rate only to the remaining hit-stop portion of each frame and integrate the remainder at the normal rate.

7. **Clocking in retains the previous fight's camera framing.** `src/render/stage.ts:59,75–77,151–176`, `src/app/game.ts:83`  
   Clock in while the title fighters are near an arena edge or widely separated. `home()` resets orbit parameters, but the previous target, automatic zoom, fight proximity, lowered pitch and angular drift survive. The new lineup can start off-centre or unnecessarily distant while the camera settles.  
   **Confidence: High.** Reset those follow variables in `home()` and initialise the target from the new lineup.

8. **Removed limbs leave permanent entries in the landing tracker.** `src/render/stage.ts:125,128–135`, `src/sim/sim.ts:126,159,350`  
   Repeatedly dismember, remove and respawn fighters without resetting. Each limb receives a new ID and an entry in `falls`. Removing the limb never deletes that entry. Memory grows with the lifetime number of detached limbs.  
   **Confidence: High.** Prune `falls` against the live limb IDs during `syncViews()`.

9. **Title combos can appear in the real game's HUD.** `src/app/game.ts:64,83,105`, `src/ui/hud.ts:71,112`  
   Clock in within 1.5 seconds of an attract-mode combo. The hidden HUD has already received the combo notification, and `Hud.reset()` only clears tags and the card cache. The previous fighters' combo can become visible when the HUD opens.  
   **Confidence: High.** Suppress combo notifications before `running`, and clear the combo timer and `on` class in `Hud.reset()`.

10. **The title has no accessible way to pause continuous motion.** `src/main.ts:44`, `index.html:37–49`, `src/app/game.ts:126`  
    Without an OS-level reduced-motion preference, the title continuously rotates through fights and jolts the logo. The title offers no pause control, and gameplay keyboard shortcuts are disabled until entry. Users who need to stop movement cannot do so while reading the warning.  
    **Confidence: High.** Add a keyboard-accessible pause-animation control that freezes the title simulation and suppresses logo jolts.

**Ship verdict: No — fix simulation/render coupling, title isolation and offline-cache recovery before release.**