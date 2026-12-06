// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// Shared start of the extension's own pages: fonts, theme tokens, key styles.
import './page.css';
import './app.css';
import { KEYS, TOKENS } from './tokens';
import type { ModelsState } from '../lib/models';
import { send } from '../lib/messages';

const style = document.createElement('style');
style.textContent = `:root{${TOKENS}}${KEYS}`;
document.head.append(style);

/** Model state now and on every change (the offscreen document broadcasts it). */
export function watchModels(cb: (s: ModelsState) => void): void {
  chrome.runtime.onMessage.addListener((msg: { type?: string; state?: ModelsState }) => {
    if (msg.type === 'models:changed' && msg.state) cb(msg.state);
    return false;
  });
  void send<ModelsState>({ type: 'models:get' }).then(cb);
}
