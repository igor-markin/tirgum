// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// How much memory the extension's process takes (Linux): after the models load, after a page is
// translated with N engines, and after the engines have been idle.
//
//   node bench/memory.mjs [--engines 1,3] [--model tiny|big] [--idle 5000] [--page bench/pages/news-he.html]
//
// Needs the test build (node scripts/build.mjs --test), the models in .models and, for --model big,
// the big Hebrew model in BIG_DIR (see e2e/server.mjs). --idle sets how long an engine may stay idle
// (ms) for this run; builds before 08.12 have no idle stop and no engines:stats, so --idle 0 skips both.

import { chromium } from 'playwright';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { startServer } from '../e2e/server.mjs';

const root = resolve(import.meta.dirname, '..');
const arg = (name, dflt) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : dflt;
};
const engines = arg('engines', '1,3').split(',').map(Number);
const heModel = arg('model', 'big');
const idle = Number(arg('idle', '5000'));
const pageFile = resolve(root, arg('page', 'bench/pages/news-he.html'));
const EXT = resolve(root, 'dist/test-extension');
const MB = (b) => Math.round(b / 1048576);

const PAGE_PORT = 8766;
const pages = await new Promise((ok) => {
  const html = readFileSync(pageFile);
  const s = createServer((_q, res) => { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(html); });
  s.listen(PAGE_PORT, '127.0.0.1', () => ok(s));
});
const models = await startServer();

/** The extension's renderer processes: private memory and PSS from /proc (MB). */
function extensionMemory() {
  let priv = 0, pss = 0;
  for (const pid of readdirSync('/proc').filter((d) => /^\d+$/.test(d))) {
    let cmd = '';
    try { cmd = readFileSync(`/proc/${pid}/cmdline`, 'utf8'); } catch { continue; }
    if (!cmd.includes('--type=renderer') || !cmd.includes('--extension-process')) continue;
    const r = readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8');
    const kb = (k) => Number(new RegExp(`^${k}:\\s+(\\d+)`, 'm').exec(r)?.[1] ?? 0);
    priv += (kb('Private_Clean') + kb('Private_Dirty')) * 1024;
    pss += kb('Pss') * 1024;
  }
  return { private: MB(priv), pss: MB(pss) };
}

async function run(n) {
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'tirgum-mem-')), {
    channel: 'chromium',
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--lang=ru'],
    viewport: { width: 1100, height: 760 },
  });
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  const off = (msg) => sw.evaluate((m) => globalThis.tirgumTest.offscreen(m), msg);
  const first = ctx.pages().find((p) => p.url().includes('onboarding')) ?? (await ctx.waitForEvent('page'));
  await first.waitForURL(/onboarding/);
  await first.getByRole('button', { name: /^Скачать / }).click();
  await first.getByText('Языки скачаны и проверены').waitFor({ timeout: 120_000 });
  await first.close();
  if (heModel === 'big') {
    await off({ type: 'models:download', pairs: ['heen-big'] });
    for (;;) {
      const big = (await off({ type: 'models:get' })).pairs.find((p) => p.pair === 'heen-big');
      if (big.installedVersion) break;
      if (big.status === 'error') throw new Error('big: ' + JSON.stringify(big.error));
      await new Promise((r) => setTimeout(r, 250));
    }
    await sw.evaluate(async () => chrome.storage.local.set({ settings: { ...((await chrome.storage.local.get('settings')).settings ?? {}), heModel: 'big' } }));
  }
  await off(idle ? { type: 'engines:set', count: n, idleMs: idle } : { type: 'engines:set', count: n });
  const stats = async () => (idle ? (await off({ type: 'engines:stats' })).map((s) => MB(s.heap)) : null);
  const row = { engines: n, model: heModel };
  await new Promise((r) => setTimeout(r, 2000));
  row.before = extensionMemory();

  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${PAGE_PORT}/`);
  const call = (msg) => sw.evaluate(async ({ url, msg }) => {
    const [tab] = await chrome.tabs.query({ url });
    return chrome.tabs.sendMessage(tab.id, msg);
  }, { url: page.url(), msg });
  await sw.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['page.js'] });
  }, page.url());
  const t0 = Date.now();
  await call({ type: 'page:start' });
  for (;;) {
    const s = await call({ type: 'page:status' });
    if (s.state === 'done') break;
    if (s.state !== 'translating') throw new Error('state ' + s.state + ' ' + (s.detail ?? ''));
    await new Promise((r) => setTimeout(r, 50));
  }
  row.pageMs = Date.now() - t0;
  row.heaps = await stats();
  row.translated = extensionMemory();
  await page.close();
  if (idle) {
    await new Promise((r) => setTimeout(r, idle + 3000));
    row.heapsIdle = await stats();
    row.idle = extensionMemory();
  }
  await ctx.close();
  console.log(JSON.stringify(row));
  return row;
}

const out = [];
for (const n of engines) out.push(await run(n));
models.close();
pages.close();
