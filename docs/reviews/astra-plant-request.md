# Design and draft: the steel plant map

You are Astra. You own the design and first draft of this piece; Claude integrates it, so write no files and put the code in your answer. Dume is a browser ragdoll sandbox (Three.js + Rapier, 60 Hz). The owner wants the workshop replaced by the inside of a steel plant: a little bigger, with stairs and similar features, still 30 FPS with four fighters on a midrange phone.

Read src/sim/arena.ts, src/sim/sim.ts (build, guard, freeSpot, contacts, surfaceHit), src/sim/npc.ts (sense, think, crawl, legs_), src/sim/ragdoll.ts (collision groups), src/render/arena.ts, src/render/stage.ts (frameCamera, contact, frame) and src/render/gore.ts (floorAt) first.

Deliver, in this order:

1. **src/sim/arena.ts**, complete TypeScript that replaces the file. Room half-size about 9.5 m (was 7), wall height 8. Keep the exports ARENA, BOXES, RAMP_TILT, SPAWNS, StaticBox (extend as needed) so existing callers keep working. Include: a raised catwalk about 2.2 m high along one or two walls, at least 1.8 m deep; two staircases at different ends so there is a loop, each at least 1.6 m wide and no steeper than 32 degrees, collided as one smooth sloped box and drawn as steps; railings with a gap or a low enough bar that a thrown fighter goes over; a molten steel channel or ladle pit as a hazard volume with a safe kerb; a few solid machines. The middle must stay open for a fight of four, at least 7 by 6 m, and SPAWNS (6) must sit in it.
2. **A pure function `floorHeight(x, z, below?)`** giving the walkable height at a point, used by blood decals and contact shadows, including slopes.
3. **Navigation**: `route(from, to): V3` giving the next point to walk toward, so that fighters and a dog on the floor can reach a rival on the catwalk and back, using a small fixed waypoint graph. No allocation-heavy search. State what happens on the slope and when someone stands on a machine.
4. **Hazard rules**: what the molten steel does to a fighter, a loose limb, a prop and a dog, with numbers, who gets blamed (the event has instigator and victim), and how it stays funny. NPCs must not walk in by themselves. 
5. **Rendering notes**: palette, lights, how to build the look with merged or instanced geometry and vertex colours only, with a draw-call and triangle budget, and which walls or structures must hide when the camera is behind them.
6. **Vitest cases** for: every spawn clear of solids; a fighter can climb each staircase to a rival on the catwalk and come back down; nobody idles into the hazard over 60 simulated seconds; routing never returns NaN.

Check the box numbers against each other: no overlaps that trap a limb, stair tops flush with the catwalk within 2 cm, headroom under the catwalk at least 1.95 m or blocked off. Say what you are unsure of. Prefer short code over long explanation.
