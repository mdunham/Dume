# Fighter asset contract

Every fighter loads through the same importer (`src/render/fighter.ts`). A file that breaks this contract is rejected with a list of what is missing. The six in the game are built by `scripts/build-fighters.mjs` from Microsoft Rocketbox avatars (MIT). The sources stay in `private/rocketbox/`, out of the repository.

## Files, per fighter, in `public/assets/fighters/<id>/`

| File | Budget |
|---|---|
| `fight.glb` | 7–11k triangles, plus a far index of about a quarter of that, about 1 MB after `scripts/cast/pack.mjs` |
| `portrait.webp` | 112 px square |

Both are cached for offline play. Portraits are renders of the model: `node scripts/browser/models.mjs <dir> --portraits`.

## Space

Metres, Y up, facing +Z, the fighter's left is +X, feet at Y = 0. Bind pose: arms straight down, no rotation on any bone. Bone origins sit at the physics body centres that `buildRig(shape)` returns, so the shape numbers in the profile have to match the model.

## Skeleton

Fifteen bones. Eleven are named in the profile's `assets.rigMapping`: pelvis, chest, head, and left and right upperArm, foreArm, thigh, shin. Then `footL/R` under the shins with the pivot at the ankle, and `eyeL/R` under the head.

## Meshes

- `skin_body`, `skin_head` and optionally `skin_hair`, each with a `far_` twin that shares its vertices and has its own shorter index.
- Every vertex carries `_SEG`, the limb it belongs to (0 is the torso, then one number for each seam in `SEAM_IDS` order). No triangle may span two segments. That is what lets the skin bend like one body and still come apart: when a seam opens, the game moves each side's vertices back onto its own bones.
- `skin_caps` holds sixteen wound faces, one on each side of each seam. The scene's `caps` extra gives the index range of each, and `stumps` the point and direction blood leaves from.
- Five morph targets on the head: jaw, blink, angry, pain, smile.

## Materials

KTX2 textures. Blood, bruises and soot are not in the textures. They are painted into a per-fighter vertex attribute while playing, and the shader breaks up the edges.

Every picture inside a GLB has to be on the list in `docs/approved-textures.json`. `scripts/approve-textures.mjs --write` records them after you have looked at them.

## Private references

Source photos, working files and their paths stay outside this repository. A profile carries only an opaque `referenceId`. `private/` and `references-private/` are ignored by git, and `npm run audit:build` fails if the build holds anything unexpected. Characters based on real people stay loose caricatures with made-up names. No photo is used as a texture or as a guide for a likeness.

## Adding a fighter

1. Add a profile to `scripts/build-profiles.mjs` and lines to `scripts/dialogue-source.mjs`.
2. Cast it in `scripts/cast/cast.json`, and add its colours to `scripts/cast/paint.py`.
3. Run `python -I scripts/cast/paint.py <id>` and `npm run content`, then `npm test`, `npm run test:browser` and look at `scripts/browser/models.mjs`.

The dog (`scripts/build-dog.mjs`) and the plant's surfaces (`scripts/fx/plant.py`, `scripts/build-plant.mjs`) are built the same way.
