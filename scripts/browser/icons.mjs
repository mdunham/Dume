// Draws the app icons with the game's own typeface. node scripts/browser/icons.mjs
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
mkdirSync('public/icons', { recursive: true }); const font = readFileSync('node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-700-normal.woff2').toString('base64');
const b = await chromium.launch({ channel: 'chrome' });
for (const [file, size, pad] of [['icon-192', 192, 0.02], ['icon-512', 512, 0.02], ['maskable-512', 512, 0.14], ['apple-touch-icon', 180, 0.06]]) {
  const p = await b.newPage({ viewport: { width: size, height: size } }); const k = 1 - pad * 2;
  await p.setContent(`<style>@font-face{font-family:B;src:url(data:font/woff2;base64,${font});font-weight:700}body{margin:0;background:#ffb31f}svg{display:block}</style><svg width="${size}" height="${size}" viewBox="0 0 100 100"><defs><clipPath id="a"><path d="M0 0H100V37L0 60z"/></clipPath><clipPath id="c"><path d="M0 63 100 40V100H0z"/></clipPath></defs><g transform="translate(50 50) scale(${k}) translate(-50 -50)" font-family="B" font-weight="700" font-size="112" text-anchor="middle" fill="#14181a"><g transform="translate(5 -3) rotate(9 50 45)"><text x="50" y="89" clip-path="url(#a)">D</text></g><text x="49" y="90" clip-path="url(#c)">D</text><g fill="#c21f12"><circle cx="24" cy="51.500" r="2.600"/><circle cx="17" cy="59" r="1.700"/><circle cx="83" cy="49" r="2.200"/></g></g></svg>`);
  await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(150); await p.screenshot({ path: `public/icons/${file}.png` }); await p.close();
}
await b.close();
