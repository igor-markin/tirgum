// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// Screenshots for the Chrome Web Store listing, 1280×800, from the real extension (test build,
// models from .models): node scripts/build.mjs --test && node scripts/store-shots.mjs
// Written to store/screenshots/. The page is made up (e2e/pages/store-demo.html): no real site.

import { chromium } from '@playwright/test';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PORT, startServer } from '../e2e/server.mjs';

const root = resolve(import.meta.dirname, '..');
const EXT = resolve(root, 'dist/test-extension');
const OUT = resolve(root, 'store/screenshots');
mkdirSync(OUT, { recursive: true });
const server = await startServer();
const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'tirgum-shots-')), {
  channel: 'chromium',
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--lang=ru'],
  locale: 'ru-RU',
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1, // the store wants exactly 1280×800
});
const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
const extId = new URL(sw.url()).host;
const first = ctx.pages().find((p) => p.url().includes('onboarding')) ?? (await ctx.waitForEvent('page'));
await first.waitForURL(/onboarding/);
await first.getByRole('button', { name: /^Скачать / }).click();
await first.getByText('Языки скачаны и проверены').waitFor({ timeout: 90_000 });
await first.getByRole('button', { name: 'Включить' }).click(); // the button next to selected text
await first.getByText('Кнопка включена').waitFor();
await first.screenshot({ path: join(OUT, '4-first-run.png') });
await first.close();

const cmd = (page, type, extra = {}) => sw.evaluate(async ({ url, type, extra }) => {
  const [tab] = await chrome.tabs.query({ url });
  return chrome.tabs.sendMessage(tab.id, { type, ...extra });
}, { url: page.url(), type, extra });
async function open(mode) {
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${PORT}/pages/store-demo.html`);
  await sw.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['page.js'] });
  }, page.url());
  await cmd(page, 'page:mode', { mode });
  await cmd(page, 'page:start');
  for (let i = 0; i < 120 && (await cmd(page, 'page:status')).state !== 'done'; i++) await page.waitForTimeout(500);
  await page.waitForTimeout(500);
  return page;
}

// 1. the page in Russian, the original of a paragraph on hover
const page = await open('replace');
const intro = page.locator('#intro');
const box = await intro.boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + 10);
await page.waitForTimeout(800);
await page.screenshot({ path: join(OUT, '1-page.png') });
await page.close();

// 2. both languages, the translation under each block
const both = await open('bilingual');
await both.screenshot({ path: join(OUT, '2-bilingual.png') });
await both.close();

// 3. selected text: the button, then the window with the translation
const sel = await ctx.newPage();
await sel.goto(`http://127.0.0.1:${PORT}/pages/store-demo.html`);
const p = sel.locator('#intro');
const b = await p.boundingBox();
await sel.mouse.move(b.x + b.width - 2, b.y + 12);
await sel.mouse.down();
await sel.mouse.move(b.x + 2, b.y + b.height - 12, { steps: 10 });
await sel.mouse.up();
await sel.evaluate(() => document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
await sel.locator('tirgum-translate').getByRole('button', { name: 'Перевести выделенное' }).click();
await sel.locator('tirgum-translate').getByRole('dialog', { name: 'Перевод выделенного' }).getByText('Иврит → русский').waitFor({ timeout: 30_000 });
await sel.waitForTimeout(1500);
await sel.screenshot({ path: join(OUT, '3-selection.png') });

await ctx.close();
server.close();
console.log('screenshots in', OUT);
