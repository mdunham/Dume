import { check, finish, launch, open } from './lib.mjs';
const out = process.argv[2], b = await launch(), ctx = await b.newContext({ viewport: { width: 1100, height: 700 } }), p = await open(ctx); await p.click('#go');
await p.evaluate(async () => { const { game, stage } = window.__dume; stage.setQuality('high'); stage.adaptive.enabled = false; game.reset(['mara', 'len'], 31); const n = game.sim.npcs; game.pick(n[0].id); game.sim.startFight(n[0], n[1]); await new Promise((r) => setTimeout(r, 1800)); });
const force = (lod) => p.evaluate(async (lod) => { const { stage } = window.__dume; stage.tier = { ...stage.tier, lodBias: { fight: 0.05, far: 99 }[lod] }; await new Promise((r) => setTimeout(r, 250)); }, lod);
// Skinned the way the graphics card does it: no triangle may stretch across a cut, and the skin has to stay on its physics body.
const snap = () => p.evaluate(() => {
  const { game, stage } = window.__dume, v = stage.views.get(game.sim.npcs[0].id), n = v.npc, r = { lod: v.lod, off: 0, drawn: [], caps: v.openCaps.slice().sort(), wounds: v.wounds.visible, edge: 0 };
  for (const [id, part] of Object.entries(n.rag.parts)) { const g = v.partGroup(id), t = part.body.translation(); r.off = Math.max(r.off, Math.hypot(g.position.x - t.x, g.position.y - t.y, g.position.z - t.z)); }
  v.root.updateMatrixWorld(true); v.root.traverse((o) => { if (!o.isSkinnedMesh || !o.visible) return; r.drawn.push(o.name); o.skeleton.update(); const G = o.geometry, I = G.index, V = o.position.clone(), P = []; const at = (i) => (P[i] ??= o.getVertexPosition(i, V.clone())); for (let i = 0; i < I.count; i += 3) for (let k = 0; k < 3; k++) r.edge = Math.max(r.edge, at(I.getX(i + k)).distanceTo(at(I.getX(i + ((k + 1) % 3))))); });
  return r;
});
for (const [when, caps] of [['whole and fighting', 0], ['after losing an arm at the elbow', 2], ['and a leg at the hip', 4]]) {
  if (caps === 2) await p.evaluate(() => { const { game } = window.__dume; game.sim.detach(game.sim.npcs[0], 'elbowL'); }); if (caps === 4) await p.evaluate(() => { const { game } = window.__dume; game.sim.detach(game.sim.npcs[0], 'hipR'); }); if (caps) await p.waitForTimeout(1300);
  const s = {}; for (const l of ['far', 'fight']) { await force(l); s[l] = await snap(); if (out) await p.screenshot({ path: `${out}/lod-${when.split(' ').pop()}-${l}.png` }); }
  check(`${when}: the body switches between both levels`, s.far.lod === 'far' && s.fight.lod === 'fight' && s.far.drawn.every((x) => /^far_|wounds/.test(x)) && s.fight.drawn.every((x) => /^skin_|wounds/.test(x)), `${s.far.drawn} | ${s.fight.drawn}`);
  check('  same wound faces on both', s.far.caps.join() === s.fight.caps.join() && s.fight.caps.length === caps && s.fight.wounds === caps > 0 && s.far.wounds === caps > 0, s.fight.caps.join() || 'none');
  check('  the skeleton sits on the physics', Math.max(s.far.off, s.fight.off) < 0.12, `${Math.max(s.far.off, s.fight.off).toFixed(3)} m while moving`); check('  no skin stretches across the room', s.fight.edge < 0.45 && s.far.edge < 0.65, `${s.fight.edge.toFixed(2)} m, ${s.far.edge.toFixed(2)} m`);
}
const odd = await p.evaluate(async () => { const { game, stage } = window.__dume, all = []; for (const id of ['mara', 'vic', 'len', 'boone', 'dusty', 'roz']) { game.reset([id], 5); await new Promise((r) => setTimeout(r, 120)); const v = stage.views.get(game.sim.npcs[0].id), w = v.skins.map((s) => s.near.morphTargetInfluences?.length ?? 0); all.push(`${id}:${Math.max(...w)}`); } return all; }); check('every fighter has its five expressions', odd.every((x) => x.endsWith(':5')), odd.join(' '));
check('no console errors', !p.errs.length, p.errs.slice(0, 3).join(' | ')); await finish(b);
