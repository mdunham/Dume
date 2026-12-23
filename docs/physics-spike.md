# Physics spike

**Chosen: Rapier 3D 0.21 (`@dimforge/rapier3d-compat`), 60 Hz fixed game tick, two 120 Hz solver substeps, 4 solver iterations × 4 internal passes.** Reproduce with `npm run spike`; raw output is in [reports/physics-spike.txt](../reports/physics-spike.txt), measured headless in Node on the Dell E7450.

## What the installed version really does
- `JointData.spherical` joints come back from JS as type *Generic*, so the per-axis motor methods aren't on the returned object. They work when called from `SphericalImpulseJoint.prototype`.
- Motor targets alone do not stop overextension: a 25 N·s hit spins a limb through a full turn.
- The typed API only offers limits on hinges, but the raw joint set accepts hard limits per axis on ball joints. The same hit then stops within 0.08 rad of the limit. `tests/rapier-contract.test.ts` pins this, because it is not public API and a Rapier upgrade could remove it.
- A motor with zero stiffness and zero damping behaves as a lock, not as a free joint. Limp limbs use light damping with a small force cap.
- Acceleration-based motors sagged about 20° at the shoulders. Force-based motors scaled by the inertia hanging off each joint cut median joint error from 22° to 6° in a fight.

- Substeps mattered more than iterations. After Astra's review, the second substep cut the worst four-fighter joint gap from 60 mm to under 5 mm and the worst hinge overshoot from 22° to about 6°, for roughly half a millisecond more per tick.
- The first second of a cold process includes WebAssembly compilation (over 100 ms on this laptop), so the game warms the solver up behind the loading screen.

With hard limits available, Jolt's swing-twist joint was not needed, so it was not prototyped.

## Balance
The pelvis and chest are held by force-capped motors against a kinematic heading frame (height ≤ 2.1 × body weight, trunk torque ≤ 260 N·m). This is assistance from outside the body, not pure muscle balance. It switches off when nothing is near the ground, weakens as balance drops, and is zero for knocked-out or dead fighters. Legs step through two-bone IK expressed as motor targets. No body is teleported during play, except the escape guard, which counts every use.

## Known limits
- Throwing a fighter into the ledge at over 10 m/s can open a joint by a couple of centimetres for a frame, and can push a ball joint well past its limit for a few frames.
- Limb spin is capped at 45 rad/s and speed at 24 m/s.
- Runs repeat on the same machine with the same seed and inputs. Cross-device replay is not claimed.
