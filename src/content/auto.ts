// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// Auto translation of Hebrew pages (Igor 08.12). A small script on every site while the setting is
// on: it only looks at the page's letters, and asks the background to translate a Hebrew page. The
// page script (page.ts) is injected only then, and checks the language again with Chrome's detector.

import { detectScript } from '../lib/lang';

/** Pages fill in after load (lists, single-page apps): look again a few times before giving up. */
const TRIES = [0, 1500, 4000];

function looksHebrew(): boolean {
  const sample = (document.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 20000);
  return detectScript(sample) === 'he';
}

const g = globalThis as unknown as { __tirgumAuto?: boolean };
if (!g.__tirgumAuto && window === window.top) {
  g.__tirgumAuto = true;
  let asked = false;
  for (const ms of TRIES) {
    setTimeout(() => {
      if (asked || !looksHebrew()) return;
      asked = true;
      void chrome.runtime.sendMessage({ type: 'auto:start' }).catch(() => {});
    }, ms);
  }
}
