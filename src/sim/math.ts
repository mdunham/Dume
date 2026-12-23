// Small allocation-light vector/quaternion helpers so the simulation has no renderer dependency.
export interface V3 { x: number; y: number; z: number }
export interface Q4 { x: number; y: number; z: number; w: number }

export const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });
export const add = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const mul = (a: V3, s: number): V3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const dot = (a: V3, b: V3) => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: V3, b: V3): V3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
export const len = (a: V3) => Math.hypot(a.x, a.y, a.z);
export const dist = (a: V3, b: V3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const flat = (a: V3): V3 => ({ x: a.x, y: 0, z: a.z });
export const norm = (a: V3): V3 => { const l = len(a) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; };
export const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => { const c = clamp(t, 0, 1); return c * c * (3 - 2 * c); };

export const Q_ID: Q4 = { x: 0, y: 0, z: 0, w: 1 };
export const qAxis = (x: number, y: number, z: number, a: number): Q4 => {
  const s = Math.sin(a / 2);
  return { x: x * s, y: y * s, z: z * s, w: Math.cos(a / 2) };
};
export const qx = (a: number) => qAxis(1, 0, 0, a);
export const qy = (a: number) => qAxis(0, 1, 0, a);
export const qz = (a: number) => qAxis(0, 0, 1, a);
export const qmul = (a: Q4, b: Q4): Q4 => ({
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
});
export const qinv = (q: Q4): Q4 => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });
export const qnorm = (q: Q4): Q4 => { const l = Math.hypot(q.x, q.y, q.z, q.w) || 1; return { x: q.x / l, y: q.y / l, z: q.z / l, w: q.w / l }; };
export const rot = (q: Q4, v: V3): V3 => {
  const tx = 2 * (q.y * v.z - q.z * v.y), ty = 2 * (q.z * v.x - q.x * v.z), tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + q.y * tz - q.z * ty,
    y: v.y + q.w * ty + q.z * tx - q.x * tz,
    z: v.z + q.w * tz + q.x * ty - q.y * tx,
  };
};
/** Rotation taking unit vector a to unit vector b. */
export const qFromTo = (a: V3, b: V3): Q4 => {
  const d = dot(a, b);
  if (d < -0.9999) {
    const ax = Math.abs(a.x) < 0.9 ? norm(cross(a, { x: 1, y: 0, z: 0 })) : norm(cross(a, { x: 0, y: 1, z: 0 }));
    return { ...ax, w: 0 };
  }
  const c = cross(a, b);
  return qnorm({ x: c.x, y: c.y, z: c.z, w: 1 + d });
};
export const qslerp = (a: Q4, b: Q4, t: number): Q4 => {
  const s = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1;
  return qnorm({ x: lerp(a.x, b.x * s, t), y: lerp(a.y, b.y * s, t), z: lerp(a.z, b.z * s, t), w: lerp(a.w, b.w * s, t) });
};
/** Mirror a joint rotation across the body's left/right plane. */
export const qmirror = (q: Q4): Q4 => ({ x: q.x, y: -q.y, z: -q.z, w: q.w });
export const yawOf = (q: Q4) => { const f = rot(q, { x: 0, y: 0, z: 1 }); return Math.atan2(f.x, f.z); };
export const wrapPi = (a: number) => { let r = (a + Math.PI) % (2 * Math.PI); if (r < 0) r += 2 * Math.PI; return r - Math.PI; };

/** Seeded generator. Every gameplay choice draws from one of these, never Math.random. */
export class Rng {
  s: number;
  constructor(seed: number) { this.s = seed >>> 0 || 1; }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number) { return a + (b - a) * this.next(); }
  pick<T>(xs: readonly T[]): T { return xs[Math.floor(this.next() * xs.length)]!; }
}
