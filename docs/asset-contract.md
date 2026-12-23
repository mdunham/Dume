# Fighter asset contract

The placeholders and any later photo-based fighter load through the same importer (`src/render/fighter.ts`). A file that breaks this contract is rejected with a list of what is missing.

## Files, per fighter, in `public/assets/fighters/<id>/`

| File | Budget | Cached offline |
|---|---|---|
| `fight.glb` | 8–15k visible triangles, plus an optional `far_` tree of about 5k | Yes, always |
| `closeup.glb` | 18–30k visible triangles | After launch, optional. If it fails, the fight model stays on screen |
| `portrait.webp` | 112 px square | Yes |

Triangle counts printed by `scripts/build-fighters.ts` include sixteen hidden caps, so they read higher than what is drawn.

## Space

Metres, Y up, facing +Z, the fighter's left is +X, feet at Y = 0. Bind pose: arms straight down, no rotation on any part. Every level uses the same bind pose and part names. Part origins sit at the physics body centres that `buildRig(shape)` returns, so the shape numbers in the profile have to match the model.

## Nodes

- Eleven rigid parts, named in the profile's `assets.rigMapping`: pelvis, chest, head, and left and right upperArm, foreArm, thigh, shin.
- Sixteen caps, named in `assets.caps`: for each shoulder, elbow, hip and knee, one on the body side and one on the limb side. They are children of the part they close, and hidden until that seam opens. The two sides must overlap enough to cover the joint in every pose.
- `foot_L` and `foot_R` under the shins, with the pivot at the ankle.
- Under the head: `face_eyeL/R`, `face_lidL/R` (no rotation is half open), `face_browL/R`, `face_mouth`. All optional.
- The optional far level repeats every name with a `far_` prefix, under one root called `far_<id>`.

Parts are rigid. There is no skinning across a seam, which is what lets a limb come off without tearing the mesh.

## Materials

Vertex colours, or textures. Blood is painted into vertex colours, so a textured model still needs a white `COLOR_0`. Compressed KTX2 textures and Meshopt geometry both load, using decoders built into the app. The offline cache adds the KTX2 decoder only when a shipped model uses it. That path has not been exercised by a real asset yet.

## Private references

Source photos, working files and their paths stay outside this repository. A profile carries only an opaque `referenceId`. `private/` and `references-private/` are ignored by git, and `npm run audit:build` fails if the build holds anything unexpected.

## Adding a fighter

1. Add a profile to `scripts/build-profiles.mjs` and lines to `scripts/dialogue-source.mjs`.
2. Put the GLBs in place, and leave the fighter out of `scripts/build-fighters.ts` if they aren't generated.
3. Run `npm run content`, then `npm test`, `npm run test:browser` and look at `scripts/browser/sheet.sh`.
