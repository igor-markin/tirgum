// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// Service worker: routes requests to the offscreen document, owns the context menu (F12),
// registers the selection button where the user allowed it (F11, F13, P5), opens first run (F23).

import { getSettings } from '../lib/config';
import type { Request, TranslateResult } from '../lib/messages';

const OFFSCREEN = 'offscreen/offscreen.html';
const MENU_ID = 'translate-selection';
const SELECTION_SCRIPT = 'selection';
const ALL_SITES = { origins: ['<all_urls>'] }; // see lib/access.ts

let creating: Promise<void> | null = null;
async function ensureOffscreen(): Promise<void> {
  const url = chrome.runtime.getURL(OFFSCREEN);
  const have = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT' as chrome.runtime.ContextType], documentUrls: [url] });
  if (have.length) return;
  creating ??= chrome.offscreen
    .createDocument({ url: OFFSCREEN, reasons: ['WORKERS' as chrome.offscreen.Reason], justification: 'Run the on-device translation engine' })
    .finally(() => { creating = null; });
  await creating;
}

async function offscreen<T>(req: Request): Promise<T> {
  await ensureOffscreen();
  // the offscreen document cannot read chrome.storage: the Hebrew model choice goes with each request
  if (req.type === 'translate' || req.type === 'page:batch') req = { ...req, heModel: (await getSettings()).heModel };
  return chrome.runtime.sendMessage({ ...req, target: 'offscreen' }) as Promise<T>;
}

/** F11/F13/P5: the selection button runs only with access to all sites and while it is on. */
async function syncSelectionScript(): Promise<void> {
  const want = (await getSettings()).selectionButton && (await chrome.permissions.contains(ALL_SITES));
  const have = (await chrome.scripting.getRegisteredContentScripts({ ids: [SELECTION_SCRIPT] })).length > 0;
  if (want && !have) {
    await chrome.scripting.registerContentScripts([{
      id: SELECTION_SCRIPT, js: ['selection.js'], matches: ['<all_urls>'], runAt: 'document_idle', allFrames: false, persistAcrossSessions: true,
    }]);
  } else if (!want && have) {
    await chrome.scripting.unregisterContentScripts({ ids: [SELECTION_SCRIPT] });
  }
}

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU_ID, title: 'Перевести выделенное на русский', contexts: ['selection'] });
  });
  await syncSelectionScript();
  if (reason === chrome.runtime.OnInstalledReason.INSTALL) {
    await chrome.tabs.create({ url: chrome.runtime.getURL('onboarding/index.html') });
  }
});
chrome.runtime.onStartup.addListener(() => void syncSelectionScript());
chrome.permissions.onAdded.addListener(() => void syncSelectionScript());
chrome.permissions.onRemoved.addListener(() => void syncSelectionScript());
chrome.storage.onChanged.addListener((changes) => { if (changes.settings) void syncSelectionScript(); });

// F1: the shortcut translates the open page or brings the original back. The toolbar button
// opens the popup (popup/index.html), which does the same with a button.
async function togglePage(tabId: number): Promise<void> {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['page.js'] });
  } catch {
    return; // chrome:// pages, the Web Store: Chrome does not let extensions in
  }
  await chrome.tabs.sendMessage(tabId, { type: 'page:toggle' }).catch(() => {});
}
chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'translate-page' && tab?.id) void togglePage(tab.id);
});

// F12: translate the selection from the context menu and show it in the page.
async function onMenu(info: chrome.contextMenus.OnClickData, tab?: chrome.tabs.Tab): Promise<void> {
  if (info.menuItemId !== MENU_ID || !tab?.id || !info.selectionText) return;
  const target = { tabId: tab.id, frameIds: [info.frameId ?? 0] };
  try {
    await chrome.scripting.executeScript({ target, files: ['result.js'] });
  } catch {
    return; // pages Chrome does not let extensions touch (chrome://, the Web Store)
  }
  const send = (msg: unknown) => chrome.tabs.sendMessage(tab.id!, msg, { frameId: info.frameId ?? 0 }).catch(() => {});
  await send({ type: 'result:pending' });
  const result = await offscreen<TranslateResult>({ type: 'translate', text: info.selectionText });
  await send({ type: 'result:show', result });
}
chrome.contextMenus.onClicked.addListener((info, tab) => void onMenu(info, tab));

chrome.runtime.onMessage.addListener((msg: { target?: string; type: string; tab?: string }, _sender, sendResponse) => {
  if (msg.target === 'offscreen' || msg.type === 'models:changed') return false;
  if (msg.type === 'open-options') {
    void chrome.tabs.create({ url: chrome.runtime.getURL('options/index.html' + (msg.tab ? '#' + msg.tab : '')) });
    return false;
  }
  // page batches are tied to their tab, so Stop in one tab does not touch another
  const req = { ...(msg as Request), tabId: _sender.tab?.id } as Request & { tabId?: number };
  offscreen(req as Request).then(sendResponse, (e) => sendResponse({ ok: false, error: 'engine', detail: String(e) }));
  return true;
});

// Test builds expose the router to Playwright, which cannot click Chrome's own menus.
declare const __TEST__: boolean;
if (__TEST__) {
  (globalThis as any).tirgumTest = { offscreen, syncSelectionScript, onMenu, togglePage };
}
