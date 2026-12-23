# Astra review request: release candidate (read-only)

You are Astra, reviewing for Dume, a 3D ragdoll sandbox that runs in desktop and phone browsers. Do not edit any file. Claude is the only writer and owns fixes.

Repo: this folder is an export of branch `claude/dume-prototype` at its HEAD. Your earlier findings are in `docs/reviews/astra-spike-findings.md`; check that the fixes in `src/sim` hold.

Read `src/`, `vite.config.ts`, `public/.htaccess`, `docs/asset-contract.md`, `tests/` and `reports/`.

Acceptance criteria:
- A new player gets a funny, repeatable interaction inside 60 seconds. Fight is at most two taps from launch, by mouse or touch.
- Every event credits the right instigator, including between copies of one profile. Dead and unconscious fighters never speak or act. Each detach yields at most one recovery line.
- Render quality never changes the physics tick or injury rules.
- Detail levels share pose, caps and detach state. Detached pieces pick their own level. A failed or missing close-up leaves the fight model visible.
- Offline after the first load: shell, roster, physics, dialogue. No runtime network calls to other origins. Updates apply at a safe point.
- Touch cancel, rotation, app switching and audio interruption leave no stuck grab or state.
- Repeated resets leak nothing. No private paths or photos in the build.

Look especially at: the GLB importer as the path for later photo-based fighters, LOD and detach, offline asset handling and service-worker updates, touch input, resets, and the frame loop.

Verification so far, all on one laptop with Intel HD 5500 graphics in desktop Chrome:
- `npm test`: 42 of 42 pass. `npm run test:browser`: mouse, touch emulation, offline with the server stopped, and LOD all pass.
- `reports/browser-perf.txt`: four fighters on a phone-sized screen. CPU throttling is a stand-in for a phone, not a phone.
- glTF Validator: 0 errors and 0 warnings on all six models.
- Not done: any physical Android or iPhone, Safari, or a real photo-based fighter.

Return findings by severity (critical, high, medium, low), each with file:line, the failure it causes and a suggested fix. Only report what you can support from the code. At most 15 findings.
