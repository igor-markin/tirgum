// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

import type { ModelsState } from './models';

/** Requests any part of the extension sends to the background service worker. */
export type Request =
  | { type: 'translate'; text: string }
  | { type: 'models:get' }
  | { type: 'models:download'; pairs: string[] }
  | { type: 'models:cancel'; pair: string }
  | { type: 'models:remove'; pair: string }
  | { type: 'models:refresh' }
  | { type: 'open-options'; tab?: string };

export type TranslateResult =
  | { ok: true; text: string; source: 'he' | 'en' }
  | { ok: false; error: 'no-models' | 'unsupported' | 'too-long' | 'engine'; detail?: string };

/** Broadcast by the offscreen document whenever model state changes. */
export type Broadcast = { type: 'models:changed'; state: ModelsState };

/** Longest selection translated at once (characters). */
export const MAX_SELECTION = 5000;

/** Typed wrapper over chrome.runtime.sendMessage. */
export function send<T = unknown>(req: Request): Promise<T> {
  return chrome.runtime.sendMessage(req) as Promise<T>;
}
