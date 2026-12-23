// Mouse and touch on the 3D view. Grabs start on movement or a short hold, so a tap only ever selects (or saws).
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { Dog } from '../sim/dog.ts';
import type { Npc } from '../sim/npc.ts';
import type { PartId, SeamId } from '../sim/rig.ts';
import type { Loose, Sim } from '../sim/sim.ts';
import type { Stage } from '../render/stage.ts';
export type Tool = 'grab' | 'look' | 'saw';
export interface Hit { npc?: Npc; part?: PartId; item?: Loose; dog?: Dog; at: THREE.Vector3 }
interface Ptr { x: number; y: number; x0: number; y0: number; t: number; hit: Hit | null; moved: boolean; mode: 'pending' | 'grab' | 'saw' | 'orbit' | 'dead'; button: number; seam?: SeamId }
export interface InputHooks { /** A click while the player is driving a fighter. */ punch(button: number): void; tap(hit: Hit | null, tool: Tool): void; grabbed(npc: Npc | null): void; released(npc: Npc | null): void; /** Saw travel in pixels. True once the joint is through. */ sawed(npc: Npc, seam: SeamId, px: number): boolean }

export class Input {
  tool: Tool = 'grab'; enabled = false; /** While driving, the pointer only turns the camera and clicks throw punches. */ driving = false; private p = new Map<number, Ptr>(); private stage: Stage; private sim: Sim; private el: HTMLElement; private hooks: InputHooks;
  private plane = new THREE.Plane(); private depth = 0; private pinch = 0; private mid = { x: 0, y: 0 }; private held: Npc | null = null;
  constructor(el: HTMLElement, stage: Stage, sim: Sim, hooks: InputHooks) {
    this.el = el; this.stage = stage; this.sim = sim; this.hooks = hooks;
    el.addEventListener('pointerdown', this.down); el.addEventListener('pointermove', this.move); el.addEventListener('pointerup', this.up);
    el.addEventListener('pointercancel', this.cancel); el.addEventListener('lostpointercapture', this.lost); el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('wheel', this.wheel, { passive: false }); addEventListener('blur', this.cancelAll); document.addEventListener('visibilitychange', () => { if (document.hidden) this.cancelAll(); });
  }
  /** Colliders, not meshes, so what you touch is what physics will pull. Touch gets a forgiving search ring. */
  pick(x: number, y: number, fat = 0): Hit | null {
    const tries: [number, number][] = [[0, 0]]; if (fat) for (const r of [fat * 0.5, fat]) for (let i = 0; i < 8; i++) tries.push([Math.cos(i * 0.785) * r, Math.sin(i * 0.785) * r]);
    for (const [dx, dy] of tries) {
      const r = this.stage.ray(x + dx, y + dy), h = this.sim.world.castRay(new RAPIER.Ray(r.origin, r.direction), 40, true, undefined, undefined, undefined, undefined, (c) => { const o = this.sim.owners.get(c.handle); return !!o && o.kind !== 'static'; });
      const o = h && this.sim.owners.get(h.collider.handle); if (!h || !o || o.kind === 'static') continue;
      const at = r.origin.clone().addScaledVector(r.direction, h.timeOfImpact); return o.kind === 'npc' ? { npc: o.npc, part: o.part, at } : o.kind === 'dog' ? { dog: o.dog, at } : { item: o.item, part: o.part, at };
    }
    return null;
  }
  private xy(e: PointerEvent | WheelEvent) { const b = this.el.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; }
  private down = (e: PointerEvent) => {
    if (!this.enabled) return; const { x, y } = this.xy(e); this.stage.seamHint = null; try { this.el.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    if (this.p.size >= 1) { this.endGrab(); for (const q of this.p.values()) { q.mode = 'orbit'; q.moved = true; /* part of a gesture now, so never a tap */ } this.p.set(e.pointerId, { x, y, x0: x, y0: y, t: performance.now(), hit: null, moved: true, mode: 'orbit', button: 0 }); this.pinch = 0; return; }
    if (this.driving) { this.p.set(e.pointerId, { x, y, x0: x, y0: y, t: performance.now(), hit: null, moved: false, mode: 'orbit', button: e.button }); if (e.pointerType === 'mouse') this.hooks.punch(e.button); return; }
    const touch = e.pointerType !== 'mouse', hit = e.button === 0 ? this.pick(x, y, touch ? 30 : 6) : null;
    const canGrab = hit && this.tool === 'grab', seam = this.tool === 'saw' && hit?.npc && hit.part ? (this.sim.seamFor(hit.npc, hit.part, hit.at) ?? undefined) : undefined; const q: Ptr = { x, y, x0: x, y0: y, t: performance.now(), hit, moved: false, mode: canGrab ? 'pending' : seam ? 'saw' : 'orbit', button: e.button, seam }; this.p.set(e.pointerId, q);
    if (canGrab) setTimeout(() => { if (this.p.get(e.pointerId) === q && q.mode === 'pending') this.beginGrab(q); }, 190);
  };
  private beginGrab(q: Ptr) {
    const h = q.hit!; const owner = h.item ? this.sim.npc(h.item.owner ?? null) : h.npc, body = h.dog ? h.dog.torso : h.part && owner ? owner.rag.parts[h.part].body : h.item!.body; if (!body.isEnabled()) { q.mode = 'dead'; return; }
    // Bodies move between touch and grab: take hold of the surface where the pointer is now if it's still there.
    const again = this.pick(q.x, q.y); const at = again && (again.item === h.item && again.npc === h.npc && again.dog === h.dog && again.part === h.part) ? again.at : new THREE.Vector3().copy(body.translation() as THREE.Vector3);
    if (!this.sim.startGrab(h.dog ? { dog: h.dog } : h.item ? { item: h.item, part: h.part } : { npc: h.npc!, part: h.part! }, at)) { q.mode = 'dead'; return; }
    q.mode = 'grab'; this.held = h.npc ?? null; this.depth = 0; this.plane.setFromNormalAndCoplanarPoint(this.stage.camera.getWorldDirection(new THREE.Vector3()), at); this.hooks.grabbed(this.held); this.drag(q);
  }
  private drag(q: Ptr) { const r = this.stage.ray(q.x, q.y), t = r.intersectPlane(this.plane, new THREE.Vector3()); if (t) { if (this.depth) t.addScaledVector(r.direction, this.depth); this.sim.moveGrab(t); } }
  private move = (e: PointerEvent) => {
    const { x, y } = this.xy(e), q = this.p.get(e.pointerId);
    if (!q && this.driving) { this.el.style.cursor = ''; return; }
    if (!q) { if (this.enabled && this.tool === 'saw' && e.pointerType === 'mouse') { const h = this.pick(x, y, 6), s = h?.npc && h.part ? this.sim.seamFor(h.npc, h.part, h.at) : null; this.stage.seamHint = s ? { npc: h!.npc!, seam: s } : null; } else if (this.enabled && e.pointerType === 'mouse') this.el.style.cursor = this.tool === 'grab' && this.pick(x, y, 6) ? 'grab' : ''; return; }
    const dx = x - q.x, dy = y - q.y; q.x = x; q.y = y; if (Math.hypot(x - q.x0, y - q.y0) > 7) q.moved = true;
    if (this.p.size >= 2) { const [a, b] = [...this.p.values()] as [Ptr, Ptr], d = Math.hypot(a.x - b.x, a.y - b.y), m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; if (this.pinch) { this.zoom(this.pinch / Math.max(20, d)); this.orbit(m.x - this.mid.x, m.y - this.mid.y); } this.pinch = d; this.mid = m; return; }
    if (q.mode === 'pending' && q.moved) this.beginGrab(q); else if (q.mode === 'grab') this.drag(q); else if (q.mode === 'saw' && q.moved) this.saw(q, Math.hypot(dx, dy)); else if (q.mode === 'orbit' && q.moved) this.orbit(dx, dy);
  };
  /** Back and forth over a joint. The operator's other hand holds the fighter still at that joint meanwhile. */
  private saw(q: Ptr, px: number) {
    const n = q.hit!.npc!, seam = q.seam!, j = n.rag.joints.get(seam); if (!j || !n.rag.seamLive(seam)) { this.endGrab(); q.mode = 'dead'; return; }
    if (!this.sim.grab) { this.sim.startGrab({ npc: n, part: j.spec.parent }, n.rag.point(j.spec.parent, j.a1)); this.held = n; this.hooks.grabbed(n); }
    this.stage.seamHint = { npc: n, seam }; if (this.hooks.sawed(n, seam, px)) { this.endGrab(); this.stage.seamHint = null; q.mode = 'dead'; }
  }
  orbit(dx: number, dy: number) { this.stage.orbited(); const k = 5.2 / Math.max(500, this.stage.w); this.stage.yaw -= dx * k; this.stage.pitch = Math.max(-0.05, Math.min(1.35, this.stage.pitch + dy * k)); }
  zoom(f: number) { this.stage.dist = Math.max(0.95, Math.min(12, this.stage.dist * f)); }
  private wheel = (e: WheelEvent) => { e.preventDefault(); if (this.sim.grab) { this.depth = Math.max(-5, Math.min(5, this.depth - Math.sign(e.deltaY) * 0.25)); for (const q of this.p.values()) if (q.mode === 'grab') this.drag(q); return; } this.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.002)); };
  private endGrab() { if (this.sim.grab) { const n = this.held; this.sim.releaseGrab(); this.held = null; this.hooks.released(n); } }
  private up = (e: PointerEvent) => { const q = this.p.get(e.pointerId); if (!q) return; this.p.delete(e.pointerId); this.pinch = 0; if (q.mode === 'grab' || (q.mode === 'saw' && q.moved)) { this.endGrab(); this.stage.seamHint = null; return; } if (this.driving) return; if (!q.moved && q.button === 0 && q.mode !== 'dead' && performance.now() - q.t < 450) this.hooks.tap(q.hit ?? this.pick(q.x, q.y, 6), this.tool); };
  private cancel = (e: PointerEvent) => { const q = this.p.get(e.pointerId); this.p.delete(e.pointerId); this.pinch = 0; if (q?.mode === 'grab' || q?.mode === 'saw') this.endGrab(); };
  private lost = (e: PointerEvent) => { if (this.p.has(e.pointerId)) this.cancel(e); };
  /** App switch, rotation, reset: let go of everything rather than leaving a fighter hanging in the air. */
  cancelAll = () => { this.p.clear(); this.pinch = 0; this.endGrab(); this.stage.seamHint = null; };
  /** A held pointer on a still-moving camera should keep its target fresh. */
  tick() { for (const q of this.p.values()) if (q.mode === 'grab') { if (!this.sim.grab) q.mode = 'dead'; else this.drag(q); } }
  get active() { return this.p.size; }
}
