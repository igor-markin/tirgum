// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// T2 for stage 3: the whole page translated in the real extension. Covers F1–F10 and
// "no network request while translating". Models are downloaded once, from the local copy.

import { chromium, expect, test, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Server } from 'node:http';
import { PORT, startServer } from './server.mjs';

const EXT = resolve(import.meta.dirname, '../dist/test-extension');
const SHOTS = resolve(import.meta.dirname, '../test-results/screens');
const BASE = `http://127.0.0.1:${PORT}`;
const CYRILLIC = /[а-яё]{3,}/i;
const HEBREW = /[֐-׿]/;

let server: Server;
let ctx: BrowserContext;
let sw: Worker;
let extId: string;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  server = await startServer();
  mkdirSync(SHOTS, { recursive: true });
  ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'tirgum-page-')), {
    channel: 'chromium',
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--lang=ru'],
    locale: 'ru-RU',
    viewport: { width: 1100, height: 760 },
  });
  sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  extId = new URL(sw.url()).host;
  // models once for all tests in this file
  const first = ctx.pages().find((p) => p.url().includes('onboarding')) ?? (await ctx.waitForEvent('page'));
  await first.waitForURL(/onboarding/);
  await first.getByRole('button', { name: /^Скачать / }).click();
  await expect(first.getByText('Языки скачаны и проверены')).toBeVisible({ timeout: 90_000 });
  await first.close();
});

test.afterAll(async () => {
  await ctx?.close();
  server?.close();
});

const log = async (): Promise<string[]> => (await fetch(`${BASE}/__log`)).json();
const shot = (page: Page, name: string) => page.screenshot({ path: join(SHOTS, name + '.png') });

/** Open a page of the test site with the page script in it, as the popup does. */
async function openSite(file = 'site.html'): Promise<Page> {
  const page = await ctx.newPage();
  await page.goto(`${BASE}/pages/${file}`);
  await inject(page);
  return page;
}

async function inject(page: Page): Promise<void> {
  await sw.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url });
    await chrome.scripting.executeScript({ target: { tabId: tab.id! }, files: ['page.js'] });
  }, page.url());
}

/** Send a command to the page script and get its status back (what the popup does). */
async function cmd(page: Page, type: string, extra: Record<string, unknown> = {}): Promise<any> {
  return sw.evaluate(async ({ url, type, extra }) => {
    const [tab] = await chrome.tabs.query({ url });
    return chrome.tabs.sendMessage(tab.id!, { type, ...extra });
  }, { url: page.url(), type, extra });
}

const translated = (page: Page) => expect.poll(() => cmd(page, 'page:status').then((s) => s.state), { timeout: 60_000 });
const text = (page: Page, sel: string) => page.locator(sel).innerText();

test('translates the page in place, keeping links and markup (F1, F5, F7)', async () => {
  const page = await openSite();
  await log();
  await cmd(page, 'page:start');
  await translated(page).toBe('done');

  expect(await text(page, '#title')).toMatch(CYRILLIC);
  expect(await text(page, '#lead')).toMatch(CYRILLIC);
  // the link and the bold inside it are the page's own elements, in place
  const link = page.locator('#link a#more');
  await expect(link).toHaveAttribute('href', '/clinic');
  expect(await link.innerText()).toMatch(CYRILLIC);
  await expect(page.locator('#link a#more b')).toHaveCount(1);
  expect(await text(page, '#when')).toMatch(CYRILLIC);
  expect(await text(page, '#cell')).toMatch(CYRILLIC);
  // F7: code, translate="no" and a Russian block stay as they were
  await expect(page.locator('#code code')).toHaveText('npm run build');
  expect(await text(page, '#skip')).toMatch(HEBREW);
  expect(await text(page, '#ru')).toBe('Это уже по-русски.');
  // F9: attributes
  await expect(page.locator('#pic')).toHaveAttribute('alt', CYRILLIC);
  await expect(page.locator('#field')).toHaveAttribute('placeholder', CYRILLIC);
  // F8: Russian reads left to right, the page keeps its direction and layout
  expect(await page.locator('#title').evaluate((el) => getComputedStyle(el).unicodeBidi)).toBe('plaintext');
  expect(await page.locator('html').getAttribute('dir')).toBe('rtl');
  // P1: nothing went to the network while translating
  expect(await log()).toEqual([]);
  await shot(page, '9-page-replace');
  await page.close();
});

test('the original comes back exactly (F1)', async () => {
  const page = await openSite();
  const before = await page.locator('main').innerHTML();
  await cmd(page, 'page:start');
  await translated(page).toBe('done');
  expect(await page.locator('main').innerHTML()).not.toBe(before);
  await cmd(page, 'page:restore');
  expect(await page.locator('main').innerHTML()).toBe(before);
  expect(await page.locator('#title').getAttribute('style')).toBeNull();
  await page.close();
});

test('shows the original on hover (F5)', async () => {
  const page = await openSite();
  await cmd(page, 'page:start');
  await translated(page).toBe('done');
  await page.locator('#lead').hover();
  const tip = page.locator('tirgum-tip .tip');
  await expect(tip).toBeVisible({ timeout: 5000 });
  await expect(tip.locator('.head')).toHaveText('Оригинал на иврите');
  expect(await tip.locator('.he').innerText()).toMatch(HEBREW);
  await shot(page, '10-page-tooltip');
  await page.close();
});

test('bilingual mode puts the translation under each block (F6)', async () => {
  const page = await openSite();
  await cmd(page, 'page:mode', { mode: 'bilingual' });
  await cmd(page, 'page:start');
  await translated(page).toBe('done');
  expect(await text(page, '#title')).toMatch(HEBREW); // the original stays
  const copy = page.locator('#lead tirgum-tr');
  await expect(copy).toHaveCount(1);
  expect(await copy.innerText()).toMatch(CYRILLIC);
  await expect(copy).toHaveAttribute('dir', 'ltr');
  await expect(copy.locator('tirgum-badge')).toHaveText('RU'); // the colour is not the only sign
  await shot(page, '11-page-bilingual');

  // F6: the mode is remembered for the site and switching redraws without new work
  await cmd(page, 'page:mode', { mode: 'replace' });
  await expect(page.locator('tirgum-tr')).toHaveCount(0);
  expect(await text(page, '#title')).toMatch(CYRILLIC);
  await page.close();

  const again = await openSite();
  expect((await cmd(again, 'page:status')).mode).toBe('replace');
  await again.close();
});

test('on screen first, then the rest as it scrolls (F4)', async () => {
  const page = await openSite();
  await cmd(page, 'page:start');
  // the first screen is done while the block 4000 px down is still Hebrew
  await expect.poll(() => text(page, '#lead'), { timeout: 60_000 }).toMatch(CYRILLIC);
  expect(await text(page, '#far')).toMatch(HEBREW);
  await page.locator('#far').scrollIntoViewIfNeeded();
  await expect.poll(() => text(page, '#far'), { timeout: 60_000 }).toMatch(CYRILLIC);
  await page.close();
});

test('new blocks are translated by themselves (F4)', async () => {
  const page = await openSite();
  await cmd(page, 'page:start');
  await translated(page).toBe('done');
  await page.locator('#more-news').click();
  await expect.poll(() => text(page, '#added'), { timeout: 60_000 }).toMatch(CYRILLIC);
  await page.close();
});

test('text inside web components (shadow DOM) is translated, and the original comes back (morning tax-authority, 13.12)', async () => {
  const page = await openSite('shadow.html');
  const shadow = (id: string) => page.evaluate((id) => {
    const app = document.getElementById('app')!.shadowRoot!;
    const el = app.getElementById(id) ?? app.getElementById('inner')!.shadowRoot!.getElementById(id) ?? document.getElementById('late')!.shadowRoot?.getElementById(id);
    return el ? (el as HTMLElement).innerText : '';
  }, id);
  const pseudo = () => page.evaluate(() => getComputedStyle(document.getElementById('app')!.shadowRoot!.getElementById('tag')!, '::after').content);
  await cmd(page, 'page:start');
  await translated(page).toBe('done');
  for (const id of ['title', 'intro', 'renew', 'cancel']) expect(await shadow(id)).toMatch(CYRILLIC);
  expect(await page.locator('#banner').innerText()).toMatch(CYRILLIC);
  expect(await page.evaluate(() => (globalThis as any).__closedText())).toMatch(CYRILLIC);
  await expect.poll(() => shadow('later'), { timeout: 60_000 }).toMatch(CYRILLIC);
  await expect.poll(pseudo, { timeout: 60_000 }).toMatch(CYRILLIC);
  expect(await page.evaluate(() => document.getElementById('app')!.shadowRoot!.getElementById('renew')!.title)).toMatch(CYRILLIC);
  await page.evaluate(() => (globalThis as any).__attachLate());
  await expect.poll(() => shadow('late-p'), { timeout: 60_000 }).toMatch(CYRILLIC);
  await shot(page, '24-shadow');
  await cmd(page, 'page:restore');
  expect(await shadow('title')).toBe('רשות המסים');
  expect(await shadow('cancel')).toBe('ביטול ההרשאה');
  expect(await pseudo()).toBe('"הרשאה פעילה"');
  await page.close();
});

test('Stop ends the translation and keeps what is done (F10)', async () => {
  const page = await openSite('news-he.html');
  // stop once the first blocks are with the engines, whatever the speed of the machine
  await cmd(page, 'page:start');
  await expect.poll(() => cmd(page, 'page:status').then((s) => s.sent - s.done), { timeout: 30_000 }).toBeGreaterThan(0);
  const stopped = await cmd(page, 'page:stop');
  expect(stopped.state).toBe('stopped');
  // batches already running on an engine still arrive; queued ones are dropped and go back to
  // waiting, so when it settles everything handed out is done and nothing new was sent
  await expect.poll(() => cmd(page, 'page:status').then((s) => s.sent - s.done), { timeout: 30_000 }).toBe(0);
  const settled = await cmd(page, 'page:status');
  expect(settled.state).toBe('stopped');
  expect(settled.sent).toBeLessThanOrEqual(stopped.sent);
  await page.waitForTimeout(1500);
  expect(await cmd(page, 'page:status')).toMatchObject({ state: 'stopped', done: settled.done, sent: settled.sent });
  // and the translation can be picked up again
  await cmd(page, 'page:start');
  await translated(page).toBe('done');
  await page.close();
});

test('a page in Russian or another language is not translated (F2)', async () => {
  const page = await ctx.newPage();
  await page.goto(`${BASE}/pages/ru.html`);
  await inject(page);
  expect((await cmd(page, 'page:status')).state).toBe('russian');
  expect((await cmd(page, 'page:start')).state).toBe('russian');
  await page.goto(`${BASE}/pages/fr.html`);
  await inject(page);
  expect((await cmd(page, 'page:start')).state).toBe('unsupported');
  await page.close();
});

test('the popup shows the page, its language and the mode (F1, F6)', async () => {
  // Chrome gives no way to drive the real popup from Playwright, so the popup page is opened in
  // a tab: it then looks at itself, where extensions may not run, and says so.
  const popup = await ctx.newPage();
  await popup.goto(`chrome-extension://${extId}/popup/index.html`);
  await expect(popup.getByText('На этой странице Chrome не разрешает расширениям работать. Откройте обычный сайт.')).toBeVisible();
  await expect(popup.getByRole('button', { name: 'Настройки' })).toBeVisible();
  await shot(popup, '12-popup');
  await popup.close();
});

test('the shortcut translates and brings the original back (F1)', async () => {
  const page = await openSite();
  const before = await page.locator('main').innerHTML();
  await sw.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url });
    await (globalThis as any).tirgumTest.togglePage(tab.id!);
  }, page.url());
  await translated(page).toBe('done');
  await sw.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url });
    await (globalThis as any).tirgumTest.togglePage(tab.id!);
  }, page.url());
  expect(await page.locator('main').innerHTML()).toBe(before);
  await page.close();
});

/** The fonts Chrome actually drew a node's text with (DevTools protocol). */
async function usedFonts(page: Page, sel: string): Promise<string[]> {
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: sel });
  const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
  await cdp.detach();
  return fonts.map((f: { familyName: string }) => f.familyName);
}
const SERIF_FONT = /serif|times|tinos|georgia|david|frank/i;
const serifUsed = (fonts: string[]) => fonts.filter((f) => SERIF_FONT.test(f) && !/sans/i.test(f));

test('Russian never shows in a serif font (07.12, Karmiel parking site)', async () => {
  const page = await openSite('fonts.html');
  // the check can fail: before translation the page draws these blocks with serif fonts
  expect(serifUsed(await usedFonts(page, '#times'))).not.toEqual([]);
  const before = await page.locator('main').innerHTML();
  await cmd(page, 'page:start');
  await translated(page).toBe('done');
  for (const id of ['#heebo', '#times', '#bold', '#bold b', '#sans']) {
    expect(await text(page, id)).toMatch(CYRILLIC);
    expect(serifUsed(await usedFonts(page, id)), id).toEqual([]);
  }
  // a sans page font is kept as it is
  expect(await page.locator('#sans').getAttribute('style')).not.toMatch(/font/);
  await shot(page, '13-page-fonts');
  await cmd(page, 'page:restore');
  expect(await page.locator('main').innerHTML()).toBe(before);

  await cmd(page, 'page:mode', { mode: 'bilingual' });
  await cmd(page, 'page:start');
  await translated(page).toBe('done');
  for (const id of ['#heebo tirgum-tr', '#times tirgum-tr', '#bold tirgum-tr b']) expect(serifUsed(await usedFonts(page, id)), id).toEqual([]);
  await page.close();
});

test('translates button labels and text that CSS puts in (07.12, Bituah Leumi login)', async () => {
  const page = await openSite('btl.html');
  await cmd(page, 'page:mode', { mode: 'replace' });
  const before = await page.locator('html').innerHTML();
  const side = () => page.locator('#side').evaluate((el) => getComputedStyle(el, '::before').content);
  expect(await side()).toBe('"פעולות באתר"');
  let clicks = 0;
  await page.exposeFunction('clicked', () => clicks++);
  await page.locator('#login').evaluate((b) => b.addEventListener('click', () => (window as any).clicked()));
  await cmd(page, 'page:start');
  await translated(page).toBe('done');
  expect(await side()).toMatch(CYRILLIC);
  expect(await page.locator('#num').evaluate((el) => getComputedStyle(el, '::before').content)).toContain('counter');
  expect(await text(page, '#login')).toMatch(CYRILLIC);
  await expect(page.locator('#login .ladda-label')).toHaveCount(1);
  expect(await text(page, '#send')).toMatch(CYRILLIC);
  expect(await text(page, '#otp')).toMatch(CYRILLIC);
  await page.locator('#login').click();
  expect(clicks).toBe(1); // the page's own button, its listeners kept
  await shot(page, '14-page-buttons-css');
  await cmd(page, 'page:restore');
  expect(await side()).toBe('"פעולות באתר"');
  expect(await page.locator('html').innerHTML()).toBe(before);
  await page.close();
});

/** Where the text of an element is drawn, and where its ::before circle is. */
async function boxes(page: Page, sel: string) {
  return page.locator(sel).evaluate((el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    const t = r.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const b = getComputedStyle(el, '::before');
    const right = parseFloat(b.right);
    const circle = { left: box.right - right - parseFloat(b.width), right: box.right - right };
    const text = el.textContent!;
    const char = (i: number) => { const c = document.createRange(); const n = el.firstChild!; c.setStart(n, i); c.setEnd(n, i + 1); return c.getBoundingClientRect(); };
    return { text: { left: t.left, right: t.right }, circle, first: char(0).left, last: char(text.length - 1).left, dir: getComputedStyle(el).direction };
  });
}

test('labels keep the page layout: text does not run under a radio circle (07.12, taasuka.gov.il)', async () => {
  const page = await openSite('rtl-form.html');
  await cmd(page, 'page:mode', { mode: 'replace' });
  const before = await page.locator('html').innerHTML();
  for (const id of ['#mail', '#sms', '#voice']) {
    const b = await boxes(page, id);
    expect(b.text.right, id).toBeLessThanOrEqual(b.circle.left + 0.5);
  }
  await cmd(page, 'page:start');
  await translated(page).toBe('done');
  for (const id of ['#mail', '#sms', '#voice']) {
    expect(await text(page, id)).toMatch(CYRILLIC);
    const b = await boxes(page, id);
    expect(b.text.right, id).toBeLessThanOrEqual(b.circle.left + 0.5);
    expect(b.dir, id).toBe('rtl'); // the page's layout stays as it was
  }
  // Russian reads left to right: the question mark ends the line on the right
  const ask = await boxes(page, '#ask');
  expect(ask.last).toBeGreaterThan(ask.first);
  await shot(page, '15-page-rtl-form');
  await cmd(page, 'page:restore');
  expect(await page.locator('html').innerHTML()).toBe(before);
  await page.close();
});

/** Where the menu's links are, and whether the menu runs past its box. */
async function menu(page: Page) {
  return page.evaluate(() => {
    const ul = document.querySelector('#main-menu')!;
    const search = document.querySelector('#search')!.getBoundingClientRect();
    const links = [...ul.querySelectorAll('a')].map((a) => ({ left: a.getBoundingClientRect().left, size: parseFloat(getComputedStyle(a).fontSize), text: a.textContent! }));
    return { over: ul.scrollWidth - ul.clientWidth, searchRight: search.right, links };
  });
}

test('a menu row that does not wrap still fits: no item under the search field (07.12, taasuka.gov.il)', async () => {
  const page = await openSite('rtl-menu.html');
  await cmd(page, 'page:mode', { mode: 'replace' });
  const before = await page.locator('html').innerHTML();
  const he = await menu(page);
  expect(he.over).toBeLessThanOrEqual(1);
  await cmd(page, 'page:start');
  await translated(page).toBe('done');
  await page.waitForTimeout(400); // the page's own transition, had we left it on
  const ru = await menu(page);
  for (const l of ru.links) {
    expect(l.text).toMatch(CYRILLIC);
    expect(l.left, l.text).toBeGreaterThanOrEqual(ru.searchRight - 0.5);
    expect(l.size, l.text).toBeGreaterThanOrEqual(22 * 0.8 - 0.01);
  }
  expect(ru.over).toBeLessThanOrEqual(1);
  // caret 'initial': Playwright otherwise leaves style="" on the input it hides the caret in
  await page.screenshot({ path: join(SHOTS, '16-page-rtl-menu.png'), caret: 'initial' });
  await cmd(page, 'page:restore');
  expect(await page.locator('html').innerHTML()).toBe(before);
  await page.close();
});

test('government terms from the glossary (07.12, taasuka.gov.il)', async () => {
  const batch = (texts: string[], html: boolean) => sw.evaluate(({ texts, html }) =>
    (globalThis as any).tirgumTest.offscreen({ type: 'page:batch', session: 'glossary', tabId: 1, source: 'he', texts, html, visible: true }), { texts, html });
  const r = await batch(['<b data-t="0">איתור לשכה</b>', 'הרשמה לאזור האישי אינה מהווה רישום בלשכה', 'האזור האישי בשירות התעסוקה'], true);
  expect(r.ok).toBe(true);
  expect(r.texts[0]).toBe('<b data-t="0">Найти отделение</b>'); // the models: «Об обнаружение Бюро»
  expect(r.texts[1]).toMatch(/личн\S* кабинет/i); // the models: «на личное заблухие»
  expect(r.texts[2]).toMatch(/Личный кабинет/); // the models: «Персональный Сфера Занятий»
  expect(r.texts[2]).toMatch(/занятости/i);
  const a = await batch(['תעודת זהות', 'טלפון נייד'], false); // placeholders of the login form
  expect(a.texts).toEqual(['Теудат зеут', 'Мобильный телефон']);
});

test('names of the shared dictionary go through the models as marks (T-605)', async () => {
  const batch = (texts: string[], html: boolean) => sw.evaluate(({ texts, html }) =>
    (globalThis as any).tirgumTest.offscreen({ type: 'page:batch', session: 'marks', tabId: 1, source: 'he', texts, html, visible: true }), { texts, html });
  const r = await batch(['<b data-t="0">גדי איזנקוט</b> אמר אתמול שהוא נפגש עם פרידריך מרץ', 'שלחתי מכתב לפרידריך מרץ בשבוע שעבר'], true);
  expect(r.ok).toBe(true);
  expect(r.texts[0]).toMatch(/^<b data-t="0">Гади Айзенкот<\/b>/);
  expect(r.texts[0]).toMatch(/Фридрих\S* Мерц/);
  expect(r.texts[1]).toMatch(/Фридрих\S* Мерц/);
  expect(r.texts.join(' ')).not.toMatch(/93\d\d/);
});

test('Bituah Leumi personal page: terms, colons on the right, e-mail and one link (08.12, ps.btl.gov.il)', async () => {
  const page = await openSite('btl-summary.html');
  await cmd(page, 'page:start');
  await translated(page).toBe('done');
  await shot(page, 'btl-summary');
  // the glossary: «Жендание», «Коллекция», «Подача иткновений», «Вывод» before
  expect(await text(page, '#status')).toContain('Женат');
  expect(await text(page, '#menu')).toMatch(/Взыскание[\s\S]*Подача заявлений на пособия[\s\S]*Нужные документы[\s\S]*Справки[\s\S]*Выход/);
  expect(await text(page, '#addr')).toBe('1234567@GMAIL.COM');
  expect(await text(page, '#birth')).toMatch(/возраст/i);
  // the colon after «Дата рождения» is drawn right of the words, not at the line's left
  const sides = await page.evaluate(() => {
    const row = document.getElementById('birth')!;
    const t = Array.from(row.childNodes).find((n) => n.nodeType === 3 && n.nodeValue!.includes(':'))!;
    const at = (i: number) => { const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 1); return r.getBoundingClientRect().left; };
    const v = t.nodeValue!;
    return { text: v, first: at(v.search(/\p{L}/u)), colon: at(v.indexOf(':')) };
  });
  expect(sides.text).toMatch(/^Дата рождения:/);
  expect(sides.colon).toBeGreaterThan(sides.first);
  expect(await page.locator('#msg a').count()).toBe(1);
  await page.close();
});

test('the menu fits again when a web font for Cyrillic comes later (07.12, taasuka.gov.il, Rubik)', async () => {
  const page = await openSite('rtl-menu.html');
  await cmd(page, 'page:mode', { mode: 'replace' });
  // small enough that the Russian menu fits in the fallback font
  await page.addStyleTag({ content: '#main-menu a { font-size: 13px; font-family: Late, system-ui }' });
  await cmd(page, 'page:start');
  await translated(page).toBe('done');
  expect((await menu(page)).over).toBeLessThanOrEqual(1);
  // the site's font for Cyrillic arrives only now, and it is wider
  const font = readFileSync(resolve(import.meta.dirname, '../node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-cyrillic-400-normal.woff2')).toString('base64');
  await page.evaluate(async (b64) => {
    // from a URL, as a site's @font-face loads it: the font set reports loading and loadingdone
    const face = new FontFace('Late', `url(data:font/woff2;base64,${b64})`, { unicodeRange: 'U+400-45F', sizeAdjust: '160%' } as FontFaceDescriptors);
    document.fonts.add(face);
    await face.load();
  }, font);
  await expect.poll(async () => (await menu(page)).over).toBeLessThanOrEqual(1);
  const ru = await menu(page);
  for (const l of ru.links) expect(l.left, l.text).toBeGreaterThanOrEqual(ru.searchRight - 0.5);
  await page.close();
});

/** The journal, read the way the settings page reads it: straight from the extension's IndexedDB. */
async function journalRows(): Promise<any[]> {
  const page = await ctx.newPage();
  await page.goto(`chrome-extension://${extId}/options/index.html#journal`);
  const rows = await page.evaluate(() => new Promise<any[]>((resolve, reject) => {
    const o = indexedDB.open('tirgum');
    o.onerror = () => reject(o.error);
    o.onsuccess = () => {
      const r = o.result.transaction('journal').objectStore('journal').getAll();
      r.onsuccess = () => { o.result.close(); resolve(r.result); };
    };
  }));
  await page.close();
  return rows;
}

test('the journal keeps Hebrew → English → Russian per site, and the settings page shows it (Igor 08.12)', async () => {
  // off by default (Igor 08.12: strangers' personal pages are not kept); on here as Igor turns it on
  await sw.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    await chrome.storage.local.set({ settings: { ...(settings ?? {}), journal: true } });
  });
  const page = await openSite('he.html');
  await cmd(page, 'page:start');
  await translated(page).toBe('done');
  const shown = await text(page, '#he');
  await page.close();
  // the same sentence is on news-he.html of an earlier test: take this page's entry
  const here = (r: any) => r.src.includes('הממשלה אישרה') && r.page === `${BASE}/pages/he.html`;
  await expect.poll(async () => (await journalRows()).some(here)).toBe(true);
  const rows = await journalRows();
  const he = rows.find(here)!;
  expect(he).toMatchObject({ site: '127.0.0.1', source: 'he', kind: 'page', page: `${BASE}/pages/he.html` });
  expect(he.en).toMatch(/[A-Za-z]{3,}/);
  expect(he.ru).toMatch(CYRILLIC);
  // the page showed what the journal says (the two-step translation is what the page got)
  expect(shown.replace(/‎/g, '').trim()).toBe(he.ru.replace(/<[^>]*>/g, '').trim());
  const en = rows.find((r) => r.src.includes('The weather'))!;
  expect(en).toMatchObject({ source: 'en' });
  expect(en.en).toBeUndefined();

  const opts = await ctx.newPage();
  await opts.goto(`chrome-extension://${extId}/options/index.html#journal`);
  const card = opts.locator('[data-site="127.0.0.1"]');
  await expect(card).toBeVisible();
  const [download] = await Promise.all([opts.waitForEvent('download'), card.getByRole('button', { name: 'Скачать' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^tirgum-journal-127\.0\.0\.1-\d{4}-\d{2}-\d{2}\.json$/);
  const file = JSON.parse(readFileSync((await download.path())!, 'utf8'));
  const line = file.find((r: any) => r.he?.includes('הממשלה אישרה'));
  expect(line.en).toMatch(/[A-Za-z]{3,}/);
  expect(line.ru).toMatch(CYRILLIC);
  await shot(opts, '20-journal');
  await card.getByRole('button', { name: 'Очистить' }).click();
  await expect(card).toHaveCount(0);
  expect((await journalRows()).filter((r) => r.site === '127.0.0.1')).toEqual([]);
  await opts.close();
});

test('with the journal off nothing is kept (Igor 08.12)', async () => {
  await sw.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    await chrome.storage.local.set({ settings: { ...(settings ?? {}), journal: false } });
  });
  const page = await openSite('he.html');
  await cmd(page, 'page:start');
  await translated(page).toBe('done');
  expect(await text(page, '#he')).toMatch(CYRILLIC);
  await page.close();
  expect(await journalRows()).toEqual([]);
  await sw.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    await chrome.storage.local.set({ settings: { ...(settings ?? {}), journal: true } });
  });
});

test('«Переводить иврит автоматически»: a Hebrew page translates itself, English and Russian do not (Igor 08.12)', async () => {
  const opts = await ctx.newPage();
  await opts.goto(`chrome-extension://${extId}/options/index.html#auto`);
  const box = opts.getByLabel('Переводить иврит автоматически');
  await expect(box).not.toBeChecked();
  await box.check(); // a test build has access to all sites already: Chrome asks nothing
  await expect(opts.locator('#auto-state')).toHaveText('— включено');
  await shot(opts, '21-auto');
  await expect.poll(() => sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts({ ids: ['auto'] })).length)).toBe(1);

  const page = await ctx.newPage();
  await page.goto(`${BASE}/pages/site.html`);
  await expect.poll(() => page.locator('#title').innerText(), { timeout: 60_000 }).toMatch(CYRILLIC);
  await translated(page).toBe('done');

  for (const file of ['en.html', 'ru.html']) {
    const other = await ctx.newPage();
    await other.goto(`${BASE}/pages/${file}`);
    await other.waitForTimeout(5000); // the auto script looks three times in four seconds
    expect(await other.evaluate(() => !!(globalThis as any).__tirgumPage)).toBe(false);
    if (file === 'en.html') expect(await other.locator('h1').innerText()).not.toMatch(CYRILLIC);
    await other.close();
  }

  await box.uncheck();
  await expect.poll(() => sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts({ ids: ['auto'] })).length)).toBe(0);
  const again = await ctx.newPage();
  await again.goto(`${BASE}/pages/site.html`);
  await again.waitForTimeout(2000);
  expect(await again.locator('#title').innerText()).toMatch(HEBREW);
  await again.close();
  await page.close();
  await opts.close();
});

test('«О программе» names the developer and links to GitHub (Igor 08.12)', async () => {
  const page = await ctx.newPage();
  await page.goto(`chrome-extension://${extId}/options/index.html#about`);
  await expect(page.getByText('Игорь Маркин (Igor Markin)')).toBeVisible();
  await expect(page.getByRole('link', { name: 'github.com/igor-markin', exact: true })).toHaveAttribute('href', 'https://github.com/igor-markin');
  await expect(page.getByRole('link', { name: 'github.com/igor-markin/tirgum' })).toHaveAttribute('href', 'https://github.com/igor-markin/tirgum');
  await shot(page, '22-about');
  await page.close();
});
