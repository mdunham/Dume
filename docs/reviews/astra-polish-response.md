# What we did with the polish review

All ten findings were traced and fixed.

1. People in the simulation now look at a coarse, shake-free player position sampled twice a second in simulation time, not at the rendered camera.
2. Nothing steps before play unless the title fight is on.
3. The worker checks the core cache on every online visit and puts back what is missing before we say "Saved" (covered in `offline.mjs`).
4. Audio only unlocks from Clock in, or a tap after it.
5. Upright phones may back the camera off to 26 m.
6. Hit stop only holds the part of the frame it covers (covered in `camera.test.ts`).
7. Clocking in resets the whole follow camera.
8. The limb landing tracker forgets limbs that are gone.
9. Title combos never reach the HUD, and Reset clears a combo on show.
10. The title has a Pause button (covered in `title.mjs`).
