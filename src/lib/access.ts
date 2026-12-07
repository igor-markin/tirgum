// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// Optional permissions, asked for at the moment they are needed (P4, P5). Chrome shows its own
// prompt; both calls must run inside a click.

/** Where models come from: GitHub Releases and the hosts it redirects downloads to. */
export const MODEL_ORIGINS = [
  'https://github.com/*',
  'https://objects.githubusercontent.com/*',
  'https://release-assets.githubusercontent.com/*',
];
export const ALL_SITES = ['<all_urls>'];

/** P4: access to GitHub on the first «Скачать» (Download). Resolves false when the user said no. */
export function requestModelAccess(): Promise<boolean> {
  // no await before request(): Chrome needs the click to still be on (granted access returns true at once)
  return chrome.permissions.request({ origins: MODEL_ORIGINS });
}

/** P5: access to all sites for the button next to selected text. */
export function requestAllSites(): Promise<boolean> {
  return chrome.permissions.request({ origins: ALL_SITES });
}

export function hasAllSites(): Promise<boolean> {
  return chrome.permissions.contains({ origins: ALL_SITES });
}
