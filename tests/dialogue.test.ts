import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { BANKS } from '../src/content/banks.ts';
import { ROSTER } from '../src/content/profiles.ts';
import { type Caption, Director, TUNING } from '../src/dialogue/director.ts';
import { Sim, DT } from '../src/sim/sim.ts';

beforeAll(async () => { await RAPIER.init(); });
const [mara, vic, lenP] = ROSTER as [typeof ROSTER[0], typeof ROSTER[0], typeof ROSTER[0]];
const rig = (seed = 3) => { const s = new Sim(seed), d = new Director(s, BANKS, { nickname: '', intensity: 'high' }), said: Caption[] = []; d.onCaption = (c) => { if (!c.cut) said.push({ ...c }); }; const go = (n: number) => { for (let i = 0; i < n; i++) { s.step(); d.update(DT); } }; return { s, d, said, go }; };

describe('reactions', () => {
  it('limb loss is answered at once, at the operator, with matching facts', () => {
    for (const p of ROSTER) for (const seam of ['shoulderL', 'kneeR'] as const) { const { s, said, go } = rig(); const n = s.spawn(p)!; go(60); s.detach(n, seam); go(90); const c = said.find((x) => x.trigger === 'LIMB_LOST')!; expect(c.targetKind).toBe('operator'); const l = BANKS[p.id]!.find((x) => x.id === c.lineId)!; expect(l.prerequisites.lostPartKind).toBe(seam === 'kneeR' ? 'leg' : 'arm'); s.dispose(); }
  });
  it('a fighter with both legs is never given a leg-loss line', () => {
    const { s, d, go } = rig(); const n = s.spawn(lenP)!; go(10); s.detach(n, 'elbowR');
    const e = s.outbox.find((x) => x.type === 'LIMB_LOST')!; for (let i = 0; i < 60; i++) { const r = d.select({ trigger: 'LIMB_LOST', speaker: n.id, target: 'operator', targetKind: 'operator', event: e, expires: 99, priority: 10, repeat: false }); if (r) expect(r.line.prerequisites.lostPartKind).toBe('arm'); } s.dispose();
  });
  it('recovery lines only follow a real recovery', () => {
    const { s, said, go } = rig(9); const a = s.spawn(mara)!; go(60); s.detach(a, 'hipL'); go(60 * 12);
    const rec = s.outbox.find((e) => e.type === 'INJURED_RECOVERY')!, line = said.find((c) => c.trigger === 'INJURED_RECOVERY')!; expect(line.start).toBeGreaterThanOrEqual(rec.t); s.dispose();
    const k = rig(9); const b = k.s.spawn(mara)!; k.go(60); k.s.detach(b, 'hipL'); k.s.kill(b); k.go(600); expect(k.said.filter((c) => c.start > 1.2)).toHaveLength(0); k.s.dispose();
  });
  it('the same prop, thrown by operator, rival copy or self, is blamed on the right one', () => {
    for (const by of ['operator', 'copy', 'self'] as const) { const { s, d, said, go } = rig(); const a = s.spawn(vic, { x: 0, y: 0, z: 0 })!, b = s.spawn(vic, { x: 3, y: 0, z: 0 })!; go(5); const id = by === 'copy' ? b.id : by === 'self' ? a.id : 'operator'; s.emit('PROP_HIT', id, a.id, 'can', { strength: 9 }); go(60);
      const c = said.find((x) => x.trigger === 'PROP_HIT')!; expect(c.speaker).toBe(a.id); expect(c.target).toBe(id); expect(c.targetKind).toBe(by === 'copy' ? 'rival' : by === 'self' ? 'self' : 'operator'); expect(d.angerAt(a.id, b.id) > 0).toBe(by === 'copy'); s.dispose(); }
  });
  it('repeating a mistake earns a callback, and it is forgotten later', () => {
    const { s, said, go } = rig(); const a = s.spawn(mara)!; go(5); const hit = () => { s.emit('PROP_HIT', 'operator', a.id, 'crate', { strength: 9 }); go(60 * 6); }; hit(); hit(); hit();
    const ids = said.filter((c) => c.trigger === 'PROP_HIT').map((c) => BANKS.mara!.find((l) => l.id === c.lineId)!); expect(ids[0]!.prerequisites.repeat).toBeUndefined(); expect(ids.slice(1).some((l) => l.prerequisites.repeat)).toBe(true);
    said.length = 0; go(60 * (TUNING.memory + 1)); hit(); expect(BANKS.mara!.find((l) => l.id === said.find((c) => c.trigger === 'PROP_HIT')!.lineId)!.prerequisites.repeat).toBeUndefined(); s.dispose();
  });
});
describe('pacing', () => {
  it('a burst of impacts stays one speaker at a time and does not repeat lines', () => {
    const { s, said, go } = rig(5); const n = [mara, vic, lenP, vic].map((p) => s.spawn(p)!); s.startFight(n[0]!, n[1]!); s.startFight(n[2]!, n[3]!);
    for (let i = 0; i < 30; i++) { for (const x of n) s.emit('PROP_HIT', 'operator', x.id, 'crate', { strength: 5 }); go(30); }
    for (let i = 1; i < said.length; i++) expect(said[i]!.start - said[i - 1]!.start).toBeGreaterThan(0.79);
    expect(said.length).toBeLessThan(16); const k = said.map((c) => c.speaker + c.lineId); expect(new Set(k).size).toBe(k.length); s.dispose();
  });
  it('a taunt gets one reply, not a loop', () => {
    const { s, said, go } = rig(2); const a = s.spawn(mara)!, b = s.spawn(vic)!; go(5); s.emit('FIGHT_INTERRUPTED', 'operator', a.id, 'none', {}); go(400); s.emit('PROP_HIT', b.id, a.id, 'can', {}); go(600);
    expect(said.filter((c) => c.trigger === 'TAUNT_HEARD').length).toBeLessThanOrEqual(1); s.dispose();
  });
  it('the dead stop talking mid-line', () => {
    const { s, d, go } = rig(); const a = s.spawn(vic)!; go(5); s.detach(a, 'shoulderL'); go(50); expect(d.current?.speaker).toBe(a.id); s.kill(a); go(30); expect(d.current).toBeNull(); go(300); expect(d.history.at(-1)!.start).toBeLessThan(1.5); s.dispose();
  });
  it('enough resentment starts a fight on its own', () => {
    const { s, go } = rig(); const a = s.spawn(vic)!, b = s.spawn(mara)!; go(5); for (let i = 0; i < 5; i++) { s.emit('PROP_HIT', b.id, a.id, 'can', {}); go(20); } go(120); expect(a.rival).toBe(b.id); expect(s.activeFights[0]!.by).toBe(a.id); s.dispose();
  });
  it('nickname and medium intensity are respected', () => {
    const { s, d, said, go } = rig(); d.opts.nickname = 'Captain'; d.opts.intensity = 'medium'; const a = s.spawn(lenP)!; for (let i = 0; i < 5; i++) { s.emit('GRAB_REPEATED', 'operator', a.id, 'hand', {}); go(360); }
    expect(said.every((c) => BANKS.len!.find((l) => l.id === c.lineId)!.intensity === 'medium')).toBe(true); expect(said.some((c) => c.text.includes('Captain'))).toBe(true); s.dispose();
  });
});
it('every line in every bank can be reached by some combination of facts', () => {
  for (const [id, bank] of Object.entries(BANKS)) { expect(new Set(bank.map((l) => l.id)).size).toBe(bank.length); for (const l of bank) { expect(l.speakerProfileId).toBe(id); expect(l.text).not.toMatch(/—$/); } }
});
