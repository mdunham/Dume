// What a line sounds like, as opposed to how it reads. Shared by the recorder and the game, so a caption always finds its own recording.
export interface Said { rival?: string | undefined; prop?: string | undefined; limb?: string | undefined }
/** Everyone calls the player "boss" out loud. A nickname only shows in the caption. */
export function spoken(text: string, b: Said): string {
  const bind: Record<string, string | undefined> = { operator: 'boss', rival: b.rival, prop: b.prop, limb: b.limb };
  const s = text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => bind[k] ?? ''); return s.charAt(0).toUpperCase() + s.slice(1);
}
/** Short, stable name for a recording. */
export function voiceKey(said: string): string { let h = 0xcbf29ce484222325n; for (const c of new TextEncoder().encode(said)) h = BigInt.asUintN(64, (h ^ BigInt(c)) * 0x100000001b3n); return h.toString(36).slice(-8); }
/** Every way a line can come out, given who can be in the room and what can be thrown. */
export function variants(l: { text: string; trigger: string; prerequisites: Record<string, unknown> }, names: Record<string, string>): string[] {
  const p = l.prerequisites, has = (k: string) => l.text.includes(`{{${k}}}`), limbs = ['arm', 'leg'];
  const rival = !has('rival') ? [undefined] : p.rivalProfile ? [names[p.rivalProfile as string]] : Object.values(names), limb = !has('limb') ? [undefined] : p.lostPartKind ? [p.lostPartKind as string] : limbs, prop = !has('prop') ? [undefined] : p.ownLimb ? limbs : ['crate', 'can', 'knife', ...limbs];
  return rival.flatMap((r) => limb.flatMap((m) => prop.map((q) => spoken(l.text, { rival: r, limb: m, prop: q }))));
}
