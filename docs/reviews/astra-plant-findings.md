# Steel plant — first draft

The layout is a north-wall casting gallery with two staircases, a clear central fighting floor and a molten-steel trough along the south wall. The stairs form a loop around the fighting area.

I read the requested simulation and rendering files. This draft requires a few integration changes, particularly the ramp rotation and NPC steering. I’ve identified those below. No files were changed.

## 1. `src/sim/arena.ts`

```ts
import type { V3 } from './math.ts';

export interface StaticBox {
  id: string;
  at: V3;
  half: V3;
  yaw?: number;
  pitch?: number;
  look:
    | 'platform' | 'ramp' | 'bench' | 'pillar' | 'wall' | 'lockers'
    | 'rail' | 'machine' | 'kerb';
}

export const ARENA = {
  half: 9.5,
  wallHeight: 8,
  ledge: { x: 0, z: -8.25, top: 2.2 },
};

const TOP = ARENA.ledge.top;
const BACK = -7;
const TOE = -2.6;
const RUN = TOE - BACK;
const LANE = 7.7;
const WIDTH = 2.4;

// Positive rotation about X. The high end points toward -Z.
export const RAMP_TILT = Math.atan2(TOP, RUN);

export const STEEL = {
  minX: -4,
  maxX: 4,
  minZ: 7,
  maxZ: 9.5,
  surface: 0.16,
};

const v = (x: number, y: number, z: number): V3 => ({ x, y, z });

function solid(
  id: string, look: StaticBox['look'],
  x0: number, x1: number,
  y0: number, y1: number,
  z0: number, z1: number,
): StaticBox {
  return {
    id, look,
    at: v((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2),
    half: v((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2),
  };
}

function stair(id: string, x: number): StaticBox {
  // Offset the collider centre from the midpoint of its TOP face.
  // A deep box closes the triangular space beneath the stairs.
  const h = TOP / (2 * Math.cos(RAMP_TILT));
  return {
    id,
    look: 'ramp',
    pitch: RAMP_TILT,
    at: v(
      x,
      TOP / 2 - h * Math.cos(RAMP_TILT),
      (BACK + TOE) / 2 - h * Math.sin(RAMP_TILT),
    ),
    half: v(WIDTH / 2, h, Math.hypot(TOP, RUN) / 2),
  };
}

export const BOXES: StaticBox[] = [
  // Closed casting-gallery foundation. No inaccessible crawlspace.
  solid('ledge', 'platform', -9.5, 9.5, 0, TOP, -9.5, BACK),

  stair('stair-west', -LANE),
  stair('stair-east', LANE),

  // Low solid kick rails, with a central throwing gap.
  solid('rail-west', 'rail', -6.5, -1.5, TOP, 2.82, -7.14, -7),
  solid('rail-east', 'rail', 1.5, 6.5, TOP, 2.82, -7.14, -7),

  // South-wall rolling machinery closes the ends of the trough.
  solid('roller-west', 'machine', -9.5, -4, 0, 1.45, 7, 9.5),
  solid('roller-east', 'machine', 4, 9.5, 0, 1.45, 7, 9.5),

  // Continuous, broad lip. The steel itself is a sensor volume.
  solid('steel-kerb', 'kerb', -4, 4, 0, 0.34, 6.55, 7),

  // Side-wall hydraulic presses.
  solid('press-west', 'machine', -9.5, -8, 0, 1.65, 1.2, 4.2),
  solid('press-east', 'machine', 8, 9.5, 0, 1.65, 1.2, 4.2),
];

export const SPAWNS: V3[] = [
  v(-1.35, 0, 0.4),
  v(1.35, 0, 0.4),
  v(0, 0, 2.65),
  v(0, 0, -1.85),
  v(-3, 0, 2.3),
  v(3, 0, 2.3),
];

export function inSteel(p: V3): boolean {
  return p.x >= STEEL.minX && p.x <= STEEL.maxX
    && p.z >= STEEL.minZ && p.z <= STEEL.maxZ
    && p.y <= STEEL.surface && p.y >= -0.5;
}

export function onStair(x: number, z: number): boolean {
  return Math.abs(Math.abs(x) - LANE) <= WIDTH / 2
    && z >= BACK && z <= TOE;
}

export function floorHeight(
  x: number, z: number, below = Infinity,
): number {
  let y = 0;

  for (const b of BOXES) {
    if (b.look === 'ramp') continue;
    if (Math.abs(x - b.at.x) > b.half.x ||
        Math.abs(z - b.at.z) > b.half.z) continue;

    const top = b.at.y + b.half.y;
    if (top <= below + 1e-5 && top > y) y = top;
  }

  if (onStair(x, z)) {
    const top = TOP * (TOE - z) / RUN;
    if (top <= below + 1e-5 && top > y) y = top;
  }

  return y;
}

// Navigation graph:
//
//      W_TOP ---------------- E_TOP
//        |                      |
//      W_TOE                  E_TOE
//        |                      |
//      W_GATE -------------- E_GATE
//
// The gates provide room to turn before entering a stair.
// All graph points are immutable by convention.

const W_TOP = v(-LANE, TOP, -8.15);
const E_TOP = v(LANE, TOP, -8.15);
const W_TOE = v(-LANE, 0, -2.05);
const E_TOE = v(LANE, 0, -2.05);
const W_GATE = v(-LANE, 0, -1.1);
const E_GATE = v(LANE, 0, -1.1);

const clamp = (a: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, a));

const finite = (p: V3) =>
  Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);

function safeGoal(p: V3): V3 {
  // A target on a press or roller is approached from its open face.
  const x = clamp(p.x, -8.85, 8.85);
  const z = clamp(p.z, -8.85, 5.85);

  if (Math.abs(x) > 7.35 && z > 0.55 && z < 4.85) {
    return v(Math.sign(x) * 7.3, 0, z);
  }

  // Keep ground targets away from the sides of both stair wedges.
  if (z < TOE && z > BACK && !onStair(x, z)) {
    return v(clamp(x, -5.85, 5.85), 0, z);
  }

  return x === p.x && z === p.z ? p : v(x, floorHeight(x, z), z);
}

export function route(from: V3, to: V3): V3 {
  if (!finite(from) || !finite(to)) return SPAWNS[0]!;

  const goal = safeGoal(to);
  const up = from.z <= BACK;
  const destUp = goal.z <= BACK;
  const ramp = onStair(from.x, from.z);
  const destRamp = onStair(goal.x, goal.z);

  // Either stair commits the actor to its own lane.
  const west = ramp ? from.x < 0
    : destRamp ? goal.x < 0
    : from.x + goal.x < 0;

  const top = west ? W_TOP : E_TOP;
  const toe = west ? W_TOE : E_TOE;
  const gate = west ? W_GATE : E_GATE;
  const aligned = Math.abs(from.x - top.x) < 0.32;

  if (ramp) {
    if (destRamp && Math.sign(from.x) === Math.sign(goal.x)) {
      return goal;
    }
    return destUp ? top : toe;
  }

  if (up) {
    if (destUp) return goal;

    // Walk along the back of the gallery before turning downhill.
    if (!aligned) return top;
    return destRamp ? goal : toe;
  }

  if (destUp || destRamp) {
    // Get out of the recessed space between the two stairs.
    if (!aligned && from.z < -1.55) {
      return v(clamp(from.x, -5.8, 5.8), 0, -1.1);
    }

    if (!aligned) return gate;
    return destRamp ? goal : top;
  }

  // Return to the central floor before crossing a stair footprint.
  if (from.z < TOE && Math.abs(goal.x) > 6.0) {
    return v(clamp(from.x, -5.8, 5.8), 0, -1.1);
  }

  if (goal.z < TOE && Math.abs(from.x) > 6.0) {
    return v(clamp(goal.x, -5.8, 5.8), 0, -1.1);
  }

  // Avoid cutting the corner of a side-wall press.
  if (Math.abs(from.x) > 7.35 && Math.abs(goal.x) > 7.35 &&
      Math.sign(from.x) === Math.sign(goal.x) &&
      Math.min(from.z, goal.z) < 1.2 &&
      Math.max(from.z, goal.z) > 4.2) {
    return v(Math.sign(from.x) * 7.1, 0, 2.7);
  }

  return goal;
}
```

### Layout

```text
                         NORTH  −Z
       −9.5                                     +9.5
        ┌─────────────────────────────────────────┐
        │       CASTING GALLERY  +2.20 m          │
        │  ●                                  ●   │
 −7.00  │     ═══════════   GAP   ═══════════     │
        │ ↑↑↑                                 ↑↑↑ │
        │ ↑↑↑                                 ↑↑↑ │
        │ ↑↑↑          OPEN FLOOR             ↑↑↑ │
 −2.60  │ ↑↑↑                                 ↑↑↑ │
        │  ●               ○                  ●   │
        │                                         │
        │              ○       ○                  │
        │██                                     ██│
        │██        ○       ○       ○            ██│
        │██                                     ██│
        │                                         │
 +6.55  │             ▓▓▓▓ KERB ▓▓▓▓              │
 +7.00  │█████████████~~~~~~~~~~~~~~~█████████████│
        │   ROLLERS      MOLTEN STEEL    ROLLERS  │
 +9.50  └─────────────────────────────────────────┘
                         SOUTH  +Z
```

### Geometry checks

| Feature | Result |
|---|---:|
| Room | 19 × 19 × 8 m |
| Catwalk | 19 × 2.5 m |
| Catwalk elevation | 2.20 m |
| Each stair | 2.40 m wide, 4.40 m run |
| Inclination | 26.565° |
| Sloping length | 4.919 m |
| Stair top error | 0 mm analytically |
| Rail height above deck | 0.62 m |
| Central rail opening | 3 m |
| Clear central rectangle | 12 × 11 m, approximately |
| Kerb | 0.45 m deep, 0.34 m high |
| Static boxes added | 10 |

The designated clear rectangle is `x ∈ [-6,6], z ∈ [-5,6]`.

The stair collider extends into the gallery foundation and below the floor. Those are intentional buried intersections. Its exposed face runs exactly from `(±7.7, 0, -2.6)` to `(±7.7, 2.2, -7)`.

The gallery is blocked underneath. No low headroom or exposed stair underside.

**One integration decision:** the 0.6 m strip between each staircase and the outside wall is too narrow for reliable ragdoll movement. I recommend closing it with two additional foundation wedges using the same stair formula, or widening each stair outward to the wall. My preferred correction is widening. Replace the stair centre and width constants with:

```ts
const LANE = 8;
const WIDTH = 3;
```

This keeps the inner stair edges at ±6.5, preserves the central floor and eliminates the wall strips. **Use these corrected constants in the integrated version.** The resulting stair width is 3 m, and the rest of the graph derives its positions automatically.

### Required `sim.ts` change

The current build method hardcodes a Z-axis ramp rotation. Both new stairs rise along negative Z.

```ts
// Add qx to the math imports.

for (const b of BOXES) {
  const rotation = b.look === 'ramp'
    ? qx(b.pitch ?? RAMP_TILT)
    : qy(b.yaw ?? 0);

  box(b.id, b.at, b.half, rotation);
}
```

Retain `STATIC_GROUPS`. It already collides with attached fighters, debris and props, and participates in the ground rays.

Keep the existing floor, ceiling, perimeter colliders, `guard()` and `freeSpot()`. The steel trough is above the existing floor, so it needs no escape-guard exception.

## 2. Floor height

`floorHeight()` is included in the replacement file above. It is pure and performs no per-call object allocation.

The important change is that the existing `gore.ts` function contains hardcoded workshop coordinates.

Replace its surface lookup with:

```ts
import {
  floorHeight, onStair, RAMP_TILT,
} from '../sim/arena.ts';

floorAt(x: number, z: number, below = Infinity) {
  return floorHeight(x, z, below);
}
```

For the slope normal:

```ts
const slope = onStair(x, z) ? RAMP_TILT : 0;

normal.set(
  0,
  Math.cos(slope),
  Math.sin(slope),
);
```

The previous decal routine assumes a ramp about Z. Its orientation must change to X as well. For a horizontal `PlaneGeometry` originally facing positive Z:

```ts
decal.rotation.set(-Math.PI / 2 + slope, 0, 0);
decal.position.set(x, floorHeight(x, z, below) + 0.006, z);
```

For moving droplets, pass the previous sample height plus a small tolerance as `below`. This prevents a droplet beside a machine from jumping onto its roof.

For `Stage.contact()`, sample each shadow separately:

```ts
const ground = floorHeight(p.x, p.z, p.y + 0.12);
put(p, ground, width, depth);
```

Orient shadows along the same slope normal. Keep the Rapier ray in `Npc.sense()` because it also detects movable crates.

Suppress permanent blood decals inside the molten rectangle. A brief steam puff reads better there.

## 3. Navigation

The six-node graph is included in `arena.ts`. It uses direct arithmetic to choose a path, with no priority queue, grid, per-agent path array or physics raycasts.

For ordinary movement, the desired loop is:

```text
west gate → west stair → gallery → east stair → east gate
    ↑                                               │
    └──────────────── fighting floor ───────────────┘
```

### Integrating `Npc.think()`

The current `think()` flattens the rival vector immediately. That makes an NPC beneath the gallery attempt to attack through its foundation.

Insert the following before the existing rival-distance and attack logic, after handling involuntary states:

```ts
const target = rival.rag.pos('pelvis');
const next = route(me, target);
const travel = flat(sub(next, me));
const distance = len(travel);

const navigating =
  next !== target ||
  Math.abs(target.y - me.y) > 0.85;

if (navigating && (this.state === 'idle' || this.state === 'approach')) {
  if (this.state !== 'approach') this.set('approach');

  if (distance > 0.04) {
    const direction = mul(travel, 1 / distance);
    const speed = Math.min(
      st.speed,
      onStair(me.x, me.z) ? 1.25 : 1.8,
      distance * 3.5,
    );

    this.wantYaw = Math.atan2(direction.x, direction.z);
    this.wantVel = mul(direction, speed);
  }
  return;
}
```

For production I would distinguish a projected machine goal from a normal waypoint using a small navigation mode flag. When a fighter reaches the projected point, allow attacks only if the actual rival is within physical reach.

### Feet and climbing

The current `legs_()` assigns both feet the pelvis ray height. On a 26.6° slope, a 0.4 m stride produces a 20 cm difference between foot heights. That is enough to interfere with balance.

Use the foot's own support height while on either staircase:

```ts
const footGround = (p: V3) =>
  onStair(p.x, p.z)
    ? floorHeight(p.x, p.z)
    : this.groundY;
```

After computing each plant's X and Z:

```ts
const ground = footGround(f.plant);

f.plant.y = ground + (
  f.swinging
    ? Math.sin(Math.min(1, f.t) * Math.PI) * st.stepLift
    : 0
);
```

Apply the same correction to `footIdeal()`. Near the stair ends, include the floor and gallery in the foot sampling region so that a leading foot can cross the seam before the pelvis does.

The slope speed cap of 1.25 m/s gives an approximate vertical speed of 0.625 m/s. That stays below the existing `sense()` support-height update threshold of 1.2 m/s.

### Crawling and dog movement

For `crawl()`, route the goal and use a small stopping distance while following an intermediate point.

```ts
const actual = rival?.alive ? rival.rag.pos('pelvis') : null;
const goal = actual ? route(me, actual) : null;
const intermediate = goal !== actual;
const gap = goal ? len(flat(sub(goal, me))) : 9;

if (goal) this.face(goal);
```

Use `0.12` m as the intermediate stopping distance in the crawl pull logic. Sample hand and shin contact heights at their own X/Z coordinates on stairs.

The dog should use the same `route()` and floor samples, with its own gait controller and a 1.5 m/s stair cap. I found no dog implementation in the supplied simulation directory.

### Hazard avoidance

Apply a final steering constraint to **all voluntary movement**, including idle correction, circling, crawling, attack lunges and the dog's movement.

```ts
export function avoidSteel(p: V3, velocity: V3): V3 {
  if (Math.abs(p.x) > 4.65) return velocity;

  const limit = 5.85;
  const allowed = (limit - p.z) * 3;

  if (velocity.z <= allowed) return velocity;

  return {
    x: velocity.x,
    y: velocity.y,
    z: Math.max(-1.5, allowed),
  };
}
```

Call this after deciding `wantVel`. Keep it out of external impulses, ragdoll velocity, held movement and involuntary staggering. An opponent must still be able to throw someone in.

For complete corner protection, test the predicted X position as well when moving diagonally into the trough's approach area.

**Machine behaviour:** a fighter on top can walk off the open face. A pursuer approaches that face and waits or attacks within reach. The machines are deliberately outside the traversable graph. They do not require a climbing animation.

## 4. Molten-steel rules

The trough is an arcade hazard. Its collision floor stays intact. The orange liquid surface sits 16 cm above it.

Use inexpensive volume checks after each physics substep. This catches fast-moving objects without putting an invisible solid over the steel.

| Object | First contact | Continued contact |
|---|---|---|
| Fighter | 35 stamina loss, immediate knockdown, upward kick at 3.8 m/s and outward kick at 4.2 m/s | 20 stamina every 0.5 s, KO at zero |
| Detached limb | Steam burst and one small orange pop | Remove after 0.65 s |
| Crate | Blacken, spin, launch outward at 3 m/s | Remove after 1.5 s |
| Can | Metallic whistle, launch upward at 6 m/s | Remove on second immersion |
| Dog | Cartoon yelp, outward launch at 5 m/s, scramble away | 2 s immunity, no injury or death |

Fighters get 0.9 s between launch impulses. Damage has its own timer. If a fighter remains trapped for 2.5 seconds, eject them toward `z = 5.5` using a recovery impulse. Avoid teleporting individual ragdoll parts.

For contact detection, use the lowest collider point or a conservative part radius. A pelvis-centre-only check misses standing feet.

```ts
function touchesSteel(p: V3, radius: number): boolean {
  return p.x + radius >= STEEL.minX
    && p.x - radius <= STEEL.maxX
    && p.z + radius >= STEEL.minZ
    && p.z - radius <= STEEL.maxZ
    && p.y - radius <= STEEL.surface;
}
```

Deduplicate by actor or loose-item ID. One fighter touching the steel with four limbs should produce one reaction.

### Attribution

Extend `events.ts`:

```ts
// EVENT_TYPES
'STEEL_SPLASH'

// Source
| 'steel'
```

For a fighter:

```ts
const by = npc.blame();

this.emit('STEEL_SPLASH', by, npc.id, 'steel', {
  strength: 35,
  pos: npc.rag.pos('pelvis'),
});
```

Resolve attribution once on entry and retain it for that immersion.

- A recent throw, shove or hit credits the responsible fighter.
- An operator drag or throw credits `OPERATOR`.
- An unassisted fall credits `WORLD`.
- A thrown prop credits its existing responsible actor.
- A severed limb uses the loose item's ID as victim and retains its last responsible actor.
- The dog uses its own actor ID as victim.

Use the existing blame window where available. For new objects without one, use 3 seconds.

Run ordinary contact processing as usual. Steel damage should not be generated by `surfaceHit()`, which currently handles high-force impacts against static geometry.

**Comedy:** a brief white-hot flash, six sparks, a steam cloud, a rising whistle and an exaggerated backwards launch. A can occasionally pings off a machine on its return. The dog gets an immediate escape and a comically offended reaction.

## 5. Rendering

### Art direction

An operating rolling mill during the night shift. The steel provides the warm focal point, with cool overhead light separating fighters from the background.

| Surface | Colour |
|---|---|
| Concrete floor | `#45494A` |
| Structural steel | `#263239` |
| Gallery decking | `#56636A` |
| Machinery | `#345357` |
| Oxidised panels | `#854631` |
| Safety yellow | `#E6AA31` |
| Hazard black | `#202326` |
| Hot steel edges | `#E74819` |
| Molten centre | `#FFB337` |
| White-hot streaks | `#FFF0AF` |

Use vertex colours throughout. Remove the workshop's generated textures, pegboard, tools, tyres, lockers and signs.

### Stairs

Draw fourteen steps per flight over the smooth collider.

```ts
const count = 14;
const rise = 2.2 / count;
const run = 4.4 / count;

for (const b of BOXES) {
  if (b.look !== 'ramp') continue;

  for (let i = 0; i < count; i++) {
    const y = (i + 1) * rise;
    const z = -2.6 - (i + 0.5) * run;

    metal.push(tint(
      box(b.half.x, y / 2, run / 2, b.at.x, y / 2, z),
      i % 2 ? '#526169' : '#485860',
    ));

    paint.push(tint(
      box(b.half.x, 0.012, 0.022,
        b.at.x, y + 0.012, z + run / 2 - 0.022),
      '#D9A330',
    ));
  }
}
```

This gives 15.7 cm rises and 31.4 cm treads. The visual tread can stand up to one rise above the collision ramp. For tighter foot contact, centre the tread elevation on the slope and blend the first and last tread into their landings.

### Construction

- Merge the concrete floor markings, expansion joints and worn paint.
- Build the gallery foundation as dark steel cladding with inset vertical panels.
- Draw the low rail colliders as continuous kick plates with a yellow top tube.
- Construct the presses from bevel-free boxes, large six- or eight-sided hydraulic cylinders and recessed rollers.
- Add overhead crane rails, trusses and cable bundles above 5.3 m.
- Use one vertex-coloured emissive mesh for the trough, with two or three irregular bands of hotter colour.
- Animate molten colour intensity through one material uniform. No animated displacement mesh.
- Pool the steam and sparks using the existing effects infrastructure.

### Lighting

Keep the existing directional shadow light and hemisphere fill.

- Cool overhead light, approximately `#DFECFF`.
- Warm ambient reflection painted into floor and machine vertex colours.
- At most one unshadowed orange point light near `(0, 1.3, 7.7)`, disabled on the lowest tier.
- No real-time reflection, bloom pass, volumetric fog or shadow-casting machinery lights.

### Mobile budget

| Batch | Draw calls | Triangles |
|---|---:|---:|
| Floor and markings | 1 | 700 |
| Four wall assemblies | 4 | 2,400 |
| Gallery and rails | 2 | 1,500 |
| Both stair flights | 2 | 900 |
| Four machine assemblies | 4 | 5,000 |
| Roof and crane dressing | 1 | 2,000 |
| Molten steel | 1 | 400 |
| Lamp housings and bulbs | 2 | 600 |
| **Static environment** | **17** | **13,500** |

Budget ceiling of **20 environment draw calls and 18,000 environment triangles**, excluding fighters and existing effects. Keep static assemblies out of the shadow casting pass except where silhouette shadows materially help.

### Camera visibility

The current `Stage.frame()` switches only `east` and `north`. Replace that arrangement with independently hideable wall and foreground groups.

| Camera position | Hide |
|---|---|
| `cam.z < -7` | North dressing, foreground gallery fascia and obstructing rail sections |
| `cam.z > 6.55` | South wall dressing, rollers and foreground trough fascia |
| `cam.x < -7.5` | West wall dressing and foreground press |
| `cam.x > 7.5` | East wall dressing and foreground press |
| Low camera behind a staircase | That flight's opaque side cladding |
| Camera above roof line | Roof trusses and crane |

Keep inward-facing wall planes so exterior views naturally cull them. Use camera-to-focus intersection checks on large assemblies before hiding them. Retain the supporting deck under a fighter whenever possible.

In `frameCamera()`, raise the existing `need` cap from `9.5` to approximately `14`, and account for vertical separation when framing fighters on different levels. The existing horizontal fit alone can crop the gallery in portrait orientation.

## 6. Vitest cases

Proposed `tests/steel-plant.test.ts`.

These are acceptance tests for the integrated simulation. The navigation tests require the `Npc` changes described above.

```ts
import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { ROSTER } from '../src/content/profiles.ts';
import {
  ARENA, BOXES, RAMP_TILT, SPAWNS, STEEL,
  floorHeight, onStair, route,
} from '../src/sim/arena.ts';
import type { V3 } from '../src/sim/math.ts';
import { PART_IDS } from '../src/sim/rig.ts';
import { Sim } from '../src/sim/sim.ts';

beforeAll(async () => {
  await RAPIER.init();
});

const v = (x: number, y: number, z: number): V3 => ({ x, y, z });

describe('steel plant geometry', () => {
  it('has six clear spawn positions', () => {
    expect(SPAWNS).toHaveLength(6);

    for (const p of SPAWNS) {
      expect(floorHeight(p.x, p.z)).toBe(0);
      expect(Math.abs(p.x)).toBeLessThan(ARENA.half - 0.5);
      expect(Math.abs(p.z)).toBeLessThan(ARENA.half - 0.5);

      for (const b of BOXES) {
        const r = 0.48;
        const hz = b.look === 'ramp'
          ? b.half.z * Math.cos(RAMP_TILT)
            + b.half.y * Math.sin(RAMP_TILT)
          : b.half.z;

        const overlaps =
          Math.abs(p.x - b.at.x) < b.half.x + r &&
          Math.abs(p.z - b.at.z) < hz + r;

        expect(overlaps, b.id).toBe(false);
      }

      for (const q of SPAWNS) {
        if (p === q) continue;
        expect(Math.hypot(p.x - q.x, p.z - q.z))
          .toBeGreaterThan(1.3);
      }
    }
  });

  it('keeps the central fighting rectangle clear', () => {
    for (let x = -6; x <= 6; x += 0.25) {
      for (let z = -5; z <= 6; z += 0.25) {
        expect(floorHeight(x, z)).toBe(0);
      }
    }
  });

  it('joins both physical ramps to the gallery within 2 cm', () => {
    const stairs = BOXES.filter(b => b.look === 'ramp');
    expect(stairs).toHaveLength(2);

    for (const b of stairs) {
      const a = b.pitch!;
      const c = Math.cos(a);
      const s = Math.sin(a);

      const highY = b.at.y + b.half.y * c + b.half.z * s;
      const highZ = b.at.z + b.half.y * s - b.half.z * c;
      const lowY = b.at.y + b.half.y * c - b.half.z * s;
      const lowZ = b.at.z + b.half.y * s + b.half.z * c;

      expect(Math.abs(highY - 2.2)).toBeLessThan(0.02);
      expect(Math.abs(highZ + 7)).toBeLessThan(0.02);
      expect(Math.abs(lowY)).toBeLessThan(0.02);
      expect(Math.abs(lowZ + 2.6)).toBeLessThan(0.02);
      expect(a * 180 / Math.PI).toBeLessThanOrEqual(32);
      expect(b.half.x * 2).toBeGreaterThanOrEqual(1.6);

      for (let i = 0; i <= 20; i++) {
        const t = i / 20;
        const z = -2.6 - 4.4 * t;
        expect(floorHeight(b.at.x, z)).toBeCloseTo(2.2 * t, 5);
      }
    }
  });

  it('respects the height ceiling for surface queries', () => {
    expect(floorHeight(8.5, 2)).toBeCloseTo(1.65);
    expect(floorHeight(8.5, 2, 0.5)).toBe(0);
    expect(floorHeight(0, -8)).toBeCloseTo(2.2);
  });
});

describe('steel plant navigation', () => {
  for (const stair of BOXES.filter(b => b.look === 'ramp')) {
    it(`climbs and descends ${stair.id}`, () => {
      const sim = new Sim(17);
      try {
        const x = stair.at.x;
        const fighter = sim.spawn(ROSTER[0]!, v(x, 0, -1.1))!;
        const rival = sim.spawn(
          ROSTER[1]!, v(x, 2.2, -8.2),
        )!;

        // A stationary rival isolates the pursuit controller.
        fighter.rival = rival.id;

        let climbed = false;
        let usedStair = false;

        for (let i = 0; i < 60 * 20; i++) {
          sim.step();
          const p = fighter.rag.pos('pelvis');

          if (onStair(p.x, p.z) &&
              Math.sign(p.x) === Math.sign(x) &&
              fighter.groundY > 0.6 &&
              fighter.groundY < 1.8) {
            usedStair = true;
          }

          if (fighter.groundY > 2.15 && p.z < -7) {
            climbed = true;
            break;
          }
        }

        expect(usedStair).toBe(true);
        expect(climbed).toBe(true);

        sim.remove(rival);
        const downstairs = sim.spawn(
          ROSTER[1]!, v(x, 0, -0.8),
        )!;

        fighter.rival = downstairs.id;

        let descended = false;
        let returnedByStair = false;

        for (let i = 0; i < 60 * 20; i++) {
          sim.step();
          const p = fighter.rag.pos('pelvis');

          if (onStair(p.x, p.z) &&
              Math.sign(p.x) === Math.sign(x) &&
              fighter.groundY > 0.6 &&
              fighter.groundY < 1.8) {
            returnedByStair = true;
          }

          if (p.z > -2.6 && fighter.groundY < 0.1) {
            descended = true;
            break;
          }
        }

        expect(returnedByStair).toBe(true);
        expect(descended).toBe(true);
        expect(fighter.alive).toBe(true);
        expect(sim.recoveredFromEscape).toBe(0);
      } finally {
        sim.dispose();
      }
    }, 60_000);
  }

  it('keeps four idle fighters out of steel for 60 seconds', () => {
    const sim = new Sim(23);

    try {
      for (let i = 0; i < 4; i++) {
        sim.spawn(
          ROSTER[i % ROSTER.length]!,
          v(-3 + i * 2, 0, 5.65),
          Math.PI,
        );
      }

      let splashes = 0;
      sim.onEvent = event => {
        if (String(event.type) === 'STEEL_SPLASH') splashes++;
      };

      let entered = false;

      for (let i = 0; i < 3600; i++) {
        sim.step();

        for (const n of sim.npcs) {
          for (const id of PART_IDS) {
            if (!n.rag.has(id)) continue;
            const p = n.rag.pos(id);

            if (p.x >= STEEL.minX && p.x <= STEEL.maxX &&
                p.z >= STEEL.minZ && p.z <= STEEL.maxZ &&
                p.y < STEEL.surface + 0.1) {
              entered = true;
            }
          }
        }
      }

      expect(entered).toBe(false);
      expect(splashes).toBe(0);
      expect(sim.liveCount).toBe(4);
      expect(sim.recoveredFromEscape).toBe(0);
    } finally {
      sim.dispose();
    }
  }, 120_000);

  it('always returns finite navigation coordinates', () => {
    const points: V3[] = [
      ...SPAWNS,
      v(0, 0, 0),
      v(0, 2.2, -8),
      v(-8, 1.1, -4.8),
      v(8, 1.1, -4.8),
      v(8.5, 1.65, 2),
      v(0, 0, 8),
      v(NaN, 0, 0),
      v(0, Infinity, 0),
      v(0, 0, -Infinity),
    ];

    for (let x = -9.5; x <= 9.5; x += 0.5) {
      for (let z = -9.5; z <= 9.5; z += 0.5) {
        const p = v(x, floorHeight(x, z), z);

        for (const q of points) {
          for (const r of [route(p, q), route(q, p)]) {
            if (!Number.isFinite(r.x + r.y + r.z)) {
              throw new Error(`Invalid route at ${x}, ${z}`);
            }
          }
        }
      }
    }
  });
});
```

## Integration confidence

| Area | Confidence |
|---|---|
| Room dimensions, spawn clearance and slope calculations | High |
| Existing collision-group compatibility | High |
| Closed foundation and buried ramp intersections | High, subject to Rapier seam testing |
| Stair traversal by an upright fighter | Requires simulation verification |
| Crawling uphill | Requires motor tuning |
| Dog traversal | Requires the dog controller |
| 30 FPS on a midrange phone | Requires device profiling |

The biggest uncertainty is the existing locomotion controller on an incline. I would integrate the geometry, foot sampling and traversal tests before spending time on visual dressing.

The second uncertainty is the rendering budget. The proposed environment is deliberately inexpensive, but four active ragdolls, existing shadows, gore and two physics substeps still determine the actual frame rate.

**Verification status:** geometry was checked analytically against the supplied code. I did not execute the proposed tests or benchmark the scene. The workspace remains unchanged.