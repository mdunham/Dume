import type { FighterProfile } from '../content/schema.ts';
import { ROSTER } from '../content/profiles.ts';
import type { Caption } from '../dialogue/director.ts';
import type { Npc, Press } from '../sim/npc.ts';
import type { PropKind } from '../sim/sim.ts';
import type { Settings } from '../app/settings.ts';
import type { Tool } from './input.ts';

const I = {
  grab: '<path d="M8 13V6.5a1.5 1.5 0 0 1 3 0V11m0-1V5a1.5 1.5 0 0 1 3 0v6m0-4.500a1.500 1.500 0 0 1 3 0V12m0-2a1.500 1.500 0 0 1 3 0v4.500c0 3.500-2.500 6-6 6h-1.500c-2 0-3.300-.8-4.300-2.300L4.500 13.500a1.500 1.500 0 0 1 2.500-1.600L8 13"/>',
  look: '<path d="M4 12a8 8 0 0 1 14-5.300L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.300L4 15m0 5v-5h5"/>',
  saw: '<path d="M3 15 17 5l4 4-12 9-1.500-2-1 2.500-1.500-2-1 2zM17 5l2-2 4 4-2 2"/>',
  crate: '<path d="M4 5h16v14H4zM4 9h16M4 15h16M9 5v14M15 5v14"/>', can: '<path d="M6 7v11c0 1.500 2.700 2.500 6 2.500s6-1 6-2.500V7M6 7c0 1.400 2.700 2.500 6 2.500S18 8.400 18 7s-2.700-2.500-6-2.500S6 5.600 6 7M6 7c0-4 12-4 12 0"/>',
  knife: '<path d="M4 20l5.500-5.500M8 13l3 3L21 5V3h-2z"/>', dog: '<path d="M4 9l3-5 3 3h4l3-3 3 5-2 3v3c0 3-3 5-6 5s-6-2-6-5v-3zM9.500 11v.5M14.500 11v.5M10 15.500l1 1 1-1 1 1 1-1"/>', drive: '<path d="M8 9h8a5 5 0 0 1 5 5v1.500a2.500 2.500 0 0 1-4.500 1.500L15 15H9l-1.500 2A2.500 2.500 0 0 1 3 15.500V14a5 5 0 0 1 5-5zM7.500 11.500v2M6.500 12.500h2M16 12.500h.5"/>', fist: '<path d="M6 11V8a1.500 1.500 0 0 1 3 0 1.500 1.500 0 0 1 3 0 1.500 1.500 0 0 1 3 0 1.500 1.500 0 0 1 3 0v6c0 3-2.500 5-6 5s-6-2-6-5v-1h5"/>', heavy: '<path d="M12 3l2 5 5-2-2 5 5 2-5 2 2 5-5-2-2 5-2-5-5 2 2-5-5-2 5-2-2-5 5 2z"/>', kick: '<path d="M8 3v8l-2 5v4h13c0-3-3-4-6-4.500V3M8 7h5"/>',
  pause: '<path d="M8 5v14M16 5v14"/>', play: '<path d="M7 4.500v15l12-7.500z"/>', slow: '<circle cx="12" cy="13" r="8"/><path d="M12 13 9 9M9 2h6"/>', step: '<path d="M6 5v14l9-7zM19 5v14"/>', reset: '<path d="M4 11a8 8 0 1 1 2 6M4 5v6h6"/>',
  sound: '<path d="M4 9.500v5h4l5 4v-13l-5 4zM16.500 9a4 4 0 0 1 0 6M19 6.500a8 8 0 0 1 0 11"/>', mute: '<path d="M4 9.500v5h4l5 4v-13l-5 4zM17 9.500l5 5m0-5-5 5"/>', full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', gear: '<path d="M4 7h9m5 0h2M4 17h2m5 0h9"/><circle cx="15.500" cy="7" r="2.500"/><circle cx="8.500" cy="17" r="2.500"/>',
};
const ic = (k: keyof typeof I) => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`;
export interface HudActions { spawn(p: FighterProfile): void; fight(): void; drop(k: PropKind): void; dog(): void; drive(): void; next(): void; release(): void; press(p: Press): void; stick(x: number, y: number): void; tool(t: Tool): void; pause(): void; slow(): void; step(): void; reset(): void; sound(): void; fullscreen(): void; ko(): void; kill(): void; remove(): void; setting(s: Partial<Settings>): void; any(): void }
const MOOD: Record<string, string> = { ko: 'Out cold', dead: 'Dead. Passively.', held: 'Being held against their will', celebrate: 'Insufferable', down: 'On the floor', getup: 'Getting up about it', crawl: 'Coming for you on the floor', fetch: 'Looking for something to throw', grapple: 'Removing something that isn’t theirs', flee: 'Regretting everything' };

export class Hud {
  root: HTMLElement; private q = <T extends HTMLElement>(s: string) => this.root.querySelector<T>(s)!;
  private tags = new Map<string, { el: HTMLElement; name: HTMLElement; bar: HTMLElement; w: string; c: string; on: boolean }>(); private tagRoot: HTMLElement; private capKey = -1; private capText = ''; private last: Record<string, string> = {};
  constructor(root: HTMLElement, tagRoot: HTMLElement, a: HudActions, s: Settings) {
    this.root = root; this.tagRoot = tagRoot;
    root.innerHTML = `<div class="tl" role="group" aria-label="Send in a fighter">${ROSTER.map((p, i) => `<button class="spawn" data-spawn="${p.id}" aria-label="Send in ${p.displayName}" title="${p.displayName}, ${p.alias} (${i + 1})"><img src="${import.meta.env.BASE_URL}${p.assets.portrait}" alt="" width="42" height="42"><span>${p.displayName}</span></button>`).join('')}<span class="count" id="count"></span></div>
<div class="tr"><button id="snd" class="ib" aria-label="Sound"></button><button id="full" class="ib" aria-label="Full screen" title="Full screen">${ic('full')}</button><button id="set" class="ib" aria-label="Settings" title="Settings">${ic('gear')}</button></div>
<div class="bl" role="group" aria-label="Pointer tool"><button class="ib" data-tool="grab" title="Grab (G)">${ic('grab')}Grab</button><button class="ib" data-tool="look" title="Look around (L)">${ic('look')}Look</button><button class="ib saw" data-tool="saw" title="Workshop saw: tap a limb to take it off, or hold a joint and saw back and forth (X)">${ic('saw')}Saw</button></div>
<div class="bc"><button class="ib drop" data-drop="crate" aria-label="Drop a crate" title="Drop a crate (C)">${ic('crate')}<span>Crate</span></button><button class="ib drop" data-drop="can" aria-label="Drop a paint can" title="Drop a paint can (V)">${ic('can')}<span>Can</span></button><button id="fight" class="ib fight"><span>Fight</span><small></small></button><button class="ib drop" data-drop="knife" aria-label="Drop a knife" title="Drop a knife. They will find a use for it (N)">${ic('knife')}<span>Knife</span></button><button class="ib dog" id="dog" aria-label="Unleash the dog" title="Unleash the dog (B)">${ic('dog')}<span>Dog</span></button></div>
<div class="br" role="group" aria-label="Time"><button id="pause" class="ib" title="Pause (Space)"></button><button id="slow" class="ib" title="Slow motion (S)">${ic('slow')}Slow</button><button id="step" class="ib" title="One frame (.)">${ic('step')}Step</button><button id="reset" class="ib" title="Reset (R)">${ic('reset')}Reset</button></div>
<div class="drv panel" id="drv" hidden><b></b><button id="nxt" title="Next fighter (Tab)">Next</button><button id="rel" title="Let go (Esc)">Let go</button></div>
<div class="pad" id="pad" hidden><div class="stk" id="stk" aria-label="Move"><i></i></div><div class="hits"><button class="ib" data-press="grab">${ic('grab')}Grab</button><button class="ib" data-press="kick">${ic('kick')}Kick</button><button class="ib" data-press="heavy">${ic('heavy')}Heavy</button><button class="ib punch" data-press="punch">${ic('fist')}Punch</button></div></div>
<div class="combo" id="combo" aria-hidden="true"><b></b><span></span></div>
<div class="paused" id="paused" hidden></div><div class="hint" id="hint" hidden></div><div class="cap" id="cap" role="status" aria-live="polite" hidden></div>
<section class="card panel" id="card" hidden aria-label="Selected fighter"><h2></h2><p></p><div class="meter hot"><span>Temper</span><i><u></u></i></div><div class="meter"><span>Stamina</span><i><u></u></i></div><button id="drive" class="ib take" title="Take control (T)">${ic('drive')}Take control</button><div class="row"><button id="ko" title="Knock out">KO</button><button id="kill" class="kill" title="Leaves the body where it falls">Kill</button><button id="rm" title="Take them off the floor">Remove</button></div></section>
<div class="toast panel" id="toast" hidden><span></span><button></button></div><pre class="dbg" id="dbg" hidden></pre>
<dialog id="dlg" aria-labelledby="dlgt"><h2 id="dlgt">Settings</h2>
<label class="f"><span>Music<small>Drops when someone talks</small></span><select data-s="music"><option value="3">Loud</option><option value="2">Normal</option><option value="1">Quiet</option><option value="0">Off</option></select></label>
<label class="f"><span>Gore<small>Missing limbs always show</small></span><select data-s="gore"><option value="3">Extra</option><option value="2">High</option><option value="1">Light</option><option value="0">No blood</option></select></label>
<label class="f"><span>Insults</span><select data-s="roast"><option value="high">Vicious</option><option value="medium">Merely rude</option><option value="off">Silent</option></select></label>
<label class="f"><span>What they call you<small>Stays on this device</small></span><input type="text" data-s="nickname" maxlength="16" placeholder="boss" autocomplete="off" spellcheck="false"></label>
<label class="f"><span>Graphics<small>Never changes the physics</small></span><select data-s="quality"><option value="auto">Automatic</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></label>
<label class="f"><span>Captions</span><select data-s="captions"><option value="normal">Normal</option><option value="large">Large</option></select></label>
<label class="f"><span>Camera</span><select data-s="camera"><option value="action">Action</option><option value="steady">Steady</option></select></label>
<label class="f"><span>Technical view<small>Colliders, joints and timings</small></span><select data-s="debug"><option value="0">Off</option><option value="1">On</option></select></label>
<div class="row"><button id="done" class="big" style="min-width:120px;height:48px">Done</button></div></dialog>`;
    const on = (sel: string, f: () => void) => this.q(sel).addEventListener('click', () => { a.any(); f(); });
    root.querySelectorAll<HTMLElement>('[data-spawn]').forEach((b) => b.addEventListener('click', () => { a.any(); a.spawn(ROSTER.find((p) => p.id === b.dataset.spawn)!); }));
    root.querySelectorAll<HTMLElement>('[data-tool]').forEach((b) => b.addEventListener('click', () => { a.any(); a.tool(b.dataset.tool as Tool); }));
    root.querySelectorAll<HTMLElement>('[data-drop]').forEach((b) => b.addEventListener('click', () => { a.any(); a.drop(b.dataset.drop as PropKind); }));
    root.querySelectorAll<HTMLElement>('[data-press]').forEach((b) => b.addEventListener('pointerdown', (e) => { e.preventDefault(); a.press(b.dataset.press as Press); b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 90); }));
    on('#dog', a.dog); on('#drive', a.drive); on('#nxt', a.next); on('#rel', a.release); this.stickOn(a);
    const how = (t: boolean) => { this.touch = t; root.classList.toggle('touch', t); }; how(matchMedia('(pointer:coarse)').matches); addEventListener('pointerdown', (e) => how(e.pointerType !== 'mouse'), { capture: true });
    on('#fight', a.fight); on('#pause', a.pause); on('#slow', a.slow); on('#step', a.step); on('#reset', a.reset); on('#snd', a.sound); on('#full', a.fullscreen); on('#ko', a.ko); on('#kill', a.kill); on('#rm', a.remove);
    const dlg = this.q<HTMLDialogElement>('#dlg'); on('#set', () => dlg.showModal()); on('#done', () => dlg.close()); dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-s]').forEach((el) => { const k = el.dataset.s as keyof Settings, num = k === 'gore' || k === 'music', bool = k === 'debug'; el.value = bool ? (s[k] ? '1' : '0') : String(s[k]); el.addEventListener('change', () => a.setting({ [k]: num ? Number(el.value) : bool ? el.value === '1' : el.value.trim() } as Partial<Settings>)); });
    root.querySelectorAll('img').forEach((i) => i.addEventListener('error', () => (i.style.visibility = 'hidden')));
  }
  touch = false;
  /** The thumb stick. It centres where the thumb lands, and lets go when the thumb does. */
  private stickOn(a: HudActions) {
    const el = this.q('#stk'), nub = el.querySelector('i')!; let id = -1, x0 = 0, y0 = 0; const R = 46;
    const put = (x: number, y: number) => { const L = Math.hypot(x, y), k = L > R ? R / L : 1; nub.style.transform = `translate(${x * k}px,${y * k}px)`; a.stick((x * k) / R, (-y * k) / R); }, end = (e: PointerEvent) => { if (e.pointerId === id) { id = -1; put(0, 0); } };
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); id = e.pointerId; try { el.setPointerCapture(id); } catch { /* gone */ } const b = el.getBoundingClientRect(); x0 = b.left + b.width / 2; y0 = b.top + b.height / 2; put(e.clientX - x0, e.clientY - y0); });
    el.addEventListener('pointermove', (e) => { if (e.pointerId === id) put(e.clientX - x0, e.clientY - y0); }); for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(t, end);
  }
  /** Swap the operator's tools for a fighter's. */
  driving(name: string | null) { this.root.classList.toggle('drive', !!name); this.q('#drv').hidden = !name; this.q('#pad').hidden = !name; if (name) this.q('#drv b').textContent = `You are ${name}`; const n = this.q('#stk i'); n.style.transform = ''; }
  private comboT = 0;
  combo(name: string, hits: number) { const el = this.q('#combo'); el.querySelector('b')!.textContent = name; el.querySelector('span')!.textContent = `${hits} hits`; el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); clearTimeout(this.comboT); this.comboT = window.setTimeout(() => el.classList.remove('on'), 1500); }
  /** Browsers compile text effects on first sight, which used to land in the middle of a combo. Show everything once, too faint to see. */
  async warm(pause: () => Promise<void>) {
    const r = this.root, was = r.hidden, h = ['#cap', '#hint', '#paused', '#toast', '#drv', '#pad', '#card'].map((q) => this.q(q)), had = h.map((e) => e.hidden); r.style.opacity = '0.01'; r.style.pointerEvents = 'none'; r.inert = true; r.hidden = false; this.combo('Combo', 3); for (const e of h) e.hidden = false; this.q('#cap').textContent = 'Ready';
    for (let i = 0; i < 4; i++) await pause(); h.forEach((e, i) => { e.hidden = had[i]!; }); this.q('#cap').textContent = ''; this.q('#combo').classList.remove('on'); r.hidden = was; r.style.opacity = r.style.pointerEvents = ''; r.inert = false;
  }
  private set(k: string, v: string, f: () => void) { if (this.last[k] !== v) { this.last[k] = v; f(); } }
  get modal() { return this.q<HTMLDialogElement>('#dlg').open; }
  closeModal() { this.q<HTMLDialogElement>('#dlg').close(); }

  caption(c: Caption | null, accent: string, to: string) {
    const key = c?.key ?? 0; if (key === this.capKey && (c?.text ?? '') === this.capText) return; this.capKey = key; this.capText = c?.text ?? ''; const el = this.q('#cap'); el.hidden = !c; if (!c) return;
    const b = document.createElement('b'); b.textContent = c.name; b.style.color = accent; if (to) { const e = document.createElement('em'); e.textContent = ` to ${to}`; b.append(e); } el.replaceChildren(b, c.text);
  }
  hint(t: string | null) { this.set('hint', t ?? '', () => { const h = this.q('#hint'); h.hidden = !t; h.textContent = t; }); }
  private toastT = 0;
  /** With no button to press, it clears itself. */
  toast(t: string | null, action = '', f?: () => void) { const el = this.q('#toast'); el.hidden = !t; clearTimeout(this.toastT); if (t && !action) this.toastT = window.setTimeout(() => (el.hidden = true), 5000); if (!t) return; el.querySelector('span')!.textContent = t; const b = el.querySelector('button')!; b.hidden = !action; b.textContent = action; b.onclick = () => { el.hidden = true; f?.(); }; }
  state(s: { tool: Tool; dog: boolean; paused: boolean; slow: boolean; sound: boolean; live: number; cap: number; fight: { label: string; sub: string; stop: boolean }; captions: string }) {
    this.set('tool', s.tool, () => this.root.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.tool === s.tool))));
    this.set('dog', `${s.dog}`, () => { const b = this.q('#dog'); b.setAttribute('aria-pressed', String(s.dog)); b.setAttribute('aria-label', s.dog ? 'Call the dog off' : 'Unleash the dog'); });
    this.set('pause', `${s.paused}`, () => { const b = this.q('#pause'); b.innerHTML = s.paused ? `${ic('play')}Play` : `${ic('pause')}Pause`; b.setAttribute('aria-pressed', String(s.paused)); });
    this.set('slow', `${s.slow}`, () => this.q('#slow').setAttribute('aria-pressed', String(s.slow)));
    this.set('tm', `${s.paused}${s.slow}`, () => { const p = this.q('#paused'); p.hidden = !s.paused && !s.slow; p.textContent = s.paused ? 'Paused' : 'Slow motion'; });
    this.set('snd', `${s.sound}`, () => { const b = this.q('#snd'); b.innerHTML = ic(s.sound ? 'sound' : 'mute'); b.setAttribute('aria-label', s.sound ? 'Mute' : 'Unmute'); b.title = s.sound ? 'Mute (M)' : 'Unmute (M)'; });
    this.set('n', `${s.live}/${s.cap}`, () => { this.q('#count').textContent = `${s.live}/${s.cap}`; this.root.querySelectorAll<HTMLButtonElement>('[data-spawn]').forEach((b) => (b.disabled = s.live >= s.cap)); });
    this.set('f', JSON.stringify(s.fight), () => { const b = this.q('#fight'); b.classList.toggle('stop', s.fight.stop); b.querySelector('span')!.textContent = s.fight.label; b.querySelector('small')!.textContent = s.fight.sub; });
    this.set('c', s.captions, () => this.root.classList.toggle('big-cap', s.captions === 'large'));
  }
  card(n: Npc | null, anger: number, at: string, foe: string) {
    const el = this.q('#card'); this.set('card', n ? n.id : '', () => { el.hidden = !n; if (n) el.querySelector('h2')!.textContent = `${n.name}, ${n.profile.alias}`; }); if (!n) return;
    const mood = MOOD[n.state] ?? (foe ? `Fighting ${foe}` : anger > 70 ? `Furious with ${at}` : anger > 45 ? `Angry with ${at}` : anger > 20 ? `Irritated with ${at}` : n.arms < 2 ? 'Down an arm, still employed' : 'Clocked in');
    this.set('mood', mood, () => (el.querySelector('p')!.textContent = mood)); const step = (x: number) => `scaleX(${Math.round(Math.max(0, x) / 5) / 20})`, hot = step(anger), sta = step(n.stamina); this.set('bars', hot + sta, () => { const [h, s] = el.querySelectorAll<HTMLElement>('u'); h!.style.transform = hot; s!.style.transform = sta; });
    this.set('dis', `${n.conscious}${n.alive}`, () => { this.q<HTMLButtonElement>('#ko').disabled = this.q<HTMLButtonElement>('#drive').disabled = !n.conscious; this.q<HTMLButtonElement>('#kill').disabled = !n.alive; });
  }
  tag(id: string, name: string, p: { x: number; y: number } | null, anger: number, out: boolean, picked: boolean) {
    let t = this.tags.get(id); if (!t) { const el = document.createElement('div'); el.className = 'tag'; el.innerHTML = '<span><b></b><i><u></u></i></span>'; this.tagRoot.append(el); t = { el, name: el.querySelector('b')!, bar: el.querySelector('u')!, w: '', c: 'tag', on: true }; t.name.textContent = name; if (id === 'dog') t.bar.parentElement!.style.display = 'none'; this.tags.set(id, t); }
    // Only touch what changed: every repaint of a tag is work a phone could have spent on the fight.
    if (!!p !== t.on) { t.on = !!p; t.el.style.visibility = p ? '' : 'hidden'; } if (!p) return; t.el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`; const w = (Math.round(anger / 6.25) / 16).toFixed(3); if (w !== t.w) { t.w = w; t.bar.style.transform = `scaleX(${w})`; } const c = `tag${out ? ' out' : ''}${picked ? ' picked' : ''}`; if (c !== t.c) { t.c = c; t.el.className = c; }
  }
  /** Instance ids start over after a reset, so nothing keyed on them may survive one. */
  reset() { clearTimeout(this.comboT); this.q('#combo').classList.remove('on'); this.pruneTags(new Set()); delete this.last.card; }
  pruneTags(ids: Set<string>) { for (const [id, t] of this.tags) if (!ids.has(id)) { t.el.remove(); this.tags.delete(id); } }
  debug(t: string | null) { const d = this.q('#dbg'); if (d.hidden === !!t) d.hidden = !t; if (t) d.textContent = t; }
}
