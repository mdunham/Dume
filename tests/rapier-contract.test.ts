// Pins the Rapier behaviour the ragdoll relies on, including the per-axis limits reached through the raw joint set.
import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, expect, it } from 'vitest';
import { motor, setBallLimits } from '../src/sim/ragdoll.ts';

beforeAll(async () => { await RAPIER.init(); });
function arm(limits?: [number, number][]) {
  const w = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); w.timestep = 1 / 60;
  const p = w.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, 3, 0));
  const c = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 2.7, 0));
  w.createCollider(RAPIER.ColliderDesc.capsule(0.15, 0.05).setMass(2.5), c);
  const j = w.createImpulseJoint(RAPIER.JointData.spherical({ x: 0, y: 0, z: 0 }, { x: 0, y: 0.3, z: 0 }), p, c, true);
  if (limits) setBallLimits(j, limits);
  for (const a of [3, 4, 5]) RAPIER.SphericalImpulseJoint.prototype.configureMotorModel.call(j as never, a, RAPIER.MotorModel.ForceBased);
  for (const a of [3, 4, 5]) motor(j, a, 0, 0, 0, 0.3, 1);
  return { w, c, j };
}
const swing = (limits?: [number, number][]) => {
  const { w, c } = arm(limits); c.applyImpulse({ x: 0, y: 0, z: -25 }, true);
  let max = 0; for (let i = 0; i < 120; i++) { w.step(); const r = c.rotation(); max = Math.max(max, Math.abs(2 * Math.asin(r.x))); } w.free(); return max;
};
it('ball joints overextend without limits and stop at the authored limit with them', () => {
  expect(swing()).toBeGreaterThan(2.5);
  expect(swing([[-0.7, 0.7], [-0.5, 0.5], [-0.4, 0.4]])).toBeLessThan(0.8);
});
it('per-axis motors converge on a quaternion target', () => {
  const { w, c, j } = arm(); const q = { x: -0.5, y: 0.2, z: 0.3 };
  [q.x, q.y, q.z].forEach((v, i) => motor(j, 3 + i, 2 * Math.asin(v), 0, 900, 40, 500));
  for (let i = 0; i < 240; i++) w.step();
  const r = c.rotation(); expect(Math.hypot(r.x - q.x, r.y - q.y, r.z - q.z)).toBeLessThan(0.06); w.free();
});
it('motor force caps hold', () => {
  const { w, c, j } = arm(); [0, 1, 2].forEach((i) => motor(j, 3 + i, i ? 0 : 1.5, 0, 900, 40, 0.5));
  for (let i = 0; i < 240; i++) w.step(); expect(Math.abs(c.rotation().x)).toBeLessThan(0.15); w.free();
});
