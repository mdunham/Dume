// The rig contract. Every fighter, LOD and detached piece shares these part ids, joint ids and anchors.
// Bind pose: standing, arms straight down, facing +Z, feet at y=0, metres. Left is +X.
import type { V3 } from './math.ts';

export const PART_IDS = ['pelvis', 'chest', 'head', 'upperArmL', 'upperArmR', 'foreArmL', 'foreArmR', 'thighL', 'thighR', 'shinL', 'shinR'] as const;
export type PartId = (typeof PART_IDS)[number];
export const SEAM_IDS = ['shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'hipL', 'hipR', 'kneeL', 'kneeR'] as const;
export type SeamId = (typeof SEAM_IDS)[number];
export type JointId = 'waist' | 'neck' | SeamId;
export type Side = 'L' | 'R';

export interface ColliderSpec { shape: 'capsule' | 'ball' | 'box'; offset: V3; r?: number; hh?: number; half?: V3 }
export interface PartSpec { id: PartId; center: V3; mass: number; colliders: ColliderSpec[]; core: boolean }
export interface JointSpec {
  id: JointId; parent: PartId; child: PartId; anchor: V3;
  kind: 'ball' | 'hinge';
  /** ball: [x, y, z] ranges in radians for the child in the parent frame. hinge: single x range. */
  limits: [number, number][];
  /** Peak muscle torque in N·m. */
  torque: number;
  /** Inertia of everything hanging off this joint, about its anchor. Scales muscle stiffness so poses hold against gravity. */
  inertia: number;
}
export interface RigSpec {
  parts: Record<PartId, PartSpec>; joints: JointSpec[]; mass: number;
  standHeight: number; thighLen: number; shinLen: number; armLen: number; scale: number; bulk: number;
}
export interface BodyShape { height: number; bulk: number; mass: number; shoulders: number; legs?: number }

const mirror = (v: V3): V3 => ({ x: -v.x, y: v.y, z: v.z });
const flip = ([a, b]: [number, number]): [number, number] => [-b, -a];

export function buildRig(s: BodyShape): RigSpec {
  const k = s.height / 1.8, b = s.bulk * k, sh = s.shoulders;
  const y = { ankle: 0.075 * k, knee: 0.5 * k, hip: 0.93 * k, pelvis: 1.0 * k, waist: 1.12 * k, chest: 1.32 * k, shoulder: 1.47 * k, neck: 1.54 * k, head: 1.68 * k, elbow: 1.17 * k, wrist: 0.92 * k };
  const hx = 0.1 * k * Math.sqrt(s.bulk), sx = 0.205 * k * sh;
  const m = s.mass / 75;
  const cap = (r: number, hh: number, offset: V3 = { x: 0, y: 0, z: 0 }): ColliderSpec => ({ shape: 'capsule', r, hh, offset });
  const parts = {} as Record<PartId, PartSpec>;
  const put = (id: PartId, center: V3, mass: number, core: boolean, ...colliders: ColliderSpec[]) => { parts[id] = { id, center, mass: mass * m, core, colliders }; };
  put('pelvis', { x: 0, y: y.pelvis, z: 0 }, 12, true, { shape: 'box', offset: { x: 0, y: 0, z: 0 }, half: { x: 0.14 * b, y: 0.095 * k, z: 0.095 * b } });
  put('chest', { x: 0, y: y.chest, z: 0 }, 25, true, { shape: 'box', offset: { x: 0, y: 0.01, z: 0 }, half: { x: 0.165 * b, y: 0.18 * k, z: 0.105 * b } });
  put('head', { x: 0, y: y.head, z: 0.01 }, 5, true, cap(0.1 * k, 0.035 * k));
  const armC: V3 = { x: sx, y: (y.shoulder + y.elbow) / 2, z: 0 };
  const foreC: V3 = { x: sx, y: (y.elbow + y.wrist) / 2, z: 0 };
  const thighC: V3 = { x: hx, y: (y.hip + y.knee) / 2, z: 0 };
  const shinC: V3 = { x: hx, y: (y.knee + y.ankle) / 2, z: 0 };
  for (const side of ['L', 'R'] as const) {
    const f = side === 'L' ? (v: V3) => v : mirror;
    put(`upperArm${side}`, f(armC), 2.6, false, cap(0.05 * b, 0.1 * k));
    put(`foreArm${side}`, f(foreC), 2.2, false, cap(0.04 * b, 0.085 * k), { shape: 'ball', r: 0.06 * b, offset: { x: 0, y: -0.2 * k, z: 0 } });
    put(`thigh${side}`, f(thighC), 8, false, cap(0.075 * b, 0.135 * k));
    put(`shin${side}`, f(shinC), 4.8, false, cap(0.05 * b, 0.14 * k),
      { shape: 'ball', r: 0.06 * k, offset: { x: 0, y: y.ankle - shinC.y - 0.015 * k, z: 0 } },
      { shape: 'ball', r: 0.04 * k, offset: { x: 0, y: y.ankle - shinC.y - 0.035 * k, z: 0.13 * k } });
  }
  const T = Math.sqrt(m) * (0.7 + 0.3 * s.bulk);
  const specs: Omit<JointSpec, 'inertia'>[] = [
    { id: 'waist', parent: 'pelvis', child: 'chest', anchor: { x: 0, y: y.waist, z: 0 }, kind: 'ball', limits: [[-0.5, 0.9], [-0.6, 0.6], [-0.45, 0.45]], torque: 260 * T },
    { id: 'neck', parent: 'chest', child: 'head', anchor: { x: 0, y: y.neck, z: 0 }, kind: 'ball', limits: [[-0.6, 0.6], [-1.0, 1.0], [-0.5, 0.5]], torque: 35 * T },
  ];
  for (const side of ['L', 'R'] as const) {
    const f = side === 'L' ? (v: V3) => v : mirror;
    const l = side === 'L' ? (r: [number, number]) => r : flip;
    specs.push(
      { id: `shoulder${side}`, parent: 'chest', child: `upperArm${side}`, anchor: f({ x: sx, y: y.shoulder, z: 0 }), kind: 'ball', limits: [[-2.8, 0.9], l([-1.5, 1.5]), l([-0.6, 2.4])], torque: 95 * T },
      { id: `elbow${side}`, parent: `upperArm${side}`, child: `foreArm${side}`, anchor: f({ x: sx, y: y.elbow, z: 0 }), kind: 'hinge', limits: [[-2.45, 0]], torque: 70 * T },
      { id: `hip${side}`, parent: 'pelvis', child: `thigh${side}`, anchor: f({ x: hx, y: y.hip, z: 0 }), kind: 'ball', limits: [[-2.1, 0.55], l([-0.6, 0.6]), l([-0.4, 0.9])], torque: 240 * T },
      { id: `knee${side}`, parent: `thigh${side}`, child: `shin${side}`, anchor: f({ x: hx, y: y.knee, z: 0 }), kind: 'hinge', limits: [[0, 2.4]], torque: 200 * T },
    );
  }
  const reach = (id: PartId): PartId[] => [id, ...specs.filter((j) => j.parent === id).flatMap((j) => reach(j.child))];
  const joints: JointSpec[] = specs.map((j) => ({ ...j, inertia: Math.max(0.06, reach(j.child).reduce((a, id) => { const c = parts[id].center; return a + parts[id].mass * ((c.x - j.anchor.x) ** 2 + (c.y - j.anchor.y) ** 2 + 0.004); }, 0)) }));
  const mass = Object.values(parts).reduce((a, p) => a + p.mass, 0);
  return { parts, joints, mass, standHeight: y.pelvis * 0.975, thighLen: y.hip - y.knee, shinLen: y.knee - y.ankle, armLen: y.shoulder - y.wrist + 0.08 * k, scale: k, bulk: s.bulk };
}

export const SEAM_CHILD: Record<SeamId, PartId> = {
  shoulderL: 'upperArmL', shoulderR: 'upperArmR', elbowL: 'foreArmL', elbowR: 'foreArmR',
  hipL: 'thighL', hipR: 'thighR', kneeL: 'shinL', kneeR: 'shinR',
};
export const SEAM_PARENT: Record<SeamId, PartId> = {
  shoulderL: 'chest', shoulderR: 'chest', elbowL: 'upperArmL', elbowR: 'upperArmR',
  hipL: 'pelvis', hipR: 'pelvis', kneeL: 'thighL', kneeR: 'thighR',
};
export const isArmSeam = (s: SeamId) => s.startsWith('shoulder') || s.startsWith('elbow');
export const seamSide = (s: SeamId): Side => (s.endsWith('L') ? 'L' : 'R');
