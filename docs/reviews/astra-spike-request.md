# Astra review request: ragdoll spike (read-only)

You are Astra, reviewing for Dume, a 3D ragdoll sandbox. Do not edit any file. Claude is the only writer and owns fixes.

Repo: this folder, branch `claude/dume-prototype`, HEAD commit. Read `docs/physics-spike.md`, `reports/physics-spike.txt`, `src/sim/ragdoll.ts`, `src/sim/npc.ts`, `src/sim/sim.ts`, `src/sim/rig.ts` and `tests/`.

Acceptance criteria:
- Joints stay together and within limits in stand, shove, fight, detach and throw runs.
- One idempotent transition per seam. Pose, linear and angular motion of the detached subtree are preserved; a whole arm keeps its elbow. No double detach, no commands from the dead, grips and grabs cleared, collisions across the cut restored after separation.
- Each event credits the right instigator, including between two copies of one profile.
- Reset returns to a clean body, collider and joint count.
- Fixed 60 Hz step with bounded cost for four fighters.

Verification so far: 25 vitest tests pass, spike output as in the report.

Return findings by severity (critical, high, medium, low) on joint stability, detach bookkeeping and frame timing, each with file:line, the failure it causes and a suggested fix. Only report what you can support from the code. At most 15 findings.
