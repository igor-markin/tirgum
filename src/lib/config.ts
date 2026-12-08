// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

declare const __MODELS_MANIFEST__: string;
declare const __BUNDLED_MANIFEST__: unknown;
declare const __TEST__: boolean;

/** Where the model manifest lives: a release of our public model mirror (set at build time). */
export const MODELS_MANIFEST_URL: string = __MODELS_MANIFEST__;
/** The same manifest as it was at build time, so versions and sizes are known offline. */
export const BUNDLED_MANIFEST: unknown = __BUNDLED_MANIFEST__;
/** Test builds: models come from a local server, the shadow DOM is open. */
export const TEST_BUILD: boolean = __TEST__;

import type { HeModel } from './lang';

/** Settings kept in chrome.storage.local. */
export interface Settings {
  /** F13: the small button next to selected text */
  selectionButton: boolean;
  /** Hebrew → English model: Mozilla's tiny or OPUS-MT big (Igor 08.12); big works only once downloaded */
  heModel: HeModel;
  /** Igor 08.12: translate pages in Hebrew as soon as they open; works only with access to all sites */
  autoHebrew: boolean;
  /** Igor 08.12: keep what was translated (Hebrew → English → Russian) per site, to fix sites later; off by default
   *  (Igor 08.12: the public version keeps nothing unless the user turns it on) */
  journal: boolean;
}
// the button and auto translation are on only after access to all sites (P5)
export const DEFAULT_SETTINGS: Settings = { selectionButton: false, heModel: 'tiny', autoHebrew: false, journal: false };

export async function getSettings(): Promise<Settings> {
  const { settings } = await chrome.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...(settings ?? {}) };
}
export async function setSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await getSettings()), ...patch };
  await chrome.storage.local.set({ settings: next });
  return next;
}
