// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

import type { HeModel } from './lang';
import type { ModelsState } from './models';

/** Requests any part of the extension sends to the background service worker. */
/** Added by the background to what goes to the offscreen document: the settings it cannot read and the tab's address. */
export interface Context { heModel?: HeModel; journal?: boolean; url?: string }

export type Request =
  | ({ type: 'translate'; text: string } & Context)
  | { type: 'models:get' }
  | { type: 'models:download'; pairs: string[] }
  | { type: 'models:cancel'; pair: string }
  | { type: 'models:remove'; pair: string }
  | { type: 'models:refresh' }
  | { type: 'open-options'; tab?: string }
  /** a page's units (html) or attributes (text) from one translation session of a tab */
  | ({ type: 'page:batch'; session: string; source: 'he' | 'en'; texts: string[]; html: boolean; visible: boolean } & Context)
  /** Stop: drop that session's queued batches */
  | { type: 'page:cancel'; session: string }
  /** test builds: how many engines may run side by side */
  | { type: 'engines:set'; count: number; idleMs?: number }
  | { type: 'engines:stats' }
  /** the auto script (content/auto.ts): this tab looks Hebrew, translate it */
  | { type: 'auto:start' };

export type TranslateResult =
  | { ok: true; text: string; source: 'he' | 'en'; model?: HeModel }
  | { ok: false; error: 'no-models' | 'unsupported' | 'too-long' | 'engine'; detail?: string };

export type BatchResult =
  | { ok: true; texts: string[] }
  | { ok: false; error: 'no-models' | 'engine' | 'cancelled'; detail?: string };

/** What the page script answers about its translation (popup, F10). */
export interface PageStatus {
  state: 'idle' | 'translating' | 'done' | 'stopped' | 'unsupported' | 'russian' | 'no-models' | 'error';
  source: 'he' | 'en' | null;
  mode: 'replace' | 'bilingual';
  done: number;
  /** blocks handed to the engines, done or not: after Stop, done never goes past it */
  sent: number;
  total: number;
  detail?: string;
}

/** Messages the background and the popup send to the page script. */
export type PageCommand =
  | { type: 'page:status' }
  | { type: 'page:start' }
  /** auto translation: start only when the page is in Hebrew */
  | { type: 'page:auto' }
  | { type: 'page:toggle' }
  | { type: 'page:restore' }
  | { type: 'page:stop' }
  | { type: 'page:mode'; mode: 'replace' | 'bilingual' };

/** Broadcast by the offscreen document whenever model state changes. */
export type Broadcast = { type: 'models:changed'; state: ModelsState };

/** Longest selection translated at once (characters). */
export const MAX_SELECTION = 5000;

/** Typed wrapper over chrome.runtime.sendMessage. */
export function send<T = unknown>(req: Request): Promise<T> {
  return chrome.runtime.sendMessage(req) as Promise<T>;
}
