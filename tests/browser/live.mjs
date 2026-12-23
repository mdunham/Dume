// Smoke test for a hosted copy: DUME_URL=https://dume.consult-matt.com/ node tests/browser/live.mjs
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { check, log, open, URL_ } from './lib.mjs';
const dir = mkdtempSync(join(tmpdir(), 'dume-live-')), go = (args = []) => chromium.launchPersistentContext(dir, { channel: 'chrome', viewport: { width: 1280, height: 720 }, args: ['--ignore-gpu-blocklist', '--use-angle=d3d11', ...args] });
let ctx = await go(); const out = []; ctx.on('request', (r) => { if (!r.url().startsWith(URL_) && !/^(data|blob):/.test(r.url())) out.push(r.url()); });
// The host shows an automated browser a bot check first (a 403 page that then loads the site). Regular browsers get the site directly. Errors only count once the real page is up.
let gate = false; ctx.on('response', (r) => { if (r.request().resourceType() === 'document' && r.status() === 403) gate = true; });
const t0 = Date.now(), p = await open(ctx); check('first visit loads', true, `${((Date.now() - t0) / 1000).toFixed(1)} s`); check('secure context', await p.evaluate(() => isSecureContext));
await p.click('#go'); await log(p); await p.click('#fight'); check('a fight lands hits', await p.waitForFunction(() => window.ev.some((e) => e.type === 'HIT'), null, { timeout: 20000 }).then(() => true, () => false)); check('someone talks', await p.waitForFunction(() => window.caps.length > 0, null, { timeout: 20000 }).then(() => true, () => false), await p.evaluate(() => window.caps[0]?.text)); if (process.argv[2]) await p.screenshot({ path: process.argv[2] });
check('saved for offline play', await p.waitForFunction(() => /^Saved/.test(document.getElementById('offline').textContent), null, { timeout: 60000 }).then(() => true, () => false));
const cdp = await ctx.newCDPSession(p), inst = await cdp.send('Page.getInstallabilityErrors'), man = await cdp.send('Page.getAppManifest'); check('Chrome has no objection to installing it', !inst.installabilityErrors.length && !man.errors.length, JSON.stringify(inst.installabilityErrors.map((e) => e.errorId))); check('no console or policy errors', !p.errs.filter((e) => !(gate && /status of 40[34]/.test(e))).length, `${p.errs.join(' | ')}${gate ? ' (host bot check seen first)' : ''}`); check('nothing requested from another site', !out.length, out.join()); await ctx.close();
// No route to any host at all: DNS fails for everything.
ctx = await go(['--host-resolver-rules=MAP * ~NOTFOUND']); const probe = await ctx.newPage(); check('the network really is gone', await probe.goto('https://example.com/').then(() => false, () => true)); const q = await open(ctx); await q.click('#go'); await log(q); await q.click('#fight'); check('reopens and fights with no network', await q.waitForFunction(() => window.ev.some((e) => e.type === 'HIT'), null, { timeout: 20000 }).then(() => true, () => false)); await ctx.close(); rmSync(dir, { recursive: true, force: true }); process.exit(process.exitCode ?? 0);
