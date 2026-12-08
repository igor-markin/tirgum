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
const AUTO_SCRIPT = 'auto';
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

async function offscreen<T>(req: Request, url?: string): Promise<T> {
  await ensureOffscreen();
  // the offscreen document cannot read chrome.storage: the Hebrew model choice and whether to keep
  // a journal go with each request, and the tab's address for the journal
  if (req.type === 'translate' || req.type === 'page:batch') {
    const { heModel, journal } = await getSettings();
    req = { ...req, heModel, journal, url };
  }
  return chrome.runtime.sendMessage({ ...req, target: 'offscreen' }) as Promise<T>;
}

/** Register a content script on all sites while it is wanted, take it away when not. */
async function syncScript(id: string, on: boolean): Promise<void> {
  const have = (await chrome.scripting.getRegisteredContentScripts({ ids: [id] })).length > 0;
  if (on && !have) {
    await chrome.scripting.registerContentScripts([{
      id, js: [id + '.js'], matches: ['<all_urls>'], runAt: 'document_idle', allFrames: false, persistAcrossSessions: true,
    }]);
  } else if (!on && have) {
    await chrome.scripting.unregisterContentScripts({ ids: [id] });
  }
}

/**
 * F11/F13/P5: the selection button, and (Igor 08.12) the auto translation of Hebrew pages, run only
 * with access to all sites and while they are on.
 */
async function syncSelectionScript(): Promise<void> {
  const settings = await getSettings();
  const access = await chrome.permissions.contains(ALL_SITES);
  await syncScript(SELECTION_SCRIPT, settings.selectionButton && access);
  await syncScript(AUTO_SCRIPT, settings.autoHebrew && access);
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
async function togglePage(tabId: number, command: 'page:toggle' | 'page:auto' = 'page:toggle'): Promise<void> {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['page.js'] });
  } catch {
    return; // chrome:// pages, the Web Store: Chrome does not let extensions in
  }
  await chrome.tabs.sendMessage(tabId, { type: command }).catch(() => {});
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
  const result = await offscreen<TranslateResult>({ type: 'translate', text: info.selectionText }, tab.url);
  await send({ type: 'result:show', result });
}
chrome.contextMenus.onClicked.addListener((info, tab) => void onMenu(info, tab));

chrome.runtime.onMessage.addListener((msg: { target?: string; type: string; tab?: string }, _sender, sendResponse) => {
  if (msg.target === 'offscreen' || msg.type === 'models:changed') return false;
  if (msg.type === 'open-options') {
    void chrome.tabs.create({ url: chrome.runtime.getURL('options/index.html' + (msg.tab ? '#' + msg.tab : '')) });
    return false;
  }
  // Igor 08.12: the auto script found Hebrew in the top frame of this tab
  if (msg.type === 'auto:start') {
    if (_sender.tab?.id !== undefined && !_sender.frameId) {
      void getSettings().then((s) => { if (s.autoHebrew) void togglePage(_sender.tab!.id!, 'page:auto'); });
    }
    return false;
  }
  // page batches are tied to their tab, so Stop in one tab does not touch another
  const req = { ...(msg as Request), tabId: _sender.tab?.id } as Request & { tabId?: number };
  offscreen(req as Request, _sender.tab?.url).then(sendResponse, (e) => sendResponse({ ok: false, error: 'engine', detail: String(e) }));
  return true;
});

// Test builds expose the router to Playwright, which cannot click Chrome's own menus.
declare const __TEST__: boolean;
if (__TEST__) {
  (globalThis as any).tirgumTest = { offscreen, syncSelectionScript, onMenu, togglePage };
}
