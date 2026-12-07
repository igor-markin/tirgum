// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// Translate a real page with the test build and show what came out: a screenshot before and
// after, and the Hebrew or English text still visible on screen.
//
//   node bench/try-page.mjs <url> [--out dir] [--width 1250] [--height 800] [--mode replace|bilingual]
//
// Needs the test build (node scripts/build.mjs --test) and the models in .models.

import { chromium } from 'playwright';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startServer } from '../e2e/server.mjs';

const root = resolve(import.meta.dirname, '..');
const arg = (name, dflt) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : dflt;
};
const url = process.argv[2];
if (!url || url.startsWith('--')) throw new Error('usage: node bench/try-page.mjs <url>');
const out = resolve(arg('out', join(root, 'test-results/try')));
mkdirSync(out, { recursive: true });
const EXT = resolve(root, 'dist/test-extension');

const models = await startServer();
const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'tirgum-try-')), {
  channel: 'chromium',
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--lang=ru'],
  viewport: { width: Number(arg('width', '1250')), height: Number(arg('height', '800')) },
});
try {
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  const first = ctx.pages().find((p) => p.url().includes('onboarding')) ?? (await ctx.waitForEvent('page'));
  await first.waitForURL(/onboarding/);
  await first.getByRole('button', { name: /^Скачать / }).click();
  await first.getByText('Языки скачаны и проверены').waitFor({ timeout: 120_000 });
  await first.close();

  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: 'networkidle', timeout: 60_000 }).catch((e) => console.log('goto:', e.message));
  await page.waitForTimeout(2000);
  await page.screenshot({ path: join(out, 'before.png') });
  // tabs.query matches no URL with a #fragment: find the tab by its exact address
  const call = (msg) => sw.evaluate(async ({ url, msg }) => {
    const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
    return chrome.tabs.sendMessage(tab.id, msg);
  }, { url: page.url(), msg });
  await sw.evaluate(async (url) => {
    const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['page.js'] });
  }, page.url());
  await call({ type: 'page:mode', mode: arg('mode', 'replace') });
  const t0 = Date.now();
  await call({ type: 'page:start' });
  let s;
  for (let i = 0; i < 600; i++) {
    s = await call({ type: 'page:status' });
    if (s.state !== 'translating') break;
    await page.waitForTimeout(100);
  }
  console.log('status', JSON.stringify(s), `${Date.now() - t0} ms`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(out, 'after.png') });
  const left = await page.evaluate(() => {
    const found = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) {
      const v = n.nodeValue;
      if (!/\p{Script=Hebrew}/u.test(v) && !(/[A-Za-z]{3}/.test(v) && !/\p{Script=Cyrillic}/u.test(v))) continue;
      const el = n.parentElement;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (!r.width || r.bottom < 0 || r.top > innerHeight || cs.visibility === 'hidden' || cs.display === 'none') continue;
      found.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}: ${n.nodeValue.trim().slice(0, 80)}`);
    }
    return found;
  });
  console.log(left.length ? 'still on screen, not Russian:\n' + left.join('\n') : 'all text on screen is Russian');
  console.log('screenshots:', out);
} finally {
  await ctx.close();
  models.close();
}
