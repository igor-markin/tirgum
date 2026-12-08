// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// T2 for stage 2: the extension loaded in Chromium, models from a local copy of the release.
// Covers F11–F13, F17–F20, F23 and "no network request while translating".

import { chromium, expect, test, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Server } from 'node:http';
import { PORT, startServer } from './server.mjs';

const EXT = resolve(import.meta.dirname, '../dist/test-extension');
const SHOTS = resolve(import.meta.dirname, '../test-results/screens');
const BASE = `http://127.0.0.1:${PORT}`;
const CYRILLIC = /[а-яё]{3,}/i;

let server: Server;
let ctx: BrowserContext;
let sw: Worker;
let extId: string;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  server = await startServer();
  mkdirSync(SHOTS, { recursive: true });
  ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'tirgum-')), {
    channel: 'chromium',
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--lang=ru'],
    locale: 'ru-RU',
    permissions: ['clipboard-read', 'clipboard-write'],
    viewport: { width: 1100, height: 760 },
  });
  sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  extId = new URL(sw.url()).host;
});

test.afterAll(async () => {
  await ctx?.close();
  server?.close();
});

const log = async (): Promise<string[]> => (await fetch(`${BASE}/__log`)).json();
const mode = (q: string) => fetch(`${BASE}/__mode?${q}`);
const shot = (page: Page, name: string) => page.screenshot({ path: join(SHOTS, name + '.png') });

/** Select the text of an element the way a person does, ending with mouseup. */
async function selectText(page: Page, selector: string): Promise<void> {
  const box = (await page.locator(selector).boundingBox())!;
  await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 2, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.evaluate((s) => {
    const r = document.createRange();
    r.selectNodeContents(document.querySelector(s)!);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(r);
  }, selector);
  // the selection script reacts to mouseup; repeat one now that the range is exact
  await page.evaluate(() => document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
}

const bubble = (page: Page) => page.locator('tirgum-translate');

test('first run opens on install and makes no network request by itself (F23, P1)', async () => {
  const page = ctx.pages().find((p) => p.url().includes('onboarding')) ?? (await ctx.waitForEvent('page'));
  await page.waitForURL(/onboarding/);
  await expect(page.getByRole('button', { name: 'Скачать 69,3 МБ' })).toBeVisible();
  await expect(page.getByText('Иврит → русский: 2 набора, 69,3 МБ.')).toBeVisible();
  expect(await log()).toEqual([]);
  await shot(page, '1-first-run');
});

test('downloads both pairs with progress and checks them (F18, F19)', async () => {
  const page = ctx.pages().find((p) => p.url().includes('onboarding'))!;
  await page.getByRole('button', { name: 'Скачать 69,3 МБ' }).click();
  await expect(page.getByText('Языки скачаны и проверены')).toBeVisible({ timeout: 60_000 });
  const got = await log();
  expect(got[0]).toBe('manifest.json');
  expect(got.slice(1).sort()).toEqual([
    'enru-2.0-lex.50.50.enru.s2t.bin', 'enru-2.0-model.enru.intgemm.alphas.bin', 'enru-2.0-vocab.enru.spm',
    'heen-1.0-lex.50.50.heen.s2t.bin', 'heen-1.0-model.heen.intgemm.alphas.bin', 'heen-1.0-vocab.heen.spm',
  ]);
});

test('turns on the selection button from the first run (F23, P5)', async () => {
  const page = ctx.pages().find((p) => p.url().includes('onboarding'))!;
  await page.getByRole('button', { name: 'Включить' }).click();
  await expect(page.getByText('Кнопка включена')).toBeVisible();
  await shot(page, '2-first-run-done');
  await expect.poll(() => sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).map((s) => s.id))).toEqual(['selection']);
});

test('translates selected Hebrew with the button, without any network request (F11, T2)', async () => {
  const page = await ctx.newPage();
  await page.goto(`${BASE}/pages/he.html`);
  await log();
  await selectText(page, '#he');
  const btn = bubble(page).getByRole('button', { name: 'Перевести выделенное' });
  await expect(btn).toBeVisible();
  await shot(page, '3-selection-button');
  await btn.click();
  const win = bubble(page).getByRole('dialog', { name: 'Перевод выделенного' });
  await expect(win.getByText('Иврит → русский')).toBeVisible({ timeout: 30_000 });
  await expect(win.locator('.text')).toHaveText(CYRILLIC);
  await shot(page, '4-selection-result');
  expect(await log()).toEqual([]);

  await win.getByRole('button', { name: 'Скопировать' }).click();
  await expect(win.getByText('Скопировано')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(CYRILLIC);
  await page.keyboard.press('Escape');
  await expect(win).toHaveCount(0);

  await selectText(page, '#en');
  await bubble(page).getByRole('button', { name: 'Перевести выделенное' }).click();
  await expect(win.getByText('Английский → русский')).toBeVisible({ timeout: 30_000 });
  await expect(win.locator('.text')).toHaveText(CYRILLIC);
  await page.keyboard.press('Escape');
  await page.close();
});

test('no button for Russian text or inside a text field', async () => {
  const page = await ctx.newPage();
  await page.goto(`${BASE}/pages/he.html`);
  await selectText(page, '#ru');
  await page.waitForTimeout(300);
  await expect(bubble(page).getByRole('button', { name: 'Перевести выделенное' })).toHaveCount(0);
  await page.locator('#field').focus();
  await page.evaluate(() => (document.querySelector('#field') as HTMLTextAreaElement).select());
  await page.evaluate(() => document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })));
  await page.waitForTimeout(300);
  await expect(bubble(page).getByRole('button', { name: 'Перевести выделенное' })).toHaveCount(0);
  await page.close();
});

/** The context menu item, as Chrome would call it (Playwright cannot click Chrome's own menus). */
async function menu(page: Page, text: string): Promise<void> {
  await sw.evaluate(async ({ url, text }) => {
    const [tab] = await chrome.tabs.query({ url });
    await (globalThis as any).tirgumTest.onMenu({ menuItemId: 'translate-selection', selectionText: text, frameId: 0, editable: false, pageUrl: url }, tab);
  }, { url: page.url(), text });
}

test('translates from the context menu (F12)', async () => {
  const page = await ctx.newPage();
  await page.goto(`${BASE}/pages/he.html`);
  await page.evaluate(() => getSelection()!.selectAllChildren(document.querySelector('#he')!));
  await menu(page, 'הממשלה אישרה היום את התקציב החדש.');
  const win = bubble(page).getByRole('dialog', { name: 'Перевод выделенного' });
  await expect(win.locator('.text')).toHaveText(CYRILLIC, { timeout: 30_000 });
  await page.close();
});

test('Languages screen: installed pairs, remove, translate says what is missing (F17)', async () => {
  const opts = await ctx.newPage();
  await opts.goto(`chrome-extension://${extId}/options/index.html#languages`);
  const he = opts.getByRole('region', { name: 'Иврит → английский' });
  const en = opts.getByRole('region', { name: 'Английский → русский' });
  await expect(he.getByText('Установлен')).toBeVisible();
  await expect(en.getByText('Установлен')).toBeVisible();
  await expect(he.getByText('Версия 1.0, 22,6 МБ, лицензия MPL-2.0')).toBeVisible();
  await expect(en.getByText('Версия 2.0, 46,7 МБ, лицензия MPL-2.0')).toBeVisible();
  await shot(opts, '5-languages');
  await he.getByRole('button', { name: 'Удалить' }).click();
  await expect(he.getByText('Не скачан')).toBeVisible();

  const page = await ctx.newPage();
  await page.goto(`${BASE}/pages/he.html`);
  await menu(page, 'הממשלה אישרה היום את התקציב החדש.');
  const win = bubble(page).getByRole('dialog', { name: 'Перевод выделенного' });
  await expect(win.getByText('Языки ещё не скачаны.')).toBeVisible({ timeout: 30_000 });
  await expect(win.getByText('Открыть настройки языков')).toBeVisible();
  await menu(page, 'The weather will be warm tomorrow.');
  await expect(win.locator('.text')).toHaveText(CYRILLIC, { timeout: 30_000 });
  await page.close();
  await opts.close();
});

test('a damaged file is deleted and reported, then downloads again (F19)', async () => {
  const opts = await ctx.newPage();
  await opts.goto(`chrome-extension://${extId}/options/index.html#languages`);
  const he = opts.getByRole('region', { name: 'Иврит → английский' });
  await mode('corrupt=heen-1.0-model.heen.intgemm.alphas.bin');
  await he.getByRole('button', { name: 'Скачать' }).click();
  await expect(he.getByText('Иврит → английский: файл повреждён')).toBeVisible({ timeout: 60_000 });
  await expect(he.getByText(/Контрольная сумма не совпала, файл удалён/)).toBeVisible();
  await shot(opts, '6-checksum-error');
  await mode('');
  await he.getByRole('button', { name: 'Скачать снова' }).click();
  await expect(he.getByText('Установлен')).toBeVisible({ timeout: 60_000 });
  await opts.close();
});

test('no connection: clear error, «Повторить» continues (F18)', async () => {
  const opts = await ctx.newPage();
  await opts.goto(`chrome-extension://${extId}/options/index.html#languages`);
  const he = opts.getByRole('region', { name: 'Иврит → английский' });
  await he.getByRole('button', { name: 'Удалить' }).click();
  await mode('offline=1');
  await he.getByRole('button', { name: 'Скачать' }).click();
  await expect(he.getByText('Не удалось связаться с GitHub')).toBeVisible({ timeout: 30_000 });
  await shot(opts, '7-offline');
  await mode('');
  await log();
  await he.getByRole('button', { name: 'Повторить' }).click();
  await expect(he.getByText('Установлен')).toBeVisible({ timeout: 60_000 });
  await opts.close();
});

test('the selection button can be turned off (F13)', async () => {
  const opts = await ctx.newPage();
  await opts.goto(`chrome-extension://${extId}/options/index.html#selection`);
  await expect(opts.getByText('— включена')).toBeVisible();
  await shot(opts, '8-selection-settings');
  await opts.getByLabel('Кнопка у выделения').uncheck();
  await expect(opts.getByText('— выключена')).toBeVisible();
  await expect.poll(() => sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).length)).toBe(0);

  const page = await ctx.newPage();
  await page.goto(`${BASE}/pages/he.html`);
  await selectText(page, '#he');
  await page.waitForTimeout(300);
  await expect(bubble(page)).toHaveCount(0);
  await page.close();

  await opts.getByLabel('Кнопка у выделения').check();
  await expect(opts.getByText('— включена')).toBeVisible();
  await opts.goto(`chrome-extension://${extId}/options/index.html#about`);
  await expect(opts.getByText('bergamot-translator v0.6.0 (MPL-2.0)')).toBeVisible();
  await opts.close();
});

test('Hebrew model switch: the big model downloads in Languages and translates, tiny comes back (08.12)', async () => {
  const opts = await ctx.newPage();
  await opts.goto(`chrome-extension://${extId}/options/index.html#languages`);
  const card = opts.getByRole('region', { name: 'Модель для иврита' });
  // offered once the served manifest was read (it has a stand-in big model), «готовится» before that
  await expect(card.getByText(/^Точная модель (не скачана|ещё готовится)/)).toBeVisible();
  await expect(card.getByLabel(/Быстрая \(Mozilla\)/)).toBeChecked();
  await expect(card.getByLabel(/Точная \(OPUS-MT big\)/)).toBeDisabled();
  await opts.getByRole('button', { name: 'Проверить обновления' }).click();
  await card.getByRole('button', { name: /^Скачать .* и включить$/ }).click();
  await expect(card.getByText(/^Точная модель установлена, версия /)).toBeVisible({ timeout: 300_000 });
  await expect(card.getByLabel(/Точная \(OPUS-MT big\)/)).toBeChecked();
  await shot(opts, '9-hebrew-model');
  const translate = () => sw.evaluate(() => (globalThis as any).tirgumTest.offscreen({ type: 'translate', text: 'הממשלה אישרה היום את התקציב החדש.' }));
  const big = await translate();
  expect(big).toMatchObject({ ok: true, source: 'he', model: 'big' });
  expect(big.text).toMatch(CYRILLIC);

  // the popup shows the switch on a Hebrew page and translates the page again with the other model
  const site = await ctx.newPage();
  await site.goto(`${BASE}/pages/he.html`);
  const tabId = await sw.evaluate(async (url) => (await chrome.tabs.query({ url }))[0].id!, site.url());
  const popup = await ctx.newPage();
  // a popup opened in a tab looks at its own tab: point it at the Hebrew page instead
  await popup.addInitScript((id) => {
    const query = chrome.tabs.query.bind(chrome.tabs);
    (chrome.tabs as any).query = async (q: chrome.tabs.QueryInfo) => (q.active ? [await chrome.tabs.get(id)] : query(q));
  }, tabId);
  await popup.goto(`chrome-extension://${extId}/popup/index.html`);
  await popup.getByRole('button', { name: 'Перевести страницу' }).click();
  await expect(site.locator('#he')).toHaveText(CYRILLIC, { timeout: 30_000 });
  const group = popup.getByRole('radiogroup', { name: 'Модель для иврита' });
  await expect(group.getByRole('radio', { name: 'Точная' })).toHaveAttribute('aria-checked', 'true');
  await shot(popup, '10-popup-hebrew-model');
  await group.getByRole('radio', { name: 'Быстрая' }).click();
  await expect(group.getByRole('radio', { name: 'Быстрая' })).toHaveAttribute('aria-checked', 'true');
  await expect(site.locator('#he')).toHaveText(CYRILLIC, { timeout: 30_000 });
  await expect.poll(() => sw.evaluate(async () => ((await chrome.storage.local.get('settings')).settings as { heModel: string }).heModel)).toBe('tiny');
  await popup.close();
  await site.close();
  await expect(card.getByLabel(/Быстрая \(Mozilla\)/)).toBeChecked();
  await expect.poll(async () => (await translate()).model).toBe('tiny');
  // deleting the chosen big model goes back to the fast one
  await card.getByLabel(/Точная \(OPUS-MT big\)/).check();
  await expect.poll(async () => (await translate()).model).toBe('big');
  await card.getByRole('button', { name: 'Удалить' }).click();
  await expect(card.getByText('Точная модель не скачана')).toBeVisible();
  await expect(card.getByLabel(/Быстрая \(Mozilla\)/)).toBeChecked();
  const last = await translate();
  expect(last, JSON.stringify(last)).toMatchObject({ ok: true, model: 'tiny' });
  await opts.close();
});
