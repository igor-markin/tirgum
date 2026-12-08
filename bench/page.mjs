// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// How long a page takes in the real extension (the spec's "first screen in 2 s"), and how the
// number of engines changes it.
//
//   node bench/page.mjs [--engines 1,2,3] [--runs 2] [--page bench/pages/news-he.html] [--model tiny|big]
//
// Needs the test build (node scripts/build.mjs --test) and the models in .models; --model big needs
// the big Hebrew model's files in BIG_DIR (see e2e/server.mjs).

import { chromium } from 'playwright';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { startServer, PORT } from '../e2e/server.mjs';

const root = resolve(import.meta.dirname, '..');
const arg = (name, dflt) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : dflt;
};
const engines = arg('engines', '1,2,3').split(',').map(Number);
const runs = Number(arg('runs', '2'));
const pageFile = resolve(root, arg('page', 'bench/pages/news-he.html'));
const heModel = arg('model', 'tiny');

const PAGE_PORT = 8766;
function servePage() {
  const html = readFileSync(pageFile);
  const s = createServer((_req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(html);
  });
  return new Promise((ok) => s.listen(PAGE_PORT, '127.0.0.1', () => ok(s)));
}

const EXT = resolve(root, 'dist/test-extension');

const models = await startServer();
const pages = await servePage();
const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'tirgum-bench-')), {
  channel: 'chromium',
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--lang=ru'],
  viewport: { width: 1100, height: 760 },
});
const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));

// models once
const first = ctx.pages().find((p) => p.url().includes('onboarding')) ?? (await ctx.waitForEvent('page'));
await first.waitForURL(/onboarding/);
await first.getByRole('button', { name: /^Скачать / }).click();
await first.getByText('Языки скачаны и проверены').waitFor({ timeout: 120_000 });
await first.close();
if (heModel === 'big') {
  await sw.evaluate(() => (globalThis).tirgumTest.offscreen({ type: 'models:download', pairs: ['heen-big'] }));
  for (;;) {
    const st = await sw.evaluate(() => (globalThis).tirgumTest.offscreen({ type: 'models:get' }));
    const big = st.pairs.find((p) => p.pair === 'heen-big');
    if (big.installedVersion) break;
    if (big.status === 'error') throw new Error('big: ' + JSON.stringify(big.error));
    await new Promise((r) => setTimeout(r, 250));
  }
  await sw.evaluate(async () => chrome.storage.local.set({ settings: { ...((await chrome.storage.local.get('settings')).settings ?? {}), heModel: 'big' } }));
}

const call = (url, msg) => sw.evaluate(async ({ url, msg }) => {
  const [tab] = await chrome.tabs.query({ url });
  return chrome.tabs.sendMessage(tab.id, msg);
}, { url, msg });

const setEngines = (n) => sw.evaluate((n) => (globalThis).tirgumTest.offscreen({ type: 'engines:set', count: n }), n);

async function once(n) {
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${PAGE_PORT}/`);
  await sw.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['page.js'] });
  }, page.url());
  await setEngines(n);
  const t0 = Date.now();
  await call(page.url(), { type: 'page:start' });
  let s;
  for (;;) {
    s = await call(page.url(), { type: 'page:status' });
    if (s.state === 'done') break;
    if (s.state !== 'translating') throw new Error('state ' + s.state + ' ' + (s.detail ?? ''));
    await new Promise((r) => setTimeout(r, 25));
  }
  const ms = Date.now() - t0;
  const chars = await page.evaluate(() => document.body.innerText.length);
  await page.close();
  return { ms, blocks: s.total, chars };
}

const out = [];
for (const n of engines) {
  const got = [];
  for (let i = 0; i < runs; i++) got.push(await once(n));
  const ms = got.map((g) => g.ms);
  out.push({ engines: n, blocks: got[0].blocks, chars: got[0].chars, ms });
  console.log(`${heModel}, ${n} движок(а): вся страница ${ms.join(' / ')} мс, блоков ${got[0].blocks}`);
}
console.log(JSON.stringify({ page: pageFile, model: heModel, cores: await ctx.pages[0]?.evaluate?.(() => navigator.hardwareConcurrency) ?? null, out }, null, 2));

await ctx.close();
models.close();
pages.close();
