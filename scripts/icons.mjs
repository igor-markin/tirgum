// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// Renders src/icons/icon.svg to the PNG sizes Chrome wants, and the store's promo tile. Run by hand
// when the icon changes: node scripts/icons.mjs
// The letters are IBM Plex Sans (Cyrillic) and IBM Plex Sans Hebrew from node_modules. The 128 px
// icon has 16 px of empty space around the artwork, as the Chrome Web Store image guidelines ask;
// the toolbar sizes use the whole square.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
const font = (p) => 'data:font/woff2;base64,' + readFileSync(root + 'node_modules/@fontsource/' + p).toString('base64');
const fonts = `@font-face{font-family:"Tirgum Plex";font-weight:700;src:url(${font('ibm-plex-sans/files/ibm-plex-sans-cyrillic-700-normal.woff2')})}
@font-face{font-family:"Tirgum Plex";font-weight:700;unicode-range:U+0000-00FF;src:url(${font('ibm-plex-sans/files/ibm-plex-sans-latin-700-normal.woff2')})}
@font-face{font-family:"Tirgum Plex";font-weight:400;unicode-range:U+0000-00FF,U+2192;src:url(${font('ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2')})}
@font-face{font-family:"Tirgum Plex Hebrew";font-weight:700;src:url(${font('ibm-plex-sans-hebrew/files/ibm-plex-sans-hebrew-hebrew-700-normal.woff2')})}`;
const svg = readFileSync(root + 'src/icons/icon.svg', 'utf8');

// artwork inset in px for each size: the svg's own square starts 4 px in from a 128 px edge
const INSET = { 16: -0.5, 32: -1, 48: -1, 128: 12 };
const browser = await chromium.launch();
async function shot(width, height, html, path, alpha) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.setContent(`<style>${fonts}html,body{margin:0;background:transparent}</style>${html}`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path, omitBackground: alpha });
  await page.close();
}
for (const [size, inset] of Object.entries(INSET)) {
  const s = Number(size);
  await shot(s, s, `<div style="width:${s}px;height:${s}px;box-sizing:border-box;padding:${Math.max(0, inset)}px;margin:${Math.min(0, inset)}px">${svg.replace('<svg ', '<svg style="display:block;width:100%;height:100%" ')}</div>`,
    `${root}src/icons/icon-${s}.png`, true);
}

// small promo tile for the store: 440×280, no transparency
await shot(440, 280, `<div style="width:440px;height:280px;box-sizing:border-box;padding:0 40px;background:#1c2433;display:flex;align-items:center;gap:24px;font-family:'Tirgum Plex'">
  <div style="flex:none;width:120px;height:120px">${svg.replace('<svg ', '<svg style="display:block;width:100%;height:100%" ')}</div>
  <div style="color:#fff"><div style="font-weight:700;font-size:40px;line-height:1.1">Tirgum</div>
  <div style="font-size:17px;line-height:1.4;margin-top:10px;color:#d9dde6;white-space:nowrap">Hebrew &amp; English → Russian<br>offline, on your computer</div></div></div>`,
  `${root}store/promo-440x280.png`, false);
await browser.close();
